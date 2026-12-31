import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, view, type Kind, type Role } from "../server/engine";
import { demoAction, messages } from "../server/provider";
import { prepareContext, estimateTokens } from "../server/context-window";

function day() {
  const g = new Game();
  const roles: Role[] = [
    "wolf",
    "wolf",
    "seer",
    "witch",
    "villager",
    "villager",
  ];
  g.s.players.forEach((p, i) => (p.role = roles[i]));
  g.s.round = 1;
  g.s.stage = "day";
  return g;
}
const say = (g: Game, id: string, text: string) =>
  g.add("speech", text, "public", id);
const packet = (g: Game, playerId = "p6", kind: Kind = "speak") =>
  g.packet({ playerId, kind });
const cast = (g: Game, votes: Record<string, string | null>, runoff = false) =>
  g.add("votes", "揭票", "public", undefined, { votes, runoff });
const inspect = (g: Game, targetId: string, alignment: string) =>
  g.add("inspect", "本人查验", ["p3"], "p3", { targetId, alignment });
test("改口和不兑现承诺追溯原始事件，投票复核最新承诺，不拿转述作证", () => {
  const g = day();
  say(g, "p1", "我是预言家。我验了4号是金水。我投3号。");
  say(g, "p1", "我投5号。");
  cast(g, { p1: "p5", p2: "p1" });
  assert.ok(!packet(g).goodRead?.cases.find((x) => x.id === "p1"));
  g.s.round = 2;
  say(g, "p1", "我验了4号是查杀。");
  say(g, "p2", "如果我验了4号是好人。你说：“我验了4号是狼”。");
  const p = packet(g);
  const c = p.goodRead!.cases[0];
  assert.equal(c.id, "p1");
  assert.equal(c.priority, "crossCheck");
  assert.deepEqual(
    c.evidence.map((s) => s.kind),
    ["reversed"]
  );
  assert.match(demoAction(p).text!, /查验结果前后不一样/);
  assert.equal(demoAction(packet(g, "p6", "vote")).targetId, "p1");
  assert.doesNotMatch(JSON.stringify(view(g.s)), /goodRead|crossCheck/);
  assert.equal(packet(g, "p2").goodRead, undefined);
});
test("两次有分歧的首轮同票才建立关联，警长票、重投、未揭票及一致票不计", () => {
  const g = day();
  const votes = { p1: "p5", p2: "p5", p3: "p1", p6: null };
  cast(g, votes);
  cast(g, votes, true);
  g.s.round++;
  g.add("sheriffVotes", "警长", "public", undefined, { votes });
  g.add("votes", "私票", ["p6"], undefined, { votes });
  g.add("sealedVote", "未公开", ["p6"], "p6", { targetId: "p5" });
  cast(g, { p1: "p5", p2: "p5", p3: "p5" });
  assert.equal(packet(g).goodRead, undefined);
  g.s.round++;
  cast(g, { p1: "p4", p2: "p4", p3: "p1" });
  const p = packet(g);
  assert.deepEqual(
    p.goodRead!.links.map((x) => x.rounds),
    [[1, 3]]
  );
  assert.deepEqual(p.goodRead!.cases, []);
  assert.equal(demoAction(packet(g, "p4", "potion")).potion, "none");
  assert.match(demoAction(p).text!, /光凭同票/);
  g.s.players[0].alive = false;
  assert.equal(packet(g).goodRead, undefined);
  g.add("wolfBomb", "公开自爆", "public", "p1", { targetId: "p3" });
  const read = packet(g).goodRead!;
  assert.equal(read.cases[0].priority, "question");
  assert.equal(read.cases[0].id, "p2");
  assert.equal(read.cases[0].evidence[0].kind, "aligned");
});
test("私人硬信息仅本席生效，不把对跳、死亡或刀口当确证，平票限定候选", () => {
  const g = day();
  say(g, "p1", "我是预言家。我验了5号是狼。");
  const before = packet(g);
  inspect(g, "p5", "good");
  g.add("wolfDiscuss", "密谋", ["p1", "p2"], "p2", {
    wolfPlan: { duty: "lead" },
  });
  assert.deepEqual(packet(g).goodRead, before.goodRead);
  assert.doesNotMatch(JSON.stringify(messages(packet(g))), /密谋|wolfPlan/);
  const seer = packet(g, "p3", "vote");
  assert.equal(seer.goodRead!.cases[0].priority, "crossCheck");
  assert.equal(demoAction(seer).targetId, "p1");
  assert.equal(demoAction(packet(g, "p3", "inspect")).targetId, "p1");
  inspect(g, "p2", "wolf");
  assert.equal(demoAction(packet(g, "p3", "vote")).targetId, "p2");
  g.s.candidates = ["p5", "p6"];
  const pk = g.packet({ kind: "vote", playerId: "p3", runoff: true });
  assert.deepEqual(pk.goodRead!.cases, []);
  assert.ok([null, "p6"].includes(demoAction(pk).targetId!));
  g.s.players[4].alive = false;
  g.add("dawn", "昨夜离席", "public", undefined, { dead: ["p5"] });
  assert.deepEqual(packet(g).goodRead?.facts ?? [], []);
});
test("翻牌后移除旧嫌疑，复查曾被信任的报验者，恢复和压缩不改变依据", () => {
  const g = day();
  g.add("assessment", "私有", ["p6"], "p6", {
    assessment: {
      suspects: [{ playerId: "p5", reason: "原判断" }],
      trusted: [{ playerId: "p1", reason: "原判断" }],
      intent: "复核",
    },
  });
  say(g, "p1", "我验了5号是狼。");
  g.add("exile", "翻牌", "public", undefined, {
    exiled: "p5",
    foolReveal: true,
  });
  const p = packet(g, "p6", "vote");
  assert.deepEqual(p.goodRead!.retired, ["p5"]);
  assert.equal(p.goodRead!.cases[0].reconsider, "trust");
  const a = demoAction(p);
  assert.equal(a.targetId, "p1");
  assert.ok(!a.assessment?.suspects.some((x) => x.playerId === "p5"));
  const copy = day();
  copy.s = structuredClone(g.s);
  [copy.s.players[0].role, copy.s.players[3].role] = [
    copy.s.players[3].role,
    copy.s.players[0].role,
  ];
  assert.deepEqual(packet(copy, "p6", "vote").goodRead, p.goodRead);
  const compact = prepareContext(
    p,
    16384,
    (x) => estimateTokens(messages(x)),
    12000
  );
  assert.deepEqual(compact.packet.goodRead, p.goodRead);
});
test("说法和实际投票交叉验证，用毒不靠一条查杀，已投出的反向票保留反证", () => {
  const g = day();
  say(g, "p1", "我是预言家。我验了5号是金水。我投2号。");
  cast(g, { p1: "p5", p2: "p1" });
  g.s.round++;
  assert.equal(demoAction(packet(g, "p4", "potion")).potion, "none");
  say(g, "p1", "我是村民。");
  const potion = demoAction(packet(g, "p4", "potion"));
  assert.equal(potion.potion, "poison");
  assert.equal(potion.targetId, "p1");
  const read = packet(g).goodRead!;
  assert.ok(read.cases[0].evidence.some((x) => x.kind === "voteAgainstCheck"));
  g.add("wolfBomb", "公开自爆", "public", "p5", { targetId: "p3" });
  g.s.players[4].alive = false;
  assert.ok(
    packet(g).goodRead?.cases[0].evidence.some((x) => x.kind === "opposed")
  );
});

