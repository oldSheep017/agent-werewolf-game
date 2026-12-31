import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import { test, type TestContext } from "node:test";
import { readCompletion } from "../server/streaming";
import { StreamInterrupted } from "../server/model-transport";
import { Session } from "../server/session";
import { ModelTimeout } from "../server/model-timeout";
import {
  TransientFailure,
  temporaryHttpFailure,
  interruptedConnection,
} from "../server/model-transport";
import {
  profile,
  stabilityReport,
  type Sample,
} from "../scripts/p0-stability-report";
import type { Packet } from "../server/engine";
import { defaultAI } from "../shared/ai-settings";

async function endpoint(t: TestContext, handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  useTestModel(t, `http://127.0.0.1:${port}/v1`);
  t.after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  });
}

function useTestModel(t: TestContext, base: string) {
  const env = {
    MODEL_PROVIDER: "generic",
    MODEL_BASE_URL: base,
    MODEL_ID: "local-test",
    MODEL_API_KEY: "test-only",
  };
  const old = Object.entries(env).map(([k]) => [k, process.env[k]] as const);
  Object.assign(process.env, env);
  t.after(async () => {
    for (const [k, v] of old)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  });
}

test("三局离线全流程：短暂网关错误、断流和连接重置均自动恢复，报告识别人工续跑和异常样本", async (t) => {
  let fault = "";
  const requests: string[] = [];
  await endpoint(t, async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const p: Packet = JSON.parse(JSON.parse(raw).messages[1].content);
    const type = p.task.type;
    requests.push(raw);
    const once = fault;
    fault = "";
    if (once === "http503") {
      res.writeHead(503, { "Retry-After": "0" });
      res.end("private-error");
      return;
    }
    if (once === "connection") {
      req.socket.destroy();
      return;
    }
    const action = {
      type,
      strategySummary: "独立测试依据",
      assessment: { suspects: [], trusted: [], intent: "模拟判断" },
      ...(["speak", "wolfDiscuss", "lastWords"].includes(type)
        ? { text: "我会根据现有信息独立判断。" }
        : type === "potion"
        ? { potion: "none", targetId: null }
        : { targetId: p.task.legalTargets[0] }),
    };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const content = JSON.stringify(
      once === "stream" ? { ...action, text: "不可提交的断流草稿" } : action
    );
    res.write(
      `data: ${JSON.stringify({
        choices: [{ delta: { content } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      })}\n\n`
    );
    res.end(once === "stream" ? "" : "data: [DONE]\n\n");
  });
  const samples: Sample[] = [];
  for (const kind of ["http503", "stream", "connection"]) {
    fault = kind;
    requests.length = 0;
    const session = new Session("model", {
      rounds: 8,
      calls: 60,
      winRule: "parity",
    });
    session.pace = {
      holdMs: 0,
      actionMs: 0,
      voice: false,
      fastNight: true,
      scenes: "off",
    };
    let attempts = 0;
    session.onTransportRetry = () => {
      attempts++;
      const publicView = session.inspect();
      assert.equal(publicView.retryingRequest, true);
      assert.equal(publicView.privateState, null);
      assert.equal(publicView.activeId, null);
      assert.equal(session.inspect(false, 0).retryingRequest, undefined);
    };
    const state = session.game.s;
    for (let i = 0; i < 80 && !state.result; i++) {
      await session.step();
      assert.equal(session.error, null);
    }
    assert.equal(attempts, 1);
    assert.equal(state.stage, "finished");
    assert.equal(requests.length, state.usage.calls);
    assert.equal(requests[0], requests[1]);
    assert.equal(state.audits[0].transportFailure, kind);
    assert.equal(state.audits[1].origin, "automatic");
    assert.equal(state.usage.unknownUsage, 1);
    assert.equal(
      state.events.filter((e) => e.type === "strategy").length,
      requests.length - 1
    );
    assert.doesNotMatch(
      JSON.stringify(state),
      /不可提交的断流草稿|private-error/
    );
    samples.push({ state, stability: { profile, resumes: 0 } });
    session.close();
  }
  const report = stabilityReport(samples);
  assert.deepEqual(report.reasons, []);
  assert.equal(report.pass, true);
  assert.equal(report.total.automaticRequests, 3);
  assert.equal(report.total.resumedRequests, 0);
  assert.ok(report.games.every((g) => g.transportRecoveries === 1));
  assert.doesNotMatch(
    JSON.stringify(report),
    /独立测试依据|模拟判断|test-only|packet/
  );
  assert.equal(stabilityReport([]).pass, false);
  assert.equal(stabilityReport(samples.slice(1)).pass, false);
  assert.equal(
    stabilityReport([samples[0], samples[0], samples[2]]).pass,
    false
  );
  for (const change of [
    (x: Sample) => x.stability!.resumes++,
    (x: Sample) => delete x.stability,
    (x: Sample) => x.state.usage.calls++,
    (x: Sample) => (x.state.audits[1].origin = "resume"),
    (x: Sample) => (x.state.audits[1].timing!.timeoutMs = 90000),
    (x: Sample) => (x.state.audits[0].response = x.state.audits[1].response),
    (x: Sample) => x.state.audits.forEach((a) => (a.actionElapsedMs = 50000)),
    (x: Sample) => (x.state.result = "aborted"),
  ]) {
    const first = structuredClone(samples[0]);
    change(first);
    assert.equal(stabilityReport([first, ...samples.slice(1)]).pass, false);
  }
});

