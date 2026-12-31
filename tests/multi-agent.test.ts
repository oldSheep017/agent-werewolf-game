import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { Game, RULES, view, type Action, type Packet } from "../server/engine";
import { Session } from "../server/session";
import { modelProvider, messages, type Provider } from "../server/provider";
import { validatePool } from "../server/catalog";
import { BRANDS, DEMO_AGENTS, type AgentSpec } from "../shared/agents";
import pool from "../models.json";
const agents = pool.agents as AgentSpec[];
function legal(p: Packet): Action {
  return {
    type: p.task.type,
    strategySummary: "依据当前可见信息",
    assessment: {suspects: [], trusted: [], intent: "核对后续公开发言"},
    ...(p.task.type === "speak" || p.task.type === "wolfDiscuss" || p.task.type === "lastWords"
      ? { text: "请说明你公开判断的依据。" }
      : p.task.type === "potion"
        ? { potion: "none" as const, targetId: null }
        : { targetId: p.task.legalTargets[0] ?? null }),
  };
}

test("every model game samples six distinct agents with unique version labels, exact models and personas, independent random roles and seats", () => {
  const rosters = new Set(),
    seatMaps = new Set(),
    names = new Set();
  const roles = new Map<string, Set<string>>();
  for (let i = 0; i < 100; i++) {
    const g = new Game("model", { rounds: 8, calls: 120 }, agents),
      ps = g.s.players;
    assert.equal(new Set(ps.map((p) => p.agent!.id)).size, 6);
    assert.equal(new Set(ps.map((p) => p.agent!.label)).size, 6);
    assert.equal(new Set(ps.map((p) => p.agent!.modelId)).size, 6);
    assert.equal(new Set(ps.map((p) => p.name)).size, 6);
    // 同一品牌允许多版本入席（复用头像），此时 label/modelId 必须仍然唯一区分
    assert.ok(new Set(ps.map((p) => p.agent!.brand)).size >= 1);
    assert.deepEqual(
      ps.map((p) => p.id),
      ["p1", "p2", "p3", "p4", "p5", "p6"],
    );
    assert.deepEqual(
      ps.map((p) => p.seat),
      [1, 2, 3, 4, 5, 6],
    );
    assert.deepEqual(
      ps.map((p) => p.role).sort(),
      ["seer", "witch", "wolf", "wolf", "villager", "villager"].sort(),
    );
    rosters.add(
      ps
        .map((p) => p.agent!.id)
        .sort()
        .join(),
    );
    seatMaps.add(ps.map((p) => p.agent!.id).join());
    names.add(ps.map((p) => p.name).join());
    for (const p of ps) {
      const set = roles.get(p.agent!.id) ?? new Set();
      set.add(p.role);
      roles.set(p.agent!.id, set);
    }
  }
  assert.ok(rosters.size > 1);
  assert.ok(seatMaps.size > 1);
  assert.ok(names.size > 1);
  assert.ok([...roles.values()].every((set) => set.size > 1));
});
test("新局不再分配混元，模型不足时均衡补位并保持独立席位", () => {
  for (const agent of [...agents, ...DEMO_AGENTS]) {
    assert.notEqual(agent.brand, "hunyuan");
    assert.notEqual(agent.modelId, "tencent/Hy4-preview");
  }
  assert.equal(new Game("model", undefined, agents, 9).s.players.length, 9);
  for (const board of ["standard", "wolfKing"] as const) {
    for (const count of [1, 5, 8, 11]) {
      const game = new Game("model", undefined, agents.slice(0, count), 12, board);
      const seats = game.s.players;
      assert.equal(new Set(seats.map(p => p.id)).size, 12);
      assert.equal(new Set(seats.map(p => p.name)).size, 12);
      assert.equal(new Set(seats.map(p => p.agent)).size, 12);
      const counts = agents.slice(0, count).map(a => seats.filter(p => p.agent?.id === a.id).length);
      assert.equal(Math.min(...counts), Math.floor(12 / count));
      assert.equal(Math.max(...counts), Math.ceil(12 / count));
    }
    assert.equal(new Game("demo", undefined, undefined, 12, board).s.players.length, 12);
  }
});
test("real pool rejects missing model, duplicate model and empty pools, but allows duplicate brands", () => {
  assert.equal(validatePool(agents).length, agents.length);
  assert.throws(() => validatePool([]));
  assert.equal(validatePool(agents.slice(0, 1)).length, 1);
  assert.throws(() =>
    validatePool([
      ...agents.slice(0, 6),
      { ...agents[6], modelId: agents[0].modelId },
    ]),
  );
  // 同一品牌允许重复出现（复用头像，靠 label 版本号区分）
  assert.doesNotThrow(() =>
    validatePool([
      ...agents.slice(0, 6),
      { ...agents[6], brand: agents[0].brand },
    ]),
  );
  assert.throws(
    () =>
      new Game(
        "model",
        { rounds: 8, calls: 120 },
        agents.map((a, i) => (i === 0 ? { ...a, modelId: null } : a)),
      ),
  );
});
test("all actual model brands have a local SVG; avatar is derived from assignment rather than seat index", () => {
  for (const a of agents) {
    const b = BRANDS[a.brand];
    assert.ok(b);
    const path = `client/public/icons/brands/${b.icon}.svg`;
    assert.ok(existsSync(path));
    assert.ok(readFileSync(path, "utf8").includes("<svg"));
  }
  const source = readFileSync("client/src/PlayerProfile.tsx", "utf8");
  const seats = readFileSync("client/src/TableSeats.tsx", "utf8");
  assert.ok(seats.includes("agent={p.agent}"));
  assert.ok(source.includes("agent={player.agent}"));
  assert.ok(!(source + seats).includes("AGENT_BRANDS[i]"));
});
test("the provider routes to assigned model and uses its own JSON capabilities", async () => {
  const previous = { ...process.env };
  const sent: any[] = [];
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const c of req) text += c;
    const b = JSON.parse(text);
    sent.push(b);
    const p = JSON.parse(b.messages[1].content);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(legal(p)) } }],
        usage: { prompt_tokens: 22, completion_tokens: 18 },
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    process.env.MODEL_PROVIDER = "siliconflow";
    process.env.MODEL_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
    process.env.MODEL_API_KEY = "fake-test-only";
    process.env.MODEL_ID = "must-not-route-here";
    const g = new Game("model", { rounds: 8, calls: 120 }, agents);
    g.begin();
    for (const agent of agents) {
      const p = g.packet();
      const r = await modelProvider(
        p,
        new AbortController().signal,
        undefined,
        agent,
      );
      g.validate(r.action);
      const body = sent.at(-1)!;
      assert.equal(body.model, agent.modelId);
      assert.equal(!!body.response_format, agent.jsonMode);
      assert.equal(body.enable_thinking, false);
      assert.equal(body.thinking_budget, 128);
      assert.equal(r.modelId, agent.modelId);
      assert.deepEqual(
        JSON.parse(body.messages[1].content),
        JSON.parse(JSON.stringify(p)),
      );
    }
  } finally {
    for (const k of [
      "MODEL_PROVIDER",
      "MODEL_BASE_URL",
      "MODEL_API_KEY",
      "MODEL_ID",
    ]) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
    await new Promise<void>((r) => server.close(() => r()));
  }
});
test("a full multi-agent match preserves routing, legal visibility, usage and replay assignments", async () => {
  const calls: { playerId: string; modelId: string }[] = [];
  const provider: Provider = async (p, _signal, _correction, a) => {
    assert.ok(a?.modelId);
    assert.equal(a!.modelId, p.player.modelId);
    assert.equal(a!.id, p.player.agentId);
    assert.ok(
      p.memory.every(
        (e) =>
          e.audience === "public" ||
          (Array.isArray(e.audience) && e.audience.includes(p.player.id)),
      ),
    );
    calls.push({ playerId: p.player.id, modelId: a!.modelId! });
    return { action: legal(p), elapsedMs: 1, inputTokens: 7, outputTokens: 3 };
  };
  const s = new Session(
    "model",
    { rounds: 8, calls: 120 },
    provider,
    () => {},
    agents,
  );
  const assignments = s.game.s.players.map((p) => ({
    id: p.id,
    agent: { ...p.agent! },
    name: p.name,
  }));
  for (let i = 0; i < 250 && !s.game.s.result; i++) {
    await s.step();
    assert.equal(s.error, null, `unexpected error on ${s.game.task()?.kind}`);
  }
  assert.ok(s.game.s.result);
  assert.ok(calls.length > 6);
  for (const c of calls)
    assert.equal(
      c.modelId,
      assignments.find((p) => p.id === c.playerId)!.agent.modelId,
    );
  const per = Object.values(s.game.s.usage.byModel!);
  assert.equal(
    per.reduce((n, x) => n + x.calls, 0),
    s.game.s.usage.calls,
  );
  assert.equal(
    per.reduce((n, x) => n + x.inputTokens + x.outputTokens, 0),
    s.game.s.usage.inputTokens + s.game.s.usage.outputTokens,
  );
  for (const f of s.frames)
    assert.deepEqual(
      f.players.map((p) => ({ id: p.id, agent: p.agent, name: p.name })),
      assignments,
    );
  assert.ok(s.inspect(false, 0).players.every((p) => !p.role));
  assert.ok(s.inspect(false, s.frames.length - 1).players.every((p) => p.role));
});
test("public model metadata never reveals roles or private decisions", () => {
  const g = new Game("model", { rounds: 8, calls: 120 }, agents);
  g.begin();
  const v = view(g.s);
  assert.ok(v.players.every((p) => p.agent?.modelId && !p.role));
  const packet = g.packet();
  assert.equal(
    packet.player.modelId,
    g.s.players.find((p) => p.id === packet.player.id)?.agent?.modelId,
  );
  assert.ok(packet.roster.every((p) => !("role" in p) && !("modelId" in p)));
});