test("报验有反证立即降权，未对跳查杀只作暂时票选方向", () => {
  const g = day();
  say(g, "p1", "我是预言家。我验了2号是狼。");
  const initial = packet(g, "p6", "vote");
  assert.deepEqual(initial.goodRead?.unopposed, ["p2"]);
  assert.equal(demoAction(initial).targetId, "p2");
  assert.equal(initial.goodRead?.facts.length, 0);
  say(g, "p4", "我验了2号是好人。");
  assert.deepEqual(packet(g, "p6", "vote").goodRead?.unopposed, []);
  say(g, "p3", "我是预言家。我验了5号是狼人。");
  assert.deepEqual(packet(g, "p6", "vote").goodRead?.unopposed, []);
  assert.equal(
    packet(g, "p3", "vote").goodRead?.cases.some(
      (c) => c.id === "p1" && c.evidence.some((x) => x.kind === "ownRole")
    ),
    true
  );
});

test("救药叙述按当夜死亡名单复核，转述、平安夜和出局者身份不能作为实锤", () => {
  const g = day();
  g.add("dawn", "离席", "public", undefined, { dead: ["p5"] });
  g.s.players[4].alive = false;
  say(g, "p1", "我是女巫。昨晚我救了3号玩家。");
  say(g, "p2", "如果我昨晚救了3号玩家。");
  const p = packet(g);
  assert.equal(p.goodRead?.cases.length, 1);
  assert.equal(p.goodRead?.cases[0].evidence[0].kind, "falseSave");
  assert.match(demoAction(p).text!, /一晚只能用一种药/);
  assert.match(messages(p)[0].content, /最多可能有2狼/);
  g.s.round++;
  g.add("dawn", "平安", "public", undefined, { dead: [] });
  say(g, "p2", "昨晚我救了3号。");
  assert.ok(!packet(g).goodRead?.cases.find((c) => c.id === "p2"));
  assert.deepEqual(packet(g).goodRead?.facts, []);
});

test("收回已过时的票口，不能当成违约；转述中出现自称神职也不能诱导守护", () => {
  const g = day();
  say(g, "p1", "我投3号。");
  say(g, "p1", "我投4号。");
  say(g, "p5", "如果我是预言家，我验了1号是狼。");
  cast(g, { p1: "p4", p3: "p4", p6: "p1" });
  assert.equal(packet(g).goodRead, undefined);
});

test("无对跳的金水仅暂缓票选，新增对跳撤销优待，识别自然反跳", () => {
  const g = day();
  say(g, "p1", "我是预言家。我验了2号是好人。");
  const read = packet(g, "p6", "vote").goodRead!;
  assert.deepEqual(read.provisionalGood.sort(), ["p1", "p2"]);
  assert.deepEqual(read.facts, []);
  say(g, "p3", "我才是预言家。");
  const updated = packet(g, "p6", "vote").goodRead!;
  assert.deepEqual(updated.provisionalGood, []);
  assert.ok(
    updated.cases.filter((c) => c.evidence.some((x) => x.kind === "rival"))
      .length === 2
  );
});

test("死亡后仍保留报验反转的反证，不因说话人出局就恢复可信度", () => {
  const g = day();
  say(g, "p1", "我是预言家。我验了4号是好人。");
  g.s.round++;
  say(g, "p1", "我验了4号是狼。");
  g.s.players[0].alive = false;
  assert.deepEqual(packet(g, "p6", "vote").goodRead?.unopposed ?? [], []);
});
