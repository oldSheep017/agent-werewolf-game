import React from "react";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view, type Assessment, type Role } from "../server/engine";
import { demoProvider, messages } from "../server/provider";
import { publicDeclarations } from "../server/cognition";
import { buildPostgameAnalysis } from "../server/analysis";
import { sumQuality } from "../server/quality";
import { CognitionPanel, QualityMetrics } from "../client/src/Cognition";

function day() {
  const g = new Game();
  const roles: Role[] = ["wolf", "wolf", "seer", "witch", "villager", "villager"];
  g.s.players.forEach((p, i) => { p.role = roles[i]; });
  g.s.stage = "day";
  g.s.round = 1;
  return g;
}
const speak = (g: Game, id: string, text: string, assessment?: Assessment) => {
  g.s.tasks = [{ playerId: id, kind: "speak" }];
  g.apply({ type: "speak", text, strategySummary: "个人计划", assessment });
};
function opinion(g: Game, owner: string, id: string, trust: boolean, reason: string) {
  const item = { playerId: id, reason };
  g.add("assessment", "个人判断", [owner], owner, {
    kind: "speak",
    assessment: { suspects: trust ? [] : [item], trusted: trust ? [item] : [], intent: "意图哨兵" },
  });
}
const packet = (g: Game, playerId = "p6") => g.packet({ playerId, kind: "vote" });

test("facts, private observations, claims and guesses stay distinct in the actual request", () => {
  const g = day();
  g.add("dawn", "平安夜");
  g.add("wolfDiscuss", "狼队私聊", ["p1", "p2"], "p1");
  g.add("wolfChoice", "狼队结果", ["p1", "p2"]);
  g.add("potion", "只有女巫能看见的记录", ["p4"], "p4", { potion: "antidote", targetId: "p6" });
  speak(g, "p4", "我是女巫。首夜救了6号。");
  opinion(g, "p6", "p4", true, "只是一种推测");
  const p = packet(g);
  const source = (type: string, id?: string) => (id ? packet(g, id) : p).memory.find(e => e.type === type)?.source;
  assert.equal(source("dawn"), "publicFact");
  assert.equal(source("speech"), "statement");
  assert.equal(source("assessment"), "inference");
  assert.equal(source("potion", "p4"), "privateFact");
  assert.equal(source("wolfDiscuss", "p2"), "statement");
  assert.equal(source("wolfChoice", "p2"), "privateFact");
  assert.equal(source("strategy", "p4"), "inference");
  assert.doesNotMatch(JSON.stringify(p), /只有女巫|狼队私聊|狼队结果|意图哨兵/);
  assert.doesNotMatch(messages(p)[0].content, /首夜救了6号/);
  assert.match(messages(p)[0].content, /平安夜不能证明/);
  assert.deepEqual(JSON.parse(messages(p)[1].content), JSON.parse(JSON.stringify(p)));
  assert.ok(g.s.events.every(e => !("source" in e)));
});

test("the villager's claim of first-hand knowledge is flagged regardless of the hidden outcome", () => {
  const g = day();
  g.s.round = 2;
  speak(g, "p4", "我是女巫，首夜我救了6号。");
  speak(g, "p6", "4号说首夜救的是我，我本人是完全知情的：我首夜确实吃到刀了，所以刀口报得对。");
  const p = packet(g);
  assert.equal(p.cognition?.checks[0].kind, "unsupported");
  g.s.night.victim = "p6";
  g.add("guardSaved", "只有上帝知道", "god", "p6", { targetId: "p6" });
  assert.deepEqual(packet(g), p);
  assert.deepEqual(packet(g, "p4").cognition?.checks, []);
  assert.doesNotMatch(JSON.stringify(view(g.s)), /unsupported|只有上帝知道/);
  assert.equal(view(g.s, true).privateState!.reviews.p6.checks[0].quote, "我首夜确实吃到刀了");
  assert.equal(p.task.legalTargets.length, 5);
  assert.equal(p.task.allowAbstain, true);
});

test("each seat remembers its own last explicit opinion, including changes but never old voting intent", () => {
  const g = day();
  opinion(g, "p6", "p1", true, "第一轮依据");
  opinion(g, "p5", "p1", false, "另一席的依据");
  const early = structuredClone(g.s);
  g.s.round++;
  opinion(g, "p6", "p1", false, "核对过投票");
  opinion(g, "p6", "p1", false, "再核对发言");
  opinion(g, "p6", "p4", true, "暂信女巫");
  const p = packet(g);
  assert.equal(p.cognition!.relations.length, 2);
  assert.equal(p.cognition!.relations[0].stance, "suspect");
  assert.equal(p.cognition!.relations[0].changes, 1);
  assert.doesNotMatch(JSON.stringify(p), /意图哨兵|另一席的依据/);
  assert.equal(packet(g, "p5").cognition!.relations[0].changes, 0);
  assert.equal(packet(g, "p4").cognition!.relations.length, 0);
  const now = view(g.s, true).privateState!.reviews.p6;
  assert.equal(now.relations[0].previous?.reason, "第一轮依据");
  assert.equal(now.relations[0].reason, "再核对发言");
  assert.doesNotMatch(JSON.stringify(view(early, true)), /再核对发言/);
  assert.doesNotMatch(JSON.stringify(view(g.s)), /第一轮依据|暂信女巫|再核对发言/);
  p.cognition!.relations[0].changes = 99;
  assert.equal(packet(g).cognition!.relations[0].changes, 1);
});

