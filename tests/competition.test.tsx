import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, type Role, type Kind, type Audit } from "../server/engine";
import { tacticalSignals, tacticsBrief } from "../server/tactics";
import { messages } from "../server/provider";
import {
  dialogueBrief,
  similarSpeech,
} from "../server/character-engine/dialogue";
import { battleSeats } from "../server/competition";
import { battleScore, rankBattles } from "../shared/competition";
import {
  adjustment,
  parseExperiment,
  runExperiment,
} from "../server/experiment";
import { Competition } from "../admin/Competition";
import { Session } from "../server/session";

function table() {
  const game = new Game();
  const roles: Role[] = [
    "wolf",
    "wolf",
    "seer",
    "witch",
    "villager",
    "villager",
  ];
  game.s.players.forEach((p, i) => {
    p.role = roles[i];
    p.agent!.modelId = "model" + i;
  });
  game.s.round = 1;
  game.s.stage = "day";
  return game;
}
const packet = (g: Game, playerId: string, kind: Kind = "speak") =>
  g.packet({ playerId, kind });

test("狼队按同伴公开跳法、多个独立票口和胜线切换策略，不给好人传递狼队计划", () => {
  const g = table();
  assert.match(tacticsBrief(packet(g, "p1", "wolfDiscuss")), /单人悍跳/);
  g.add("speech", "我是预言家。", "public", "p2");
  g.add("speech", "我投1号。", "public", "p3");
  g.add("speech", "我投1号。", "public", "p4");
  const cue = tacticsBrief(packet(g, "p1"));
  assert.match(cue, /避免重复悍跳/);
  assert.match(cue, /倒钩/);
  g.add("speech", "我投2号。", "public", "p4");
  assert.equal(tacticalSignals(packet(g, "p1")).exposed, false);
  g.s.players[5].alive = false;
  assert.match(tacticsBrief(packet(g, "p1", "vote")), /集中冲锋/);
  const before = messages(packet(g, "p5"))[0].content;
  g.add("wolfDiscuss", "同伴的私人暗号", ["p1", "p2"], "p1");
  assert.equal(messages(packet(g, "p5"))[0].content, before);
  assert.doesNotMatch(tacticsBrief(packet(g, "p5")), /狼队有人|集中冲锋|同伴/);
});

test("神职按风险和本人查验决定隐藏或亮牌，技能只参考合法候选", () => {
  const g = table();
  assert.match(tacticsBrief(packet(g, "p3")), /隐藏神职/);
  g.add("inspect", "确认", ["p3"], "p3", { targetId: "p2", alignment: "wolf" });
  assert.match(tacticsBrief(packet(g, "p3")), /亮明身份/);
  assert.match(tacticsBrief(packet(g, "p3", "vote")), /本人已查验/);
  assert.match(tacticsBrief(packet(g, "p4")), /隐藏神职/);
  g.add("speech", "我是预言家。", "public", "p2");
  assert.equal(tacticalSignals(packet(g, "p3", "inspect")).pivot, undefined);
  g.add("speech", "我是预言家。", "public", "p5");
  assert.equal(tacticalSignals(packet(g, "p3", "inspect")).pivot, "p5");
  g.s.night.victim = "p5";
  const pot = packet(g, "p4", "potion");
  assert.deepEqual(adjustment(pot, { type: "potion", strategySummary: "" }), {
    potion: "antidote",
    targetId: "p5",
  });
  g.s.potions.antidote = false;
  assert.equal(
    adjustment(packet(g, "p4", "potion"), {
      type: "potion",
      strategySummary: "",
    }),
    undefined
  );
});

test("即时回应指向前一位的公开票口，近似复读忽略座号，不把原话拼入系统指令", () => {
  const g = table();
  const line = "我觉得5号的态度特别可疑，先说一下你刚才的理由好吗？";
  assert.equal(similarSpeech(line, line.replace("5号", "12号玩家")), true);
  assert.equal(similarSpeech("我投2号", "我投3号"), false);
  g.add("speech", line, "public", "p3");
  g.add("speech", line.replace("5号", "6号"), "public", "p3");
  g.add("speech", "我投1号。特殊提示甲乙丙。", "public", "p4");
  g.s.tasks = [{ kind: "speak", playerId: "p3" }];
  const p = g.packet();
  assert.match(dialogueBrief(p), /刚给出票口/);
  assert.match(dialogueBrief(p), /高度相似/);
  assert.match(dialogueBrief(p), /最后发言/);
  assert.doesNotMatch(messages(p)[0].content, /特殊提示甲乙丙/);
});

test("排行榜只计已结算真实模型席，重投按票计、狼队误放逐按轮计，缺项不按零分", () => {
  const g = table();
  g.add("votes", "票", "public", undefined, {
    votes: { p1: "p5", p3: "p1", p4: null },
  });
  g.add("votes", "重投", "public", undefined, {
    votes: { p1: "p5", p3: "p5" },
    runoff: true,
  });
  g.add("exile", "出局", "public", undefined, { exiled: "p5" });
  g.add("assessment", "隐私", ["p3"], "p3", {
    assessment: {
      suspects: [{ playerId: "p1", reason: "秘密判断" }],
      trusted: [],
      intent: "计划",
    },
  });
  g.s.mode = "model";
  assert.deepEqual(battleSeats(g.s), []);
  g.finish("good");
  const rows = battleSeats(g.s);
  assert.equal(rows.length, 6);
  const seer = rows.find((r) => r.role === "seer")!;
  assert.deepEqual(
    [seer.votes, seer.hits, seer.reads, seer.aligned],
    [2, 1, 1, 1]
  );
  assert.equal(battleScore(seer), 85);
  assert.equal(battleScore(rows.find((r) => r.role === "witch")!), 100);
  const wolf = rows.find((r) => r.model === "model0")!;
  assert.deepEqual(
    [wolf.days, wolf.misexiles, wolf.votes, battleScore(wolf)],
    [1, 1, 0, 50]
  );
  assert.equal(
    rankBattles(rows, "role").find((r) => r.key === "wolf")?.seats,
    2
  );
  assert.equal(rankBattles(rows, "board").length, 1);
  assert.doesNotMatch(
    JSON.stringify(rows),
    /秘密判断|隐私|playerId|personaId|packet/
  );
  g.s.result = "draw";
  assert.deepEqual(battleSeats(g.s), []);
  g.s.result = "aborted";
  assert.deepEqual(battleSeats(g.s), []);
  g.s.result = "wolves";
  g.s.mode = "demo";
  assert.deepEqual(battleSeats(g.s), []);
});

