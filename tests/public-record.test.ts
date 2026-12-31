import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Game,
  view,
  type Action,
  type Role,
  type Kind,
} from "../server/engine";
import { detectAwareness } from "../server/awareness";
import { recordBrief, ballots } from "../server/public-record";
import { spokenReports } from "../server/cognition";
import { Session } from "../server/session";
import { messages } from "../server/provider";
import { estimateTokens, prepareContext } from "../server/context-window";
import { battleSeats } from "../server/competition";
import { rankBattles } from "../shared/competition";

function day(g = new Game()) {
  const roles: Role[] = [
    "wolf",
    "wolf",
    "seer",
    "villager",
    "villager",
    "witch",
  ];
  g.s.players.forEach((x, i) => {
    x.role = roles[i];
    x.name = ["肖恩", "琳赛", "乔伊", "杰西", "苏珊", "贝拉"][i];
  });
  g.s.round = 1;
  g.s.stage = "day";
  return g;
}
function speak(g: Game, id: string, text: string) {
  g.add("speech", text, "public", id);
  return g.s.events.at(-1)!.id;
}
const packet = (g: Game, playerId = "p4", kind: Kind = "speak") =>
  g.packet({ playerId, kind });
const say = (text: string, strategySummary = ""): Action => ({
  type: "speak",
  text,
  strategySummary,
});
const vote = (
  strategySummary: string,
  targetId: string | null = "p1"
): Action => ({ type: "vote", targetId, strategySummary });
const red =
  "不过我倒是决定站出来了，首夜验了1号肖恩，结果非常明确是狼人。现在轮到我发言，我就直接报出查验，**1号玩家是狼人**，我的警下查杀。";
const invention =
  "第一天就出了死人，琳赛就这么走了。不过我很好奇，贝拉，你刚才提到“也”，说我们应该留意2号的反应……可2号已经出局了。";