test("only explicit declarations count, and a sealed or aborted ballot cannot settle a promise", () => {
  const g = day();
  speak(g, "p1", "如果我是预言家，我投2号。3号说：“我是女巫”。我不是猎人。我昨天投2号。我可能投3号。");
  speak(g, "p2", "我是预言家？我投4号还是5号？我暂时压1号。我投12号。");
  speak(g, "p3", "我投1号，我投2号。");
  g.add("speech", "我投1号。", "public", "p4", { sheriff: true });
  g.add("lastWords", "我投1号。", "public", "p4");
  g.add("speech", "我是白痴。", ["p2"], "p2");
  assert.deepEqual(view(g.s).declarations, []);
  speak(g, "p6", "我是村民，我投1号。");
  g.add("sealedVote", "未公开", ["p6"], "p6", { targetId: "p2" });
  const before = view(g.s).declarations;
  assert.equal(before.length, 2);
  assert.ok(before[1].kind === "vote" && !before[1].outcome);
  assert.deepEqual(packet(g, "p3").cognition!.declarations[1].kind, "vote");
  g.add("votes", "统一揭票", "public", undefined, { votes: { p6: "p2" } });
  const d = view(g.s).declarations[1];
  assert.ok(d.kind === "vote" && d.outcome?.targetId === "p2");
  assert.ok(before[1].kind === "vote" && !before[1].outcome);
  g.s.stage = "tie";
  g.add("speech", "我投4号。", "public", "p6");
  g.add("votes", "重投", "public", undefined, { votes: { p6: "p4" }, runoff: true });
  assert.deepEqual(view(g.s).declarations[1], d);
  g.s.stage = "day";
  g.s.round++;
  speak(g, "p6", "我投3号。");
  g.add("wolfBomb", "剩余发言和投票取消。");
  g.finish("wolves");
  const review = buildPostgameAnalysis(g.s).players.find(p => p.id === "p6")!;
  assert.equal(review.quality.promises, 1);
  assert.equal(review.quality.kept, 0);
});

test("role and private evidence conflicts are advisory and use only preceding evidence", () => {
  const g = day();
  speak(g, "p3", "我是村民。我昨晚验了1号是好人。");
  g.add("inspect", "本人查验结果", ["p3"], "p3", { targetId: "p1", alignment: "wolf" });
  assert.equal(packet(g, "p3").cognition!.checks.length, 0);
  opinion(g, "p3", "p2", true, "只给3号的理由");
  speak(g, "p3", "我是预言家。昨晚我查验了1号，结果是好人。我这票投给2号。");
  const checks = packet(g, "p3").cognition!.checks;
  assert.deepEqual(checks.map(c => c.kind).sort(), ["roleChange", "skillConflict", "stanceConflict"]);
  assert.doesNotMatch(JSON.stringify(packet(g)), /skillConflict|只给3号的理由|本人查验结果/);
  assert.doesNotMatch(JSON.stringify(view(g.s)), /skillConflict|只给3号的理由/);
  const fake = day();
  speak(fake, "p1", "我是预言家。昨晚我查验了2号是好人。");
  assert.equal(packet(fake, "p1").cognition!.checks.length, 0);
  assert.equal(publicDeclarations(fake.s.events, fake.s.players).length, 1);
});