const timing = { timeoutMs: defaultAI.timeoutMs };
test("只重试可辨认的连接异常，遵守 Retry-After，拒绝过长等待", () => {
  const response = (status: number, delay: string) =>
    new Response(null, { status, headers: { "Retry-After": delay } });
  for (const status of [408, 502, 503, 504]) {
    assert.equal(
      temporaryHttpFailure(response(status, "2"), timing)?.delayMs,
      2000
    );
    for (const delay of ["8", "?", "-3", "1.5"])
      assert.equal(
        temporaryHttpFailure(response(status, delay), timing),
        undefined
      );
  }
  assert.ok(interruptedConnection({ cause: { code: "ECONNRESET" } }));
  assert.ok(!interruptedConnection(new Error("ECONNRESET")));
  assert.ok(!interruptedConnection({ code: "ENOTFOUND" }));
});

test("真实 HTTP 适配器遇到永久错误、限流、长冷却期和不兼容响应直接暂停", async (t) => {
  let status = 0,
    requests = 0;
  await endpoint(t, (req, res) => {
    req.resume();
    requests++;
    res.writeHead(status, { "Retry-After": "60" });
    res.end("private-error");
  });
  for (status of [400, 401, 402, 403, 429, 503, 200]) {
    requests = 0;
    const s = new Session("model");
    await s.step();
    await s.step();
    assert.equal(requests, 1);
    assert.ok(s.error);
    assert.doesNotMatch(s.error, /private-error/);
    assert.equal(s.game.s.audits[0].transportFailure, undefined);
  }
});
test("不同连接故障共用一次机会，恢复断点后也不会重新开启重试", async () => {
  let calls = 0;
  const provider = async () => {
    calls++;
    if (calls === 1) throw new TransientFailure("stream", timing);
    throw new ModelTimeout(timing);
  };
  const s = new Session("model", undefined, provider);
  await s.step();
  await s.step();
  assert.equal(calls, 2);
  assert.match(s.error!, /超时/);
  const resume = new Session(
    "model",
    undefined,
    provider,
    undefined,
    undefined,
    6,
    s.frames
  );
  await resume.step();
  assert.equal(calls, 3);
  assert.equal(resume.game.s.audits.at(-1)?.origin, "resume");
});

test("并行收票同时遇到多个临时故障，竞争最后一份请求额度不超发", async () => {
  const s = new Session("model", { calls: 7, rounds: 8 }, async (p) => {
    if (["p1", "p2"].includes(p.player.id))
      throw new TransientFailure("connection", timing);
    return {
      action: { type: "vote", strategySummary: "暂不投票", targetId: null },
      elapsedMs: 1,
    };
  });
  const state = s.game.s;
  state.stage = "day";
  state.round = 1;
  state.tasks = state.players.map((p) => ({ kind: "vote", playerId: p.id }));
  s.commit();
  await s.step();
  assert.equal(state.usage.calls, 7);
  assert.equal(state.audits.filter((a) => a.response).length, 4);
  assert.equal(state.events.filter((e) => e.type === "votes").length, 0);
  assert.ok(s.error);
});

test("半截 SSE 事件可识别为断流，完整的错误事件不会触发网络重发", async () => {
  const stream = (suffix: string) =>
    readCompletion(
      new Response('data: {"choices":[' + suffix, {
        headers: { "Content-Type": "text/event-stream" },
      })
    );
  await assert.rejects(stream(""), StreamInterrupted);
  await assert.rejects(stream("\n\n"), SyntaxError);
});

