import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, type Action, type Kind, type Role } from "../server/engine";
import { Session } from "../server/session";
import { detectAwareness } from "../server/awareness";
import { messages } from "../server/provider";
import { prepareContext, estimateTokens } from "../server/context-window";
import {
  potionOutlook,
  wolfOutlook,
  wolfBounds,
} from "../server/night-outlook";
import { evidenceBrief } from "../server/evidence";

function setup(g = new Game()) {
  const roles: Role[] = [
    "wolf",
    "wolf",
    "seer",
    "witch",
    "villager",
    "villager",
  ];
  g.s.players.forEach((r, i) => (r.role = roles[i]));
  g.s.round = 1;
  g.s.stage = "day";
  return g;
}
function secondNight(g: Game) {
  g.add("dawn", "平安夜", "public", undefined, { dead: [] });
  g.s.players[2].alive = false;
  g.s.round = 2;
  g.s.stage = "night";
  g.s.potions.antidote = false;
  g.s.night.victim = "p5";
  return g;
}
const packet = (g: Game, playerId = "p5", kind: Kind = "vote") =>
  g.packet({ playerId, kind });
const say = (g: Game, id: string, text: string) => {
  g.add("speech", text, "public", id);
  return g.s.events.at(-1)!.id;
};
const red = "我是预言家，昨晚验的1号，查杀。";
test("口语铺垫后的两份相反阵营报验都能进入清单，只有一人明跳也不能当单边", () => {
  const g = setup();
  say(g, "p3", "先说一件我确认的事：昨晚我查验了2号，结果是**好人**。");
  say(
    g,
    "p1",
    "我是预言家。我要说的是自己的视角：**我查验了5号，结果是狼人。**"
  );
  const p = packet(g, "p6");
  assert.deepEqual(
    p.cognition?.reports.map((x) => [x.playerId, x.targetId, x.claimed]),
    [
      ["p3", "p2", "good"],
      ["p1", "p5", "wolf"],
    ]
  );
  assert.deepEqual(p.goodRead?.unopposed, []);
  assert.deepEqual(p.goodRead?.facts, []);
});
test("曲解银水和混淆查验时间可追溯，遗言重复报验仍指向最初争论", () => {
  const g = setup();
  const caution = say(
    g,
    "p4",
    "无论哪种，**被救的人身份都不做铁好**，只是轮次没亏。"
  );
  say(g, "p6", "我看这两人都是狼。");
  const doubt = say(
    g,
    "p5",
    "你是把所有被救的人都圈进可疑名单了吗？好人被救，怎么就铁定不做好了呢？"
  );
  const check = say(g, "p3", red);
  const reply = say(
    g,
    "p1",
    "3号玩家，你说你是预言家验了我。你不可能今天白天再验我。"
  );
  const expected = [
    { kind: "certainty", eventId: doubt, relatedId: caution },
    { kind: "timing", eventId: reply, relatedId: check },
  ];
  const p = packet(g);
  assert.deepEqual(p.goodRead?.sourceChecks, expected);
  assert.deepEqual(p.goodRead?.unopposed, ["p1"]);
  assert.match(messages(p)[0].content, /白天公布不等于白天查验/);
  secondNight(g);
  g.add("lastWords", red, "public", "p3");
  const w = packet(g, "p4", "potion");
  const { packet: small, context } = prepareContext(
    w,
    16384,
    (x) => estimateTokens(messages(x)),
    12000
  );
  assert.ok(!context.blocked);
  assert.deepEqual(small.goodRead?.sourceChecks, expected);
  assert.match(evidenceBrief(small), /白天公布不等于白天查验/);
});
test("附加狼坑被反驳不等同推翻报验，狼可以有意误导，好人看不到私验", () => {
  const g = setup();
  g.add("inspect", "本人查验", ["p3"], "p3", {
    targetId: "p1",
    alignment: "wolf",
  });
  const from = say(
    g,
    "p3",
    "我跳预言家，1号是狼人。昨晚我查验了1号，结果为狼人。1号帮5号说话是在给狼队友洗白。"
  );
  const text =
    "3号，你报1号狼人，但你说他洗白5号。这个前提错了，你后面的狼坑推演还怎么立得住？";
  const liar = packet(g, "p2", "speak");
  assert.equal(
    detectAwareness(liar, {
      type: "speak",
      text,
      strategySummary: "利用推论漏洞替同伴解围",
    }),
    undefined
  );
  const reply = say(g, "p2", text);
  const p = packet(g);
  assert.deepEqual(p.goodRead?.sourceChecks, [
    { kind: "inference", eventId: reply, relatedId: from },
  ]);
  assert.deepEqual(p.goodRead?.facts, []);
  assert.match(evidenceBrief(p), /附带的站队推测/);
  assert.match(evidenceBrief(packet(g, "p3")), /公开可藏验或佯报/);
  assert.equal(evidenceBrief(liar), "");
});
test("五人残局按上下界对照，不随隐藏刀口或真实在场狼数变化", () => {
  const g = secondNight(setup());
  const witch = () => packet(g, "p4", "potion");
  const p = witch();
  assert.deepEqual(wolfBounds(p), { min: 1, max: 2 });
  const outlook = potionOutlook(p);
  assert.match(
    outlook,
    /若2狼3好：不用药→2狼2好（狼胜），毒狼→1狼2好（未达胜线），误毒另一好人→2狼1好（狼胜）/
  );
  assert.match(
    outlook,
    /若1狼4好：不用药→1狼3好（未达胜线），毒狼→0狼3好（好人胜）/
  );
  assert.match(messages(p)[0].content, /被救者也可能是自刀狼/);
  g.s.night.victim = "p4";
  g.s.players[2].role = "wolf";
  g.s.players[0].role = "seer";
  assert.equal(witch().task.potions?.victim, null);
  assert.equal(potionOutlook(witch()), outlook);
  g.s.potions.poison = false;
  assert.equal(potionOutlook(witch()), "");
  assert.equal(potionOutlook(packet(g)), "");
});
test("屠边、屠城和有守卫的局面不套用人数追平或无守卫结论", () => {
  const g = secondNight(setup());
  for (const rule of ["edge", "city"] as const) {
    g.s.limits.winRule = rule;
    const hint = potionOutlook(packet(g, "p4", "potion"));
    assert.match(hint, rule === "edge" ? /屠边/ : /屠城/);
    assert.doesNotMatch(hint, /2狼2好（狼胜）/);
  }
  const large = new Game("demo", undefined, undefined, 12, "wolfKing");
  large.s.stage = "night";
  large.s.round = 2;
  large.add("dawn", "平安夜", "public", undefined, { dead: [] });
  const w = large.s.players.find((x) => x.role === "witch")!;
  const hint = potionOutlook(packet(large, w.id, "potion"));
  assert.match(hint, /同守同救仍死/);
  assert.doesNotMatch(hint, /人人能推知/);
});
test("单边查杀下允许投被查者、反投报验者、另投和弃票，女巫可留毒或选任何合法目标", async () => {
  const actions: Action[] = [
    ...["p1", "p3", "p2", null].map((targetId) => ({
      type: "vote" as const,
      targetId,
      strategySummary: "根据发言自主决定",
    })),
    ...[null, "p1", "p2", "p5", "p6"].map((targetId) => ({
      type: "potion" as const,
      targetId,
      potion: targetId ? ("poison" as const) : ("none" as const),
      strategySummary: "权衡误伤和轮次风险",
    })),
  ];
  for (const action of actions) {
    const s = new Session("model", undefined, async () => ({
      action,
      elapsedMs: 1,
    }));
    const g = setup(s.game);
    say(g, "p3", red);
    if (action.type === "potion") secondNight(g);
    g.s.tasks = [
      { kind: action.type, playerId: action.type === "vote" ? "p5" : "p4" },
    ];
    await s.step();
    assert.equal(s.error, null);
    assert.equal(g.s.audits.length, 1);
    assert.equal(g.s.audits[0].tacticsVersion, "p0.1.4");
    assert.deepEqual(g.s.audits[0].response, action);
  }
});
test("狼队按候选刀口推算在场人员，区分条件预案、改刀和明确冲突", () => {
  const g = secondNight(setup());
  g.add("wolfDiscuss", "今晚刀4号。", ["p1", "p2"], "p1", {
    wolfPlan: { duty: "lead", attack: "p4" },
  });
  const p = packet(g, "p2", "wolfDiscuss");
  assert.match(wolfOutlook(p), /若仅4号被刀死，余席：1号、2号、5号、6号/);
  assert.equal(wolfOutlook(packet(g, "p4", "potion")), "");
  const issue = (text: string) =>
    detectAwareness(p, {
      type: "wolfDiscuss",
      text,
      strategySummary: "考虑刀口",
    });
  assert.equal(issue("今晚刀4号，明天我们一起推他，先去掉这个威胁。"), "101");
  for (const line of [
    "今晚刀4号，如果他获救，明天我们一起推他。",
    "今晚刀4号，明天推5号。",
    "今晚刀4号，改刀后明天推他。",
    "你说“今晚刀4号，明天推他”，不合理。",
  ])
    assert.equal(issue(line), undefined, line);
  g.s.players[0].alive = false;
  const solo = packet(g, "p2", "wolfDiscuss");
  assert.equal(
    detectAwareness(solo, {
      type: "wolfDiscuss",
      text: "只剩我一个狼人。5号有可能是我们的队友。",
      strategySummary: "",
    }),
    "100"
  );
  assert.equal(
    detectAwareness(solo, {
      type: "wolfDiscuss",
      text: "你有什么建议吗？",
      strategySummary: "",
    }),
    "41"
  );
});
test("核对称呼和意外泄露私聊，保留引用、策略性诈身份和佯报", () => {
  const g = setup();
  const testLine = (id: string, text: string, strategySummary = "") =>
    detectAwareness(packet(g, id, "speak"), {
      type: "speak",
      text,
      strategySummary,
    });
  assert.equal(
    testLine(
      "p6",
      "3号，你刚才问过。1号2号被验了所以排除，4号是你自己，这我都懂。"
    ),
    "96"
  );
  say(g, "p3", "4号，昨晚验了谁？");
  assert.equal(testLine("p6", "3号，你刚才问过。4号是你自己验的。"), undefined);
  const leak =
    "2号，我就问你一件事——你投我的时候，是按我说的深水，还是你自己改的主意？";
  assert.equal(testLine("p1", leak), "29");
  assert.equal(
    testLine("p1", leak, "佯报：假装与对方商量过来扰乱判断"),
    undefined
  );
  assert.equal(
    testLine("p1", "我是预言家，昨晚验的3号，查杀。", "佯报：悍跳抢先报验"),
    undefined
  );
  assert.equal(testLine("p4", "我只是个村民。", "藏女巫身份"), undefined);
});