test("15881e 和 5216b1 的两种口语报验进入索引，无人明跳时也能复核，不生成查验事实", () => {
  const g = day();
  const a = speak(g, "p3", red);
  const p = packet(g);
  assert.deepEqual(p.cognition?.reports, [
    { eventId: a, round: 1, playerId: "p3", targetId: "p1", claimed: "wolf" },
  ]);
  assert.deepEqual(p.goodRead?.unopposed, ["p1"]);
  assert.deepEqual(p.goodRead?.facts, []);
  assert.match(messages(p)[0].content, /首夜先查验再发言/);
  const h = day();
  speak(h, "p2", "3号是金水，报验。这票我先押4号。");
  const q = packet(h);
  assert.equal(q.cognition?.reports[0].claimed, "good");
  assert.deepEqual(q.goodRead?.provisionalGood.sort(), ["p2", "p3"]);
  assert.equal(detectAwareness(q, say("2号这查杀来得太顺手。")), "103");
  assert.equal(
    detectAwareness(q, say("2号这查杀来得太顺手。", "佯报：故意偷换结果施压")),
    undefined
  );
  assert.equal(detectAwareness(q, say("我不信2号的金水。")), undefined);
  assert.equal(
    detectAwareness(q, vote("2号跳预言家查杀来源不明", "p2")),
    "103"
  );
  for (const text of [
    "1号是狼。",
    "你说‘3号是金水，报验’。",
    "如果3号是金水，报验。",
    "4号跳预言家，首夜验了1号，查杀。",
    "首夜验了1号杰西，结果非常明确是狼人。",
    "听说首夜验了1号，查杀。",
    "我说3号是金水，报验？",
    "报验：7号是金水。",
  ])
    assert.deepEqual(spokenReports(text, p.roster), [], text);
});
test("fac2a5 首位不能引用未发言者，点名提问、引述、策略性诈话、警上历史和私聊边界", () => {
  const g = day();
  g.add("wolfDiscuss", "也要留意2号的反应", ["p1", "p2"], "p1");
  const p = packet(g, "p5");
  assert.deepEqual(p.speechIndex, []);
  assert.match(recordBrief(p), /还没有人公开说过话/);
  assert.equal(detectAwareness(p, say(invention)), "102");
  assert.equal(detectAwareness(p, say("贝拉刚才提到了2号。")), "102");
  assert.equal(detectAwareness(p, say("6号刚才说要观察2号。")), "102");
  assert.equal(
    detectAwareness(p, say("请大家回忆一下，昨天发言时，是不是有人提到过？")),
    "102"
  );
  assert.equal(
    detectAwareness(p, say(invention, "佯报：编一段话试探贝拉")),
    undefined
  );
  for (const line of [
    "贝拉，你怎么看2号？",
    "轮到6号时请说说看法。",
    "如果6号刚才说过这个，我会怀疑她。",
    "“6号刚才说过”是他编的。",
    "首日没有昨天的发言。",
  ])
    assert.equal(detectAwareness(p, say(line)), undefined, line);
  g.add("speech", "也得谨慎。", "public", "p6", { sheriff: true });
  assert.equal(packet(g).speechIndex?.[0].phase, "sheriff");
  assert.equal(
    detectAwareness(packet(g, "p5"), say("贝拉，你刚才提到“也”。")),
    undefined
  );
  assert.doesNotMatch(JSON.stringify(view(g.s)), /speechIndex|也要留意/);
});
test("只标记引语差异，保留本人概括，引用内容不拼入系统提示", () => {
  const g = day();
  const a = speak(g, "p1", "我想听2号怎么解释。");
  speak(g, "p2", "1号说「我想听2号怎么解释」，我来回答。");
  const b = speak(g, "p5", "1号说「强制所有人投我」，我有疑问。");
  const p = packet(g);
  assert.deepEqual(p.goodRead?.sourceChecks, [
    { kind: "quote", eventId: b, relatedId: a },
  ]);
  assert.match(messages(p)[0].content, /可能是概括/);
  assert.doesNotMatch(messages(p)[0].content, /强制所有人投我/);
  assert.equal(detectAwareness(p, say("1号说「强制所有人投我」。")), undefined);
});
test("报验后的发言机会按原始事件排序，缩窗后仍能核对，补充发言后可重新质疑", () => {
  const g = day();
  speak(g, "p1", "这个平安夜先不站队。");
  speak(g, "p3", red);
  const p = packet(g, "p4", "vote");
  const v = vote("1号被查杀后未自我辩护");
  assert.equal(detectAwareness(p, v), "02");
  assert.equal(
    detectAwareness(p, {
      ...v,
      strategySummary: "按报验投票",
      assessment: {
        intent: "独立判断",
        trusted: [],
        suspects: [
          { playerId: "p1", reason: "首发言后未补自我辩护，被查杀反应不足" },
        ],
      },
    }),
    "02"
  );
  for (const id of ["p1", "p3", "p2", null])
    assert.equal(
      detectAwareness(p, vote("1号没机会自辩，我保留判断", id)),
      undefined
    );
  for (const id of ["p2", "p5", "p6"])
    speak(g, id, "等听完大家意见。".repeat(52));
  const raw = packet(g, "p4", "vote");
  const shrunk = prepareContext(
    raw,
    16384,
    (x) => estimateTokens(messages(x)),
    8500
  );
  assert.equal(!!shrunk.context.blocked, false);
  assert.deepEqual(shrunk.packet.speechIndex, raw.speechIndex);
  assert.equal(detectAwareness(shrunk.packet, v), "02");
  g.s.stage = "tie";
  speak(g, "p1", "这轮我只谈别的事。");
  const after = packet(g, "p4", "vote");
  assert.equal(after.speechIndex?.at(-1)?.phase, "tie");
  assert.equal(detectAwareness(after, v), undefined);
});
test("票型区分承诺、私票、弃票和复投。故意歪曲仅限公开台词，不能污染私有判断", () => {
  const g = day();
  g.s.round = 2;
  speak(g, "p6", "我投5号。");
  g.add("sealedVote", "尚未揭票", ["p6"], "p6", { targetId: "p5" });
  g.add("sheriffVotes", "选警长", "public", undefined, { votes: { p6: "p5" } });
  g.add("votes", "未公开", "god", undefined, { votes: { p6: "p5" } });
  assert.deepEqual(ballots(packet(g, "p6")), []);
  g.add("votes", "揭票", "public", undefined, {
    votes: { p6: "p2", p4: "p5", p3: null },
    runoff: false,
  });
  g.s.round = 3;
  const p = packet(g, "p6");
  assert.match(recordBrief(p), /我→2、4→5、3→弃/);
  const lie = "4号，你问我的那一步我先接——昨天我单票冲5号，因为她没答复。";
  assert.equal(detectAwareness(p, say(lie)), "15");
  assert.equal(detectAwareness(p, say("昨天3号弃票了。")), undefined);
  assert.equal(detectAwareness(p, say("我昨天弃票了。")), "15");
  assert.equal(detectAwareness(p, say("我昨天投5号。")), "15");
  assert.equal(detectAwareness(p, say("昨天3号投了5号。")), "15");
  assert.equal(detectAwareness(p, say(lie, "佯报：混淆票型")), undefined);
  assert.equal(
    detectAwareness(p, {
      ...say(lie, "佯报：混淆票型"),
      assessment: { suspects: [], trusted: [], intent: "昨天我投了5号" },
    }),
    "15"
  );
  for (const line of [
    "昨天我投了2号。",
    "昨天4号投了5号。",
    "如果我昨天投5号，局面会不同。",
    "昨天我想投5号。",
    "他说，昨天我投了5号。",
  ])
    assert.equal(detectAwareness(p, say(line)), undefined, line);
  g.s.round = 2;
  g.s.stage = "tie";
  assert.equal(
    detectAwareness(packet(g, "p6"), say("今天我投5号。")),
    undefined
  );
  g.add("votes", "复投", "public", undefined, {
    votes: { p6: "p5" },
    runoff: true,
  });
  g.s.round = 3;
  g.s.stage = "day";
  const q = packet(g, "p6");
  assert.equal(detectAwareness(q, say("昨天我投了5号。")), undefined);
  assert.equal(detectAwareness(q, say("昨天我复投2号。")), "15");
  assert.equal(detectAwareness(q, say("昨天我首投2号。")), undefined);
});
test("女巫按结算前存活人数核对，首夜比较两种刀口，不替玩家用药", () => {
  const g = day();
  g.s.stage = "night";
  g.s.night.victim = "p3";
  const first = packet(g, "p6", "potion");
  assert.match(messages(first)[0].content, /不救则2狼3好.*自刀.*1狼4好/);
  const action: Action = {
    type: "potion",
    potion: "none",
    targetId: null,
    strategySummary: "解药已无，剩余2狼4好。毒错即直接败局，今夜留毒。",
  };
  g.s.players[0].alive = g.s.players[2].alive = false;
  g.s.round = 3;
  g.s.potions.antidote = false;
  const p = packet(g, "p6", "potion");
  assert.equal(detectAwareness(p, action), "97");
  assert.equal(
    detectAwareness(p, { ...action, strategySummary: "还剩两狼一神两民。" }),
    "97"
  );
  assert.equal(
    detectAwareness(first, { ...action, strategySummary: "现在1狼5好。" }),
    "97"
  );
  for (const summary of [
    "剩余1狼3好。",
    "假设今夜误毒，天亮后1狼1好。",
    "若刀死一名好人，剩余1狼2好。",
    "开局2狼4好。",
  ])
    assert.equal(
      detectAwareness(p, { ...action, strategySummary: summary }),
      undefined,
      summary
    );
  g.s.limits.winRule = "city";
  assert.equal(
    detectAwareness(packet(g, "p6", "potion"), {
      ...action,
      strategySummary: "现在2狼2好。",
    }),
    undefined
  );
});
test("独狼私聊可预演白天，不会向其他玩家索取回复，重试仅收敛表达", () => {
  const g = day();
  g.s.stage = "night";
  g.s.round = 3;
  g.s.players[0].alive = false;
  const p = packet(g, "p2", "wolfDiscuss");
  const chat = (text: string): Action => ({
    type: "wolfDiscuss",
    text,
    strategySummary: "拟定明天的方向",
  });
  assert.equal(
    detectAwareness(p, chat("6号，你第二遍发言直接把刀架我脖子上了。")),
    "104"
  );
  assert.equal(
    detectAwareness(p, chat("我打算明天问6号为什么跟票。")),
    undefined
  );
  assert.match(messages(p, "发言必须为 1—500 字").at(-1)!.content, /一两句/);
});
test("同一人核对后保留原票，历史回查只统计可核对的命中理由，不借用后来的发言", async () => {
  const s = new Session("model", undefined, async (p, _sig, correction) => {
    if (correction) assert.match(correction, /认知规范 02/);
    return {
      action: vote(correction ? "核对后仍信3号" : "1号被查杀后未自我辩护"),
      elapsedMs: 1,
    };
  });
  const g = day(s.game);
  speak(g, "p1", "先听大家说。");
  speak(g, "p3", red);
  g.s.tasks = [{ kind: "vote", playerId: "p4" }];
  await s.step();
  assert.equal(s.error, null);
  assert.equal(g.s.audits.length, 2);
  assert.equal(g.s.audits[1].response?.targetId, "p1");
  for (const r of g.s.players) r.agent!.modelId = "model" + r.id;
  g.s.audits.forEach((a) => (a.modelId = "modelp4"));
  g.finish("good");
  const review = () => rankBattles(battleSeats(g.s), "board")[0];
  assert.equal(review().reviewedHits, 1);
  assert.equal(review().flaggedHits, 0);
  g.s.audits[1].response = vote("1号被查杀后未自我辩护");
  assert.equal(review().flaggedHits, 1);
  assert.equal(review().hits, 1);
  assert.doesNotMatch(
    JSON.stringify(battleSeats(g.s)),
    /未自我辩护|speechIndex/
  );
});