test("上游忽略取消并迟到时，调用方仍按时返回，迟到正文不进入字幕", async (t) => {
  useTestModel(t, "https://mock.invalid/v1");
  const { modelProvider } = await import("../server/provider");
  const s = new Session("model");
  await s.step();
  const displayed: string[] = [];
  let complete!: (r: Response) => void;
  const late = new Promise<Response>((resolve) => (complete = resolve));
  t.mock.method(globalThis, "fetch", async () => late);
  const call = () =>
    modelProvider(
      s.game.packet(),
      new AbortController().signal,
      undefined,
      undefined,
      (text) => displayed.push(text),
      { ...defaultAI, timeoutMs: 40 }
    );
  const rescue = setTimeout(() => complete(new Response("{}")), 1000);
  try {
    await assert.rejects(call(), ModelTimeout);
    const delayed = Response.json({
      choices: [{ message: { content: JSON.stringify({ text: "迟到的草稿" }) } }],
    });
    complete(delayed);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(delayed.bodyUsed, true);
    assert.equal(delayed.body?.locked, false);
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      cancel() { cancelled = true; },
    });
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(stream, {
          headers: { "Content-Type": "text/event-stream" },
        })
    );
    await assert.rejects(call(), ModelTimeout);
    assert.equal(cancelled, true);
    assert.equal(stream.locked, false);
    assert.deepEqual(displayed, []);
  } finally {
    clearTimeout(rescue);
    s.close();
  }
});

test("重复自投逐次简化纠错，真实适配器保留模型改票和弃票，不重收其他票", async (t) => {
  useTestModel(t, "https://mock.invalid/v1");
  const seen: string[][] = [];
  let target: string | null = null;
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      const { messages } = JSON.parse(String(init.body));
      const packet = JSON.parse(messages[1].content);
      assert.equal(packet.player.id, "p3");
      seen.push(messages.map((m: { content: string }) => m.content));
      const content = JSON.stringify({
        targetId: seen.length < 3 ? "p3" : target,
      });
      return Response.json({
        choices: [{ message: { content }, finish_reason: "stop" }],
      });
    }
  );
  for (target of ["p4", null]) {
    seen.length = 0;
    const s = new Session("model", undefined, async (p, ...args) => {
      if (p.player.id === "p3") {
        const { modelProvider } = await import("../server/provider");
        return modelProvider(p, ...args);
      }
      return {
        action: { type: "vote", targetId: null, strategySummary: "自主弃票" },
        elapsedMs: 1,
      };
    });
    const state = s.game.s;
    state.stage = "day";
    state.round = 1;
    state.players[0].alive = false;
    state.tasks = state.players
      .slice(1)
      .map((p) => ({ kind: "vote", playerId: p.id }));
    s.commit();
    await s.step();
    assert.equal(s.error, null);
    assert.equal(seen.length, 3);
    assert.match(seen[0][0], /不可自投。targetId 是被投者/);
    assert.match(seen[0][0], /必须填写 assessment/);
    assert.doesNotMatch(seen[0][0], /可选字段 assessment|宁可不写 assessment/);
    assert.match(seen[1][2], /简短选票/);
    assert.deepEqual(seen[2][2].split("\n").filter(line => line.startsWith("{")).map(line => JSON.parse(line)),
      ["p2", "p4", "p5", "p6", null].map(targetId => ({ targetId })));
    assert.match(seen[2][2], /唯一字段是 targetId/);
    assert.match(seen[2][2], /"p2"、"p4"、"p5"、"p6"、null/);
    assert.equal(seen[1][1], seen[2][1]);
    assert.equal(state.usage.calls, 7);
    assert.equal(state.audits.filter((a) => a.response).length, 5);
    const ballot = state.audits.find((a) => a.playerId === "p3" && a.response)!;
    assert.equal(ballot.response!.targetId, target);
    assert.equal(ballot.error, undefined);
    assert.equal(state.events.filter((e) => e.type === "votes").length, 1);
    s.close();
  }
});

test("最简选票只接受完整明确的独立选择，不能从短文本猜票", async (t) => {
  useTestModel(t, "https://mock.invalid/v1");
  const { modelProvider } = await import("../server/provider");
  const { ballotFeedback } = await import("../server/ballot-repair");
  const s = new Session("model");
  const state = s.game.s;
  state.stage = "day";
  state.round = 1;
  state.players[0].alive = false;
  const packet = s.game.packet({ kind: "vote", playerId: "p3" });
  const errors = ["目标非法", "目标非法"];
  const repair = ballotFeedback(errors, undefined);
  let raw = "",
    finish = "stop";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [{ message: { content: raw }, finish_reason: finish }],
      usage: { completion_tokens: 4 },
    })
  );
  const call = (feedback?: string, p = packet) =>
    modelProvider(p, new AbortController().signal, feedback);
  for (const [text, id] of [
    ['"p4"', "p4"],
    ["p5", "p5"],
    ["弃票", null],
    ['{"targetId":null}', null],
  ] as const) {
    raw = text;
    assert.deepEqual((await call(repair)).action, { targetId: id });
  }
  for (raw of [
    "p3",
    "p1",
    "p12",
    "p4 p5",
    "p4或p5",
    "null",
    '""',
    "",
    "我不投p4",
    "p4，改p5",
    "4",
    '{"targetId":"p4"',
  ]) {
    const reply = await call(repair);
    assert.equal(reply.action, null);
    assert.ok(reply.outputError);
    assert.ok(reply.ballotShape);
    assert.doesNotMatch(JSON.stringify(reply), /我不投|改p5/);
  }
  raw = "p4";
  assert.equal((await call()).action, null);
  assert.equal(
    (await call(ballotFeedback(["目标非法"], undefined))).action,
    null
  );
  assert.equal(
    (
      await call(repair, {
        ...packet,
        task: { ...packet.task, type: "wolfVote" },
      })
    ).action,
    null
  );
  for (finish of ["length", "content_filter", ""])
    assert.equal((await call(repair)).action, null);
  s.close();
});

