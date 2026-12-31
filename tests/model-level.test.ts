import { test } from "node:test";
import assert from "node:assert/strict";
import { modelLevels, type ModelPlan } from "../shared/model-level";
import type { BattleSeat } from "../shared/competition";
import { Session } from "../server/session";
import { messages } from "../server/provider";
import { modelGuidance } from "../server/model-guidance";
import { battleSeats } from "../server/competition";
import { Game } from "../server/engine";

function seat(won: boolean): BattleSeat {
  return {
    model: "same",
    role: "villager",
    day: "2026-12-24",
    board: "6",
    version: "P1.4",
    won,
    votes: 0,
    hits: 0,
    aligned: 0,
    reads: 0,
    misexiles: 0,
    days: 0,
    repeats: 0,
    comparisons: 0,
    checks: { accepted: 1, cover: false, facts: false, format: false },
  };
}
test("同局多席只占一局权重，无成功行动不计入门槛", () => {
  const many = Array.from({ length: 10 }, () => seat(true));
  const matches = [many, [seat(false)], [seat(false)], [seat(false)]];
  const empty = seat(true);
  empty.checks!.accepted = 0;
  const [a] = modelLevels([...matches, [empty]]);
  assert.equal(a.games, 4);
  assert.equal(a.score, 25);
  assert.equal(a.level, "观察中");
  assert.deepEqual(a.focus, []);
  assert.equal(modelLevels([...matches, [seat(true)]])[0].level, "常规");
  assert.equal(modelLevels([...matches, [seat(false)]])[0].level, "基础");
  assert.equal(
    modelLevels([
      [seat(true)],
      [seat(true)],
      [seat(true)],
      [seat(false)],
      [seat(false)],
    ])[0].level,
    "进阶",
  );
});

test("错误按局去重，投狼率独立检查样本量", () => {
  const bad = seat(false);
  bad.checks!.format = true;
  bad.votes = 1;
  const matches = [
    [bad, bad, bad],
    [seat(true)],
    [seat(false)],
    [seat(false)],
    [seat(true)],
  ];
  const first = modelLevels(matches)[0];
  assert.ok(!first.focus.includes("format") && !first.focus.includes("vote"));
  const second = modelLevels([...matches, [bad, bad, bad, bad, bad]])[0];
  assert.ok(second.focus.includes("format") && second.focus.includes("vote"));
});

test("同模型按阵营和行动定向提醒，不传历史分数，续局保持开局方案", () => {
  const plans: ModelPlan[] = [
    { model: "same", focus: ["vote", "cover", "pack", "counter"] },
  ];
  const pool = [
    { id: "x", label: "test", brand: "qwen" as const, jsonMode: true, modelId: "same" },
  ];
  const s = new Session(
    "model",
    undefined,
    undefined,
    undefined,
    pool,
    6,
    undefined,
    "standard",
    undefined,
    undefined,
    undefined,
    plans,
  );
  plans[0].focus = [];
  const g = s.game;
  g.s.round = 1;
  g.s.stage = "day";
  const good = g.s.players.find((p) => p.role === "villager")!;
  const wolf = g.s.players.find((p) => p.role === "wolf")!;
  const goodVote = g.packet({ kind: "vote", playerId: good.id });
  assert.match(modelGuidance(goodVote), /两个合法候选/);
  assert.doesNotMatch(modelGuidance(goodVote), /夜聊分工|同伴的提案/);
  const speech = g.packet({ kind: "speak", playerId: wolf.id });
  const prompt = messages(speech);
  assert.match(prompt[0].content, /逐句检查/);
  assert.doesNotMatch(modelGuidance(speech), /预想对手/);
  assert.ok(!Object.hasOwn(JSON.parse(prompt[1].content), "focus"));
  s.commit();
  const restored = new Session(
    "demo",
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    s.frames,
  );
  assert.equal(
    modelGuidance(restored.game.packet({ kind: "speak", playerId: wolf.id })),
    modelGuidance(speech),
  );
  restored.game.s.players.find((p) => p.id === wolf.id)!.agent!.modelId =
    "replacement";
  assert.equal(
    modelGuidance(restored.game.packet({ kind: "speak", playerId: wolf.id })),
    "",
  );
  s.close();
  restored.close();
});

test("已纠正的狼队泄密只计匿名异常，不把网络失败当格式错误", () => {
  const g = new Game();
  const player = g.s.players.find((p) => p.role === "wolf")!;
  player.agent!.modelId = "same";
  g.s.mode = "model";
  const audit = {
    atEvent: 1,
    elapsedMs: 1,
    modelId: "same",
    playerId: player.id,
    kind: "speak" as const,
    packet: g.packet({ kind: "speak", playerId: player.id }),
  };
  g.s.audits.push(
    { ...audit, awareness: "29", error: "保密" },
    { ...audit, error: "HTTP 429" },
    {
      ...audit,
      response: { type: "speak", text: "你好", strategySummary: "不公开" },
    },
  );
  g.finish("wolves");
  const row = battleSeats(g.s).find((r) => r.model === "same")!;
  assert.deepEqual(row.checks, {
    accepted: 1,
    cover: true,
    format: false,
    facts: false,
  });
  assert.doesNotMatch(JSON.stringify(row), /保密|不公开|你好/);
});