test("首日说明两步败局风险，投票和用药的格式示例不预填首位或留药", () => {
  const g = setup();
  g.add("potion", "救人", ["p4"], "p4", { potion: "antidote", targetId: "p5" });
  g.add("dawn", "平安夜", "public", undefined, { dead: [] });
  const vote = messages(packet(g))[0].content;
  assert.match(vote, /误放好人、今晚再只刀死一个好人就会追平/);
  assert.match(vote, /人人都能推知用了药/);
  assert.doesNotMatch(vote, /"type":"vote","targetId":"p1"|你救过5号/);
  assert.match(
    messages(packet(g, "p4"))[0].content,
    /你救过5号。只知遇袭，不知阵营/
  );
  const night = setup();
  night.s.stage = "night";
  night.s.night.victim = "p5";
  const p = packet(night, "p4", "potion");
  const instruction = messages(p)[0].content;
  assert.doesNotMatch(instruction, /"potion":"none"/);
  assert.match(instruction, /"none"、"antidote"、"poison"/);
  for (const potion of ["none", "antidote", "poison"] as const) {
    const a: Action = {
      type: "potion",
      potion,
      targetId: potion === "none" ? null : "p5",
      strategySummary: "判断刀口与自刀风险",
    };
    night.validate(a, { kind: "potion", playerId: "p4" });
    assert.equal(detectAwareness(p, a), undefined);
  }
});
