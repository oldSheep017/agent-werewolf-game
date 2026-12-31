import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { Session } from "../server/session";
import { Game } from "../server/engine";
import { modelProvider, type Provider } from "../server/provider";
import { BatchTimeouts } from "../scripts/p01-timeouts";
import { ModelTimeout, timeoutPhase } from "../server/model-timeout";
import { CALL_LIMIT_ERROR, defaultAI } from "../shared/ai-settings";

test("本地服务分别卡在响应头、首段正文和流中，主动取消不属于超时", async () => {
  const keys = [
    "MODEL_PROVIDER",
    "MODEL_BASE_URL",
    "MODEL_ID",
    "MODEL_API_KEY",
  ];
  const previous = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  let mode = "";
  const server = createServer((req, res) => {
    req.resume();
    if (mode === "等待响应头") return;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(
      ': ping\n\ndata: {"choices":[{"delta":{"reasoning_content":"private"}}]}\n\n'
    );
    if (mode === "等待首段正文") return;
    const content = JSON.stringify({
      type: "wolfDiscuss",
      text: "试探",
      strategySummary: "观察",
    });
    res.write(
      `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
    );
    if (mode === "完成") res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const { port } = server.address() as { port: number };
    Object.assign(process.env, {
      MODEL_PROVIDER: "generic",
      MODEL_BASE_URL: `http://127.0.0.1:${port}/v1`,
      MODEL_ID: "mock",
      MODEL_API_KEY: "test-only",
    });
    const g = new Game();
    g.begin();
    const call = (signal = new AbortController().signal, timeoutMs = 400) =>
      modelProvider(g.packet(), signal, undefined, undefined, undefined, {
        ...defaultAI,
        timeoutMs,
      });
    for (const phase of ["等待响应头", "等待首段正文", "接收正文或结束标记"]) {
      mode = phase;
      await assert.rejects(call(), (e: unknown) => {
        assert.ok(e instanceof ModelTimeout);
        assert.equal(timeoutPhase(e.timing), phase);
        assert.equal(e.timing.timeoutMs, 400);
        assert.doesNotMatch(JSON.stringify(e), /private|试探/);
        return true;
      });
    }
    await assert.rejects(call(AbortSignal.timeout(50), 2000), /模型请求已取消/);
    mode = "完成";
    const reply = await call();
    assert.ok(reply.timing?.headersMs !== undefined);
    assert.ok(reply.timing.firstContentMs! >= reply.timing.headersMs);
    assert.ok(reply.timing.lastContentMs! >= reply.timing.firstContentMs!);
  } finally {
    for (const k of keys)
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});

const timeout = () => new ModelTimeout({ timeoutMs: 45000 });
const fail: Provider = async () => {
  throw timeout();
};

test("六人局仅重试超时席位，90 秒转 120 秒，每次独立记账，行动只提交一次", async () => {
  const seen: unknown[] = [];
  const request = new BatchTimeouts().wrap(
    async (p, _signal, correction, agent, _onText, ai) => {
      seen.push([p.player.id, agent?.modelId, correction, ai?.timeoutMs]);
      if (seen.length === 1)
        throw new ModelTimeout({ timeoutMs: ai!.timeoutMs });
      return {
        action: {
          type: p.task.type,
          text: "我会观察。",
          strategySummary: "先核对信息",
        },
        elapsedMs: 5,
        inputTokens: 2,
        outputTokens: 3,
        timing: { timeoutMs: ai!.timeoutMs, headersMs: 1 },
      };
    }
  );
  const s = new Session("model", undefined, request, undefined, undefined, 6);
  await s.step();
  const id = s.game.task()!.playerId;
  const state = s.game.s;
  const player = state.players.find((p) => p.id === id)!;
  player.agent = { ...player.agent!, modelId: "mock-a" };
  await s.step();
  assert.equal(s.error, null);
  assert.deepEqual(seen, [
    [id, "mock-a", undefined, 90000],
    [id, "mock-a", undefined, 120000],
  ]);
  assert.equal(state.usage.calls, 2);
  assert.equal(state.usage.failures, 1);
  assert.equal(state.usage.unknownUsage, 1);
  assert.equal(state.usage.byModel!["mock-a"].unknownUsage, 1);
  assert.deepEqual(
    state.audits.map((a) => a.timing?.timeoutMs),
    [90000, 120000]
  );
  assert.equal(state.events.filter((e) => e.type === "wolfDiscuss").length, 1);
  assert.ok(!s.inspect().retryingTimeout);
});

test("连续超时暂停，恢复存档后手动重试不再附加第二轮超时重试", async () => {
  const s = new Session("model", undefined, fail);
  await s.step();
  const task = structuredClone(s.game.task());
  await s.step();
  assert.match(s.error!, /等待响应头/);
  assert.equal(s.game.s.usage.calls, 2);
  assert.deepEqual(s.game.task(), task);
  const resumed = new Session(
    "model",
    undefined,
    fail,
    undefined,
    undefined,
    6,
    s.frames
  );
  await resumed.step();
  assert.equal(resumed.game.s.usage.calls, 3);
  assert.equal(resumed.game.s.usage.unknownUsage, 3);
  assert.deepEqual(resumed.game.task(), task);
});

test("额度不足或重试关闭时只调用一次，HTTP、取消、网络错误均不重发", async () => {
  for (const [calls, retries, error] of [
    [1, 2, timeout()],
    [5, 0, timeout()],
    ...[402, 429, 503].map((n) => [5, 2, Error("HTTP " + n)]),
    [5, 2, Error("模型请求已取消")],
    [5, 2, Error("模型网络请求失败")],
  ] as [number, number, Error][]) {
    const s = new Session(
      "model",
      { calls, rounds: 8, ai: { ...defaultAI, retries } },
      async () => {
        throw error;
      }
    );
    await s.step();
    await s.step();
    assert.equal(s.game.s.usage.calls, 1);
    assert.equal(s.error, calls === 1 ? CALL_LIMIT_ERROR : error.message);
  }
});
test("退避时可暂停，直播反馈不包含席位，回放不出现重试提示", async () => {
  const s = new Session("model", undefined, fail);
  await s.step();
  let notified = false;
  s.onTimeoutRetry = () => {
    notified = true;
    assert.equal(s.inspect().retryingTimeout, true);
    assert.equal(s.inspect(false, 0).retryingTimeout, undefined);
    s.pause();
    assert.ok(!s.inspect().retryingTimeout);
  };
  await s.step();
  assert.ok(notified);
  assert.equal(s.game.s.usage.calls, 1);
});

test("同时收票只重试超时者，原票不重收且整批只揭晓一次", async () => {
  const ids: string[] = [];
  const s = new Session(
    "model",
    undefined,
    async (p) => {
      ids.push(p.player.id);
      if (p.player.id === "p2" && ids.length === 2) throw timeout();
      assert.ok(
        !p.memory.some((e) => ["sealedVote", "votes"].includes(e.type))
      );
      return {
        action: {
          type: "vote",
          targetId: p.task.legalTargets[0],
          strategySummary: "自主选择",
        },
        elapsedMs: 1,
      };
    },
    undefined,
    undefined,
    6
  );
  const state = s.game.s;
  state.stage = "day";
  state.round = 1;
  state.tasks = state.players.map((p) => ({ kind: "vote", playerId: p.id }));
  s.commit();
  await s.step();
  assert.equal(s.error, null);
  assert.deepEqual(ids, ["p1", "p2", "p3", "p4", "p5", "p6", "p2"]);
  assert.equal(state.usage.calls, 7);
  assert.equal(state.events.filter((e) => e.type === "votes").length, 1);
});