test("收到 DONE 后不等待上游清理，合并传输的多个事件分别限长", { timeout: 1500 }, async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const comment = ":" + "a".repeat(60000) + "\r\n\r\n";
      const data = JSON.stringify({ choices: [{ delta: { content: "有效行动" } }] });
      controller.enqueue(new TextEncoder().encode(comment.repeat(2) + `data: ${data}\n\ndata: [DONE]\n\n`));
    },
    cancel() {
      cancelled = true;
      return new Promise<void>(() => {});
    },
  });
  const result = await readCompletion(new Response(stream, {
    headers: { "Content-Type": "Text/Event-Stream; charset=utf-8" },
  }));
  assert.equal(result.choices?.[0].message?.content, "有效行动");
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});

test("超限的 JSON 正文和流式事件不会进入字幕", async () => {
  const displayed: string[] = [];
  const content = JSON.stringify({ text: "不应展示", padding: "x".repeat(64000) });
  for (const response of [
    Response.json({ choices: [{ message: { content } }] }),
    new Response(":" + "x".repeat(100001) + "\n\ndata: [DONE]\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    }),
    new Response(new Uint8Array(8 * 1024 * 1024 + 1)),
  ]) {
    await assert.rejects(readCompletion(response, text => displayed.push(text)), /长度/);
    assert.equal(response.body?.locked, false);
  }
  assert.deepEqual(displayed, []);
});

test("同一放逐票断点两次自投和两次无效 JSON，只补一票且不重复揭票", async t => {
  const { ballotCheckpoint } = await import("../scripts/ballot-checkpoint");
  const { jsonFailure } = await import("../server/action-json");
  let attempts = 0;
  const first = new Session("model", undefined, async packet => {
    const self = packet.player.id === "p3";
    if (self && ++attempts === 3)
      return {elapsedMs:1, action:null, outputError:jsonFailure("{", "stop")};
    return {elapsedMs:1, action:{type:"vote", targetId:self ? "p3" : null, strategySummary:"测试"}};
  });
  const s = first.game.s;
  s.stage = "day";
  s.round = 1;
  s.players[0].alive = false;
  s.tasks = s.players.slice(1).map(p => ({kind:"vote", playerId:p.id}));
  first.commit();
  await first.step();
  assert.ok(first.error);
  const bad = s.audits.filter(a => a.playerId === "p3");
  assert.equal(bad.length, 3);
  assert.match(bad[2].error!, /JSON/);
  const second = new Session("model", undefined, async () => ({
    elapsedMs: 1, outputTokens: 4, action: null, outputError: jsonFailure("?", "stop"),
  }), undefined, undefined, 6, first.frames);
  await second.step();
  const checkpoint = ballotCheckpoint(second.game.s)!;
  assert.equal(checkpoint.sealed, 4);
  assert.deepEqual(checkpoint.missing, [{ kind:"vote", playerId:"p3" }]);
  assert.deepEqual(checkpoint.failures, [{playerId:"p3", invalid:4, selfVotes:2, malformed:2, failedResume:true}]);
  assert.equal(second.game.s.events.filter(e => e.type === "votes").length, 0);
  const called: string[] = [];
  const last = new Session("model", undefined, async packet => {
    called.push(packet.player.id);
    return {elapsedMs:1, action:{targetId:"p4"}};
  }, undefined, undefined, 6, second.frames);
  await last.step();
  assert.equal(last.error, null);
  assert.deepEqual(called, ["p3"]);
  assert.equal(last.game.s.events.filter(e => e.type === "votes").length, 1);
  assert.equal(last.game.s.audits.filter(a => a.response).length, 5);
  first.close();
  second.close();
  last.close();
});
