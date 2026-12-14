import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, type Role } from "../server/engine";
import { buildPostgameAnalysis } from "../server/analysis";

function finishedGame() {
  const game = new Game();
  const roles: Role[] = ["wolf", "wolf", "seer", "witch", "villager", "villager"];
  game.s.players.forEach((player, index) => {
    player.role = roles[index];
    player.name = `${index + 1}号`;
    player.alive = !["p1", "p2", "p5"].includes(player.id);
  });
  game.s.events = [];
  game.s.round = 1;
  game.s.stage = "day";
  game.add("wolfVote", "p1 选择袭击 p3", ["p1", "p2"], "p1", { targetId: "p3" });
  game.add("wolfVote", "p2 选择袭击 p3", ["p1", "p2"], "p2", { targetId: "p3" });
  game.add("wolfChoice", "狼人共同目标：p3", ["p1", "p2"], undefined, { victim: "p3", options: ["p3", "p3"] });
  game.add("inspect", "p1 的查验结果：狼人", ["p3"], "p3", { targetId: "p1", alignment: "wolf" });
  game.add("potion", "使用解药：p3", ["p4"], "p4", { potion: "antidote", targetId: "p3" });
  game.add("dawn", "天亮了。昨夜平安，无人离席。", "public", undefined, { dead: [] });
  game.add("speech", "我先听大家发言。", "public", "p5");
  game.add("sealedVote", "p5 → p1", ["p5"], "p5", { targetId: "p1" });
  game.add("sealedVote", "p6 → p1", ["p6"], "p6", { targetId: "p1" });
  game.add("votes", "p5 → p1；p6 → p1", "public", undefined, { votes: { p5: "p1", p6: "p1" }, tally: { p1: 2 }, runoff: false });
  game.add("exile", "p1 被放逐，身份暂不公开。", "public", undefined, { exiled: "p1" });
  game.add("lastWords", "我是狼人。", "public", "p1");
  game.s.round = 2;
  game.s.stage = "night";
  game.add("wolfVote", "p2 选择袭击 p5", ["p2"], "p2", { targetId: "p5" });
  game.add("wolfChoice", "狼人共同目标：p5", ["p2"], undefined, { victim: "p5", options: ["p5"] });
  game.add("potion", "使用毒药：p2", ["p4"], "p4", { potion: "poison", targetId: "p2" });
  game.add("dawn", "天亮了。昨夜离席：p5、p2。", "public", undefined, { dead: ["p5", "p2"] });
  game.s.stage = "finished";
  game.s.result = "good";
  game.add("result", "好人阵营获胜");
  return game.s;
}

test("postgame analysis builds day-by-day narrative and result-aware player ratings", () => {
  const report = buildPostgameAnalysis(finishedGame());
  assert.equal(report.result, "good");
  assert.equal(report.days.length, 2);
  assert.ok(report.days[0].night.some((line) => line.includes("解药")));
  assert.ok(report.days[0].day.some((line) => line.includes("p5 → p1")));
  assert.equal(report.days[1].outcome, "好人阵营获胜");

  const witch = report.players.find((player) => player.id === "p4")!;
  const villager = report.players.find((player) => player.id === "p6")!;
  const seer = report.players.find((player) => player.id === "p3")!;
  assert.equal(witch.stats.saves, 1);
  assert.equal(witch.stats.successfulPoisons, 1);
  assert.ok(witch.score >= 8);
  assert.equal(villager.stats.correctVotes, 1);
  assert.ok(villager.score > seer.score);
  assert.equal(seer.stats.wolfChecks, 1);
  assert.ok(report.players[0].score >= report.players.at(-1)!.score);
  assert.ok(!["S", "A", "B", "C", "D", "E"].includes(witch.grade));
  assert.ok(witch.grade.length >= 2);

  const speaker = report.players.find((player) => player.id === "p5")!;
  assert.equal(speaker.diary[0].entries[0].label, "公开发言");
  assert.equal(speaker.diary[0].entries[0].text, "我先听大家发言。");
  const exiled = report.players.find((player) => player.id === "p1")!;
  assert.ok(exiled.diary[0].entries.some((entry) => entry.label === "遗言" && entry.text === "我是狼人。"));
  assert.equal(speaker.diary.length, 2);
});

test("postgame analysis refuses to judge an unfinished match", () => {
  const game = new Game();
  assert.throws(() => buildPostgameAnalysis(game.s), /只有已结束/);
});

test("a blocked attack earns the guard credit in both new and legacy archives", () => {
  const game = new Game("demo", undefined, undefined, 12, "wolfKing");
  const guard = game.s.players.find((p) => p.role === "guard")!;
  const targetId = game.s.players.find((p) => p.role === "villager")!.id;
  game.begin();
  game.s.night.victim = targetId;
  game.s.tasks = [{ kind: "guard", playerId: guard.id }];
  game.apply({ type: "guard", targetId, strategySummary: "" });
  game.settle();
  game.finish("good");
  const report = () => buildPostgameAnalysis(game.s).players.find((p) => p.id === guard.id)!;
  const saved = game.s.events.find((e) => e.type === "guardSaved")!;
  const current = report();
  assert.equal(current.stats.guardSaves, 1);
  assert.match(current.summary, /成功挡下狼人袭击 1 次/);
  assert.ok(current.highlights.includes("守护挡刀 1 次"));
  delete saved.playerId;
  delete saved.data;
  assert.deepEqual(report(), current);
  saved.round++;
  assert.equal(report().stats.guardSaves, 0);
  assert.equal(current.score, report().score + 1);
});