test("跳过换模型和真人席位，区分混合策略与未标记历史数据，翻牌不记误放逐", () => {
  const g = table();
  g.s.mode = "model";
  g.add("votes", "票", "public", undefined, { votes: { p1: "p5" } });
  g.add("exile", "翻牌", "public", undefined, {
    exiled: "p5",
    foolReveal: true,
  });
  g.add("strategy", "真人发言", ["p4"], "p4");
  const audit = {
    playerId: "p3",
    modelId: "model2",
    tacticsVersion: "p1",
    response: { type: "speak" },
  } as Audit;
  g.s.audits.push(audit, { ...audit, playerId: "p2", modelId: "changed" });
  g.finish("wolves");
  const rows = battleSeats(g.s);
  assert.equal(rows.length, 4);
  assert.equal(rows.find((r) => r.role === "wolf")?.misexiles, 0);
  assert.equal(rows.find((r) => r.role === "seer")?.version, "P1");
  g.s.audits.push({ ...audit, playerId:"p1", modelId:"model0", tacticsVersion:"p1.1" });
  assert.ok(battleSeats(g.s).some(r=>r.role==="wolf" && r.version==="P1.1"));
  g.s.audits.push({ ...audit, playerId:"p5", modelId:"model4", tacticsVersion:"p1.2" });
  assert.ok(battleSeats(g.s).some(r=>r.version==="P1.2"));
  g.s.audits.push({ ...audit, tacticsVersion: undefined });
  assert.equal(
    battleSeats(g.s).find((r) => r.role === "seer")?.version,
    "混合"
  );
});

test("新模型行动审计记录 P0.1.4 版本", async () => {
  const session = new Session("model", undefined, async (p) => ({
    elapsedMs: 1,
    action: {
      type: p.task.type,
      text: "今晚先听建议。",
      strategySummary: "讨论",
    },
  }));
  await session.step();
  await session.step();
  assert.equal(session.game.s.audits.at(-1)?.tacticsVersion, "p0.1.4");
});

test("离线模拟可复现、可取消，限制参数，四种板型均通过裁判结算", async () => {
  const query = new URLSearchParams("scenario=6&camp=good&pairs=2&seed=123");
  const options = parseExperiment(query);
  for (const invalid of [
    "pairs=31",
    "pairs=1.5",
    "seed=-1",
    "camp=other",
    "scenario=toString",
  ]) {
    const params = new URLSearchParams(query);
    const [k, v] = invalid.split("=");
    params.set(k, v);
    assert.throws(() => parseExperiment(params));
  }
  assert.deepEqual(await runExperiment(options), await runExperiment(options));
  await assert.rejects(
    runExperiment(options, () => true),
    /取消/
  );
  for (const scenario of ["6", "9", "12", "wolfKing"] as const) {
    const result = await runExperiment({
      ...options,
      scenario,
      camp: "wolves",
    });
    for (const t of [result.baseline, result.variant])
      assert.equal(t.wins + t.losses + t.draws + t.aborted, 2);
    assert.equal(result.baseline.changes, 0);
  }
});

test("观测台渲染排行及模拟工具，日期和板型筛选含空状态", () => {
  const g = table();
  g.s.mode = "model";
  g.finish("good");
  const rows = battleSeats(g.s);
  const html = renderToStaticMarkup(
    <Competition rows={rows} from="" size="6" />
  );
  assert.match(html, /模型榜/);
  assert.match(html, /离线策略对照/);
  assert.match(html, /model1/);
  assert.match(
    renderToStaticMarkup(<Competition rows={rows} from="" size="王" />),
    /没有符合筛选条件/
  );
  assert.match(
    renderToStaticMarkup(<Competition rows={rows} from="2999-01-01" size="" />),
    /没有符合筛选条件/
  );
});

test("核对改票只引用可见事件，私有封票不提前触发，缺失原文时不引用", () => {
  const g = table();
  g.add("speech", "我投1号。", "public", "p5");
  g.add("sealedVote", "封存", ["p5"], "p5", { targetId: "p2" });
  assert.doesNotMatch(tacticsBrief(packet(g, "p4")), /揭票差异/);
  g.add("votes", "揭晓", "public", undefined, { votes: { p5: "p2" } });
  const p = packet(g, "p4");
  assert.match(tacticsBrief(p), /揭票差异/);
  p.memory = p.memory.filter((e) => e.type !== "speech");
  assert.doesNotMatch(tacticsBrief(p), /揭票差异/);
});

test("警上发言不被误称为白天发言的上一位", () => {
  const g = table();
  g.add("speech", "我是预言家。", "public", "p2", { sheriff: true });
  g.s.tasks = [{ kind: "speak", playerId: "p3" }];
  assert.doesNotMatch(dialogueBrief(g.packet()), /上一位刚/);
});