test("quality separates actual votes, explicit promises, informed wolves and failed attempts", () => {
  const g = day();
  opinion(g, "p6", "p1", false, "怀疑依据");
  opinion(g, "p6", "p3", true, "可信记录");
  opinion(g, "p1", "p2", true, "已知同伴");
  speak(g, "p6", "我是村民，我投1号。");
  speak(g, "p5", "我投2号。");
  const audit = { kind: "vote" as const, playerId: "p6", atEvent: g.s.events.length, elapsedMs: 1, packet: packet(g) };
  g.s.audits.push({ ...audit, error: "请求失败" }, { ...audit, response: {
    type: "vote", targetId: "p1", strategySummary: "根据发言",
    assessment: { suspects: [], trusted: [], intent: "投1号" },
  } });
  g.add("sealedVote", "封票", ["p6"], "p6", { targetId: "p1" });
  g.add("sealedVote", "封票", ["p5"], "p5", { targetId: null });
  g.add("votes", "揭票", "public", undefined, { votes: { p6: "p1", p5: null } });
  g.finish("good");
  const report = buildPostgameAnalysis(g.s);
  assert.deepEqual(report.quality, {
    reads: 2, aligned: 2, votes: 1, correctVotes: 1, promises: 2, kept: 1,
    attempts: 2, accepted: 1, assessed: 1, changes: 0, flags: 1,
  });
  const villager = report.players.find(p => p.id === "p6")!;
  assert.equal(report.players.find(p => p.id === "p5")!.review.checks[0].kind, "voteChange");
  assert.equal(report.players.find(p => p.id === "p1")!.quality.reads, 0);
  const combined = sumQuality([report.quality, villager.quality]);
  assert.equal(combined.kept, 2);
  assert.equal(combined.promises, 3);
  const metrics = renderToStaticMarkup(<QualityMetrics value={combined} />);
  assert.match(metrics, /67%/);
  assert.match(metrics, /2 \/ 3/);
  const { review } = villager;
  const pub = renderToStaticMarkup(<CognitionPanel declarations={review.declarations} />);
  assert.match(pub, /自称村民/);
  assert.match(pub, /投票一致/);
  assert.doesNotMatch(pub, /可信记录|怀疑依据|值得核对/);
  const details = renderToStaticMarkup(<CognitionPanel declarations={review.declarations} review={review} />);
  assert.match(details, /可信记录/);
  assert.doesNotMatch(details, /已知同伴/);
});

test("no data in legacy records shows no sample instead of 0% or a fabricated decision", () => {
  const g = day();
  g.finish("aborted");
  const { quality } = buildPostgameAnalysis(g.s);
  assert.deepEqual(quality, sumQuality([]));
  const html = renderToStaticMarkup(<QualityMetrics value={quality} />);
  assert.equal(html.match(/无样本/g)?.length, 5);
  assert.doesNotMatch(html, /%|NaN|Infinity/);
});

test("witch and guard only compare dated statements to their own action for that night", () => {
  const g = day();
  g.s.players[4].role = "guard";
  g.add("potion", "使用解药救6号", ["p4"], "p4", { potion: "antidote", targetId: "p6" });
  g.add("guard", "守护2号", ["p5"], "p5", { targetId: "p2" });
  g.s.round = 2;
  g.add("potion", "本夜不用药", ["p4"], "p4", { potion: "none", targetId: null });
  g.add("guard", "守护3号", ["p5"], "p5", { targetId: "p3" });
  speak(g, "p4", "我首夜救了6号。我昨晚救了1号。我救了3号。");
  speak(g, "p5", "首夜我守了1号。昨晚我守护了3号。");
  const reviews = view(g.s, true).privateState!.reviews;
  assert.deepEqual(reviews.p4.checks.map(c => c.quote), ["我昨晚救了1号"]);
  assert.deepEqual(reviews.p5.checks.map(c => c.quote), ["首夜我守了1号"]);
  assert.match(reviews.p4.checks[0].note, /本夜不用药/);
  assert.match(reviews.p5.checks[0].note, /守护2号/);
  assert.doesNotMatch(JSON.stringify(packet(g)), /守护2号|本夜不用药|skillConflict/);
});