test("truncated responses never use reasoning text as an action and produce a clear error", async () => {
  const previous = { ...process.env };
  const marker = "PRIVATE_REASONING_MUST_NOT_BECOME_AN_ACTION";
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "length",
            message: { content: "", reasoning_content: marker },
          },
        ],
        usage: { prompt_tokens: 18, completion_tokens: 500 },
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    delete process.env.MODEL_PROVIDER;
    process.env.MODEL_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
    process.env.MODEL_API_KEY = "fake-test-only";
    process.env.MODEL_ID = "mock-truncated";
    const g = new Game();
    g.begin();
    const reply = await modelProvider(g.packet(), new AbortController().signal);
    assert.equal(reply.action, null);
    assert.ok(reply.outputError?.includes("长度上限"));
    assert.equal(reply.outputTokens, 500);
    assert.ok(!JSON.stringify(reply).includes(marker));
    const failed: Provider = async () => reply;
    const session = new Session("model", { rounds: 8, calls: 12 }, failed);
    await session.step();
    await session.step();
    assert.equal(session.game.s.usage.calls, 3);
    assert.ok(session.error?.includes("未形成完整 JSON"));
    assert.equal(
      session.game.s.events.filter((e) => e.type === "wolfDiscuss").length,
      0,
    );
  } finally {
    for (const key of [
      "MODEL_PROVIDER",
      "MODEL_BASE_URL",
      "MODEL_API_KEY",
      "MODEL_ID",
    ]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test("model instructions use phase-specific values rather than embedding a schema to copy", () => {
  const g = new Game();
  g.begin();
  const p = g.packet();
  const system = messages(p)[0].content;
  assert.ok(system.includes("必须填写行动的实际值"));
  assert.ok(system.includes(`你是座位 ${p.player.id} 的 ${p.player.name}`));
  assert.ok(system.includes("只有存活狼人同伴能看见"));
  assert.ok(!system.includes('"additionalProperties":false'));
  assert.ok(!system.includes('"properties":{'));
  const packet = g.packet({ kind: "vote", playerId: "p3" });
  const copy = JSON.stringify(g.s);
  assert.throws(
    () =>
      g.validate(
        { type: "vote", targetId: "not-a-seat", strategySummary: "" },
        { kind: "vote", playerId: "p3" },
      ),
    (err) => {
      const text = (err as Error).message;
      return (
        text.includes("not-a-seat") &&
        packet.task.legalTargets.every((id) => text.includes(id))
      );
    },
  );
  assert.equal(JSON.stringify(g.s), copy);
});

test("public spectators cannot infer night roles from per-model usage or private target errors", () => {
  const s = new Session(
    "model",
    { rounds: 8, calls: 120 },
    undefined,
    () => {},
    agents,
  );
  s.game.begin();
  const id = s.game.s.players[0].agent!.modelId!;
  s.game.s.usage.byModel = {
    [id]: {
      calls: 2,
      failures: 0,
      elapsedMs: 2000,
      inputTokens: 40,
      outputTokens: 20,
      unknownUsage: 0,
    },
  };
  s.commit();
  s.error = "目标非法：私密目标 p3，合法目标 p4,p5";
  const publicView = s.inspect(false),
    god = s.inspect(true);
  assert.equal(publicView.usage.byModel, undefined);
  assert.ok(god.usage.byModel?.[id]);
  assert.ok(!publicView.error?.includes("p3"));
  assert.ok(!publicView.error?.includes("p4"));
  assert.ok(god.error?.includes("p3"));
  assert.ok(s.game.s.usage.byModel[id]);
  s.game.finish("aborted");
  s.commit();
  assert.ok(s.inspect(false).usage.byModel?.[id]);
});
test("replay never shows a future live error even in god view", () => {
  const s = new Session();
  s.game.begin();
  s.commit();
  s.error = "未来错误及私密目标 sentinel";
  assert.equal(s.inspect(true, 0).error, null);
  assert.equal(s.inspect(false, 0).error, null);
  assert.ok(s.inspect(true).error?.includes("sentinel"));
});

// Regression: an actual wolf spoke a team reminder in public and waited for dawn after dawn.
test("wolf requests distinguish public daylight speech from private night discussion", () => {
  const g = new Game();
  const wolf = g.s.players.find(p => p.role === "wolf")!;
  g.s.stage = "day";
  g.s.round = 1;
  const daytime = g.packet({kind: "speak", playerId: wolf.id});
  const publicSystem = messages(daytime)[0].content;
  assert.ok(publicSystem.includes("当前频道：全场公开发言"));
  assert.ok(publicSystem.includes("现在已经天亮"));
  assert.ok(publicSystem.includes("原样广播"));
  assert.ok(publicSystem.includes("严禁出现泄露你真实身份或目标的话"));
  assert.ok(!publicSystem.includes("当前频道：狼人同伴私聊"));
  assert.equal(messages(daytime)[1].content, JSON.stringify(daytime));
  g.s.stage = "night";
  const night = g.packet({kind: "wolfDiscuss", playerId: wolf.id});
  const privateSystem = messages(night)[0].content;
  assert.ok(privateSystem.includes("当前频道：狼人同伴私聊"));
  assert.ok(privateSystem.includes("先商量明天白天要不要跳"));
  assert.ok(privateSystem.includes("全体深水"));
  assert.ok(privateSystem.includes("跳女巫"));
  assert.ok(privateSystem.includes("倒钩"));
  assert.ok(privateSystem.includes("可以改约定"));
  assert.ok(!privateSystem.includes("现在已经天亮"));
  assert.equal(messages(night)[1].content, JSON.stringify(night));
  const villager = g.s.players.find(p => p.role === "villager")!;
  g.s.stage = "day";
  const villagerDay = messages(g.packet({kind: "speak", playerId: villager.id}))[0].content;
  assert.ok(villagerDay.includes("只能跳本局配置中的身份"));
  assert.doesNotMatch(villagerDay, /任何身份都可以跳/);
  assert.ok(villagerDay.includes("暂时不锁票"));
  assert.ok(villagerDay.includes("跳预言家把夜间的刀引开"));
  assert.ok(!villagerDay.includes("一个投票倾向"));
  assert.ok(!villagerDay.includes("不得编造已经发生的查验"));
  const seer = g.s.players.find(p => p.role === "seer")!;
  const seerDay = messages(g.packet({kind: "speak", playerId: seer.id}))[0].content;
  assert.ok(seerDay.includes("也可以藏一手不跳"));
  assert.ok(seerDay.includes("没有新的公开事实就沿用 mind"));
  const goodVote = messages(g.packet({kind: "vote", playerId: villager.id}))[0].content;
  assert.ok(goodVote.includes("不要沿用 mind"));
  assert.match(goodVote, /假设、反问、否认和转述/);
  assert.match(goodVote, /自主决定投给哪位合法目标或弃票/);
  assert.doesNotMatch(goodVote, /这一票就投这个发言的人|必须投其中一人/);
  assert.ok(!goodVote.includes("没有新的公开事实就沿用 mind"));
  const wolfVote = messages(g.packet({kind: "vote", playerId: wolf.id}))[0].content;
  assert.ok(wolfVote.includes("先读当夜狼队约定，再读本轮全部公开发言"));
  assert.ok(wolfVote.includes("不锁死这一票"));
  assert.ok(!wolfVote.includes("这一票就投这个发言的人"));
});

test("the rules list both 12-seat boards but each model sees only its own composition", () => {
  const boards = RULES.find(([title]) => title === "身份配置")![1];
  assert.match(boards, /12 人标准局：狼人×4、预言家×1、女巫×1、猎人×1、白痴×1、村民×4/);
  assert.match(boards, /12 人白狼王局：狼人×3、白狼王×1、预言家×1、女巫×1、猎人×1、守卫×1、村民×4/);
  for (const board of ["standard", "wolfKing"] as const) {
    const g = new Game("demo", undefined, undefined, 12, board);
    g.s.round = 1;
    g.s.stage = "day";
    g.s.tasks = g.exileSpeeches();
    const packet = g.packet();
    const prompt = messages(packet)[0].content;
    assert.ok(prompt.includes(packet.composition));
    assert.equal(packet.board, board);
    assert.doesNotMatch(prompt, /十二人局：4 狼人/);
    if (board === "wolfKing") {
      assert.equal(packet.task.type, "wolfBomb");
      assert.match(prompt, /12 人白狼王局/);
      assert.match(prompt, /白狼王×1/);
      assert.match(prompt, /守卫×1/);
      assert.doesNotMatch(prompt, /白痴×1/);
      assert.match(prompt, /平票补充发言和出局时均不能自爆/);
      assert.match(prompt, /填 null 只放弃这一次机会/);
    } else {
      assert.match(prompt, /12 人标准局/);
      assert.doesNotMatch(prompt, /只有存活的白狼王可以自爆/);
      assert.match(prompt, /白痴×1/);
      assert.doesNotMatch(prompt, /白狼王×1|守卫×1/);
    }
  }
});