test("offline evaluation isolates completed model games, separates camps and omits private text", () => {
  const dir = mkdtempSync(join(tmpdir(), "werewolf-evaluate-"));
  try {
    const g = day();
    opinion(g, "p6", "p2", false, "仅限本人的理由");
    g.finish("good");
    const players = g.s.players.map((p, i) => ({ ...p, agent: { modelId: i === 5 ? "model-b" : "model-a" } }));
    const state = { ...g.s, players, mode: "model" };
    for (const last of [state, { ...state, mode: "demo" }, { ...state, result: "aborted" },
        { ...state, stage: "day", result: null }]) {
      writeFileSync(join(dir, randomUUID() + ".json"), JSON.stringify({ schemaVersion: 1, frames: [last] }));
    }
    writeFileSync(join(dir, randomUUID() + ".voices.json"), "{}");
    const output = execFileSync(process.execPath, ["--import", "tsx", "scripts/evaluate.ts", dir], { encoding: "utf8" });
    assert.doesNotMatch(output, /仅限本人的理由/);
    const { games, results } = JSON.parse(output);
    assert.equal(games, 1);
    assert.equal(results.length, 3);
    assert.ok(results.some((r: { model: string; aligned: number }) => r.model === "model-b" && r.aligned === 1));
    assert.deepEqual(results.map((r: { seats: number }) => r.seats).sort(), [1, 2, 3]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("counterclaims and reports refer to public statements, never hidden roles", () => {
  const g = day();
  speak(g, "p1", "我是预言家。我昨晚查了2号玩家，结果是好人。");
  speak(g, "p3", "我是预言家。我的查验结果：2号玩家是狼人。");
  speak(g, "p4", "如果我是预言家，我查了2号是好人。5号说：“我验了2号是好人”。我验了2号是好人？我验了12号是好人。");
  g.add("speech", "我验了2号是查杀。", ["p5"], "p5");
  const index = packet(g).cognition!;
  assert.deepEqual(index.reports.map(r => [r.playerId, r.targetId, r.claimed]),
    [["p1","p2","good"],["p3","p2","wolf"]]);
  assert.match(index.leads.join(" "), /预言家仅1席.*对2号报验相反/);
  assert.ok(index.reports.every(r => g.s.events.some(e => e.id === r.eventId && e.type === "speech")));
  [g.s.players[0].role,g.s.players[2].role] = [g.s.players[2].role,g.s.players[0].role];
  assert.deepEqual(packet(g).cognition, index);
  speak(g, "p1", "我是村民。我验了2号是查杀。");
  const changed = packet(g).cognition!;
  assert.match(changed.leads.join(" "), /自称从预言家改为村民.*报验反转/);
  assert.doesNotMatch(changed.leads.join(" "), /报验相反|预言家仅/);
  assert.match(messages(packet(g))[0].content, /反证/);
});

test("vote evidence excludes pending votes, sheriff ballots and runoffs", () => {
  const g = day();
  speak(g, "p1", "我投2号。我昨晚验了4号是金水。");
  g.add("votes", "密票", ["p1"], undefined, {votes:{p1:"p4"}});
  g.add("sheriffVotes", "警长", "public", undefined, {votes:{p1:"p4"}});
  assert.deepEqual(packet(g).cognition!.leads, []);
  g.add("votes", "揭票", "public", undefined, {votes:{p1:"p4",p5:"p3"}});
  const before = packet(g).cognition!.leads;
  assert.match(before.join(" "), /说投2号.*实际投4号.*报4号为好人/);
  g.add("votes", "重投", "public", undefined, {votes:{p1:"p4",p5:"p3"},runoff:true});
  assert.deepEqual(packet(g).cognition!.leads, before);
  g.s.round++;
  g.add("votes", "揭票", "public", undefined, {votes:{p5:"p3"}});
  assert.match(packet(g).cognition!.leads.join(" "), /5号连续两日投3号/);
});

test("only seer sees private results and demo revises suspicion when public accusations conflict", async () => {
  const g = day();
  opinion(g,"p3","p5",false,"旧怀疑");
  g.add("inspect","本人查验",["p3"],"p3",{targetId:"p5",alignment:"good"});
  speak(g,"p1","我是预言家。我查验了5号玩家是狼人。");
  const p = packet(g,"p3");
  assert.equal(p.cognition?.ownResults?.[0].targetId,"p5");
  assert.ok(!("ownResults" in packet(g).cognition!));
  assert.doesNotMatch(JSON.stringify(view(g.s)),/ownResults|本人查验/);
  const vote = async (runoff = false) => {
    const request = g.packet({playerId:"p3",kind:"vote",runoff});
    return (await demoProvider(request,new AbortController().signal)).action as import("../server/engine").Action;
  };
  const a = await vote();
  assert.equal(a.targetId,"p1");
  assert.ok(!a.assessment!.suspects.some(x => x.playerId === "p5"));
  assert.match(a.assessment!.intent,/1号/);
  g.add("inspect","本人查验",["p3"],"p3",{targetId:"p2",alignment:"wolf"});
  assert.equal((await vote()).targetId,"p2");
  g.s.candidates = ["p5","p6"];
  const tie = await vote(true);
  assert.ok(tie.targetId === "p6" || tie.targetId === null);
  assert.doesNotMatch(JSON.stringify(tie.assessment?.suspects),/本人查验为狼人/);
});

test("spoken reports accept a matching seat name and split results but ignore hearsay", () => {
  const g = day();
  const name = packet(g).roster[1].name;
  speak(g, "p1", "**我是预言家，昨晚验的2号，查杀，他是狼人。**");
  speak(g, "p3", `昨晚我验的是2号${name}，结果**好人**。`);
  speak(g, "p4", "昨晚我验的是2号别人，结果狼人。我验了2号，3号是狼。");
  speak(g, "p5", "他说，我验了1号，查杀。‘我验了6号，金水’，这是原话。1号跳预言家，昨晚验的2号，查杀。");
  const reports = packet(g).cognition!.reports;
  assert.deepEqual(reports.map(r => [r.playerId,r.targetId,r.claimed]), [
    ["p1","p2","wolf"], ["p3","p2","good"],
  ]);
});
