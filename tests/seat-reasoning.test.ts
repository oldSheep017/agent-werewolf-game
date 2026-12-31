import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Game,
  view,
  type Role,
  type Action,
  type Kind,
} from "../server/engine";
import { Session } from "../server/session";
import { detectAwareness } from "../server/awareness";
import { seatBrief } from "../server/seat-reasoning";
import { prepareContext, estimateTokens } from "../server/context-window";
import { messages } from "../server/provider";

function setup(g = new Game()) {
  const roles: Role[] = [
    "villager",
    "seer",
    "witch",
    "wolf",
    "wolf",
    "villager",
  ];
  const names = ["肖恩", "琳赛", "乔伊", "杰西", "苏珊", "贝拉"];
  g.s.players.forEach((r, i) => {
    r.role = roles[i];
    r.name = names[i];
  });
  g.s.round = 1;
  g.s.stage = "day";
  g.s.tasks = [
    { kind: "speak", playerId: "p2" },
    { kind: "speak", playerId: "p3" },
  ];
  return g;
}
const packet = (g: Game, playerId: string, kind: Kind = "speak") =>
  g.packet({ playerId, kind });
const say = (text: string, strategySummary = "观察"): Action => ({
  type: "speak",
  text,
  strategySummary,
});
const vote = (
  strategySummary: string,
  targetId: string | null = "p2"
): Action => ({ type: "vote", targetId, strategySummary });
const discuss = (text: string): Action => ({
  type: "wolfDiscuss",
  text,
  strategySummary: "夜间计划",
});

test("狼队私有事实与公开伪装分离，允许倒钩、诬陷、保好人及弃票", () => {
  const g = setup();
  const w = packet(g, "p5", "vote");
  assert.match(seatBrief(w), /存活同伴4号/);
  assert.doesNotMatch(seatBrief(packet(g, "p1", "vote")), /同伴4号|私有狼队/);
  for (const text of [
    "同伴3号处于险境，票2号",
    "真预2号查杀同伴3号",
    "3号是我的狼队友",
  ]) {
    assert.equal(detectAwareness(w, vote(text)), "100", text);
  }
  for (const a of [
    vote("同伴4号暴露，倒钩保我", "p4"),
    vote("保3号做身份"),
    vote("让人以为3号是我的队友", null),
    vote("3号不是我的狼队友"),
    vote("3号和我同票，考虑暂时结盟"),
  ]) {
    assert.equal(detectAwareness(w, a), undefined, a.strategySummary);
    g.validate(a, { kind: "vote", playerId: "p5" });
  }
  assert.equal(
    detectAwareness(w, {
      ...vote("倒钩"),
      assessment: {
        trusted: [],
        suspects: [{ playerId: "p2", reason: "2号正在攻击我的队友3号" }],
        intent: "压2号",
      },
    }),
    "100"
  );
  assert.equal(
    detectAwareness(
      packet(g, "p5"),
      say("我认女巫，首夜救了3号。", "佯报：掩护队友4号")
    ),
    undefined
  );
  assert.equal(
    detectAwareness(
      packet(g, "p5"),
      say("我是预言家，我验了4号查杀。", "主动倒钩同伴4号")
    ),
    undefined
  );
  assert.equal(
    detectAwareness({ ...w, teammates: undefined }, vote("队友3号")),
    undefined
  );
});
test("狼聊核对座号与队友生死，独狼可回忆计划，不等死人接话", () => {
  const g = setup();
  const p = packet(g, "p5", "wolfDiscuss");
  const name = p.roster[5].name;
  assert.equal(
    detectAwareness(p, discuss("别让5号" + name + "太安静。")),
    "96"
  );
  assert.equal(
    detectAwareness(p, discuss("别让6号" + name + "太安静。")),
    undefined
  );
  assert.equal(detectAwareness(p, discuss("你觉得这口刀稳吗？")), undefined);
  g.s.players[3].alive = false;
  const solo = packet(g, "p5", "wolfDiscuss");
  assert.match(seatBrief(solo), /已离场同伴4号/);
  assert.equal(
    detectAwareness(solo, discuss("只剩我一个。你觉得这口刀稳吗？")),
    "41"
  );
  assert.equal(
    detectAwareness(
      solo,
      discuss("想起4号生前说的“你觉得这口刀稳吗？”我决定换刀。")
    ),
    undefined
  );
  assert.equal(
    detectAwareness(solo, discuss("队友4号的遗言还可以用来误导别人。")),
    undefined
  );
});
test("多人狼队可以和在场同伴商量，也可以回顾死者的意见", () => {
  const g = new Game("demo", undefined, undefined, 9);
  const [me, dead, alive] = g.s.players.filter((p) => p.role === "wolf");
  dead.alive = false;
  const p = packet(g, me.id, "wolfDiscuss");
  const ask = (id: string) => discuss(id.slice(1) + "号，你觉得这口刀稳吗？");
  assert.equal(detectAwareness(p, ask(dead.id)), "41");
  assert.equal(detectAwareness(p, ask(alive.id)), undefined);
  assert.equal(
    detectAwareness(
      p,
      discuss(dead.id.slice(1) + "号昨天说过，你觉得这个计划还能用吗？")
    ),
    undefined
  );
});
test("自救和认女巫只作为公开声明，不能靠不报验给女巫定罪", () => {
  const g = setup();
  assert.equal(
    detectAwareness(
      packet(g, "p2"),
      say("3号，你马上给我报昨晚验的谁是狼人还是好人！")
    ),
    "40"
  );
  g.add("speech", "我认女巫。", "public", "p4");
  g.add("speech", "我首夜确实用了解药自救，现在毒药还在。", "public", "p3");
  g.add("speech", "我是预言家，昨晚我验了6号好人。", "public", "p2");
  const p = packet(g, "p6", "vote");
  assert.match(seatBrief(p), /4号女巫、3号女巫/);
  assert.equal(p.goodRead?.facts.length, 0);
  for (const why of [
    "3号自称身份却不报验",
    "3号自称女巫但发言回避，且2号预言家点名3号报验却未报，投3号",
    "3号末位藏验无新信息",
  ]) {
    assert.equal(detectAwareness(p, vote(why, "p3")), "40", why);
  }
  for (const why of [
    "我认为3号女巫身份是假，投她",
    "两人都跳女巫，3号的用药说法更可疑",
    "3号是女巫，不用报验",
    "2号不报验让我起疑",
    "3号自称女巫，2号预言家却不报验，我怀疑2号",
    "3号认女巫，2号没报验让我起疑",
    "3号女巫没报验",
  ]) {
    assert.equal(detectAwareness(p, vote(why, "p3")), undefined, why);
  }
  const before = seatBrief(p);
  g.s.players[3].role = "witch";
  g.s.players[2].role = "wolf";
  assert.equal(seatBrief(packet(g, "p6", "vote")), before);
  assert.equal(
    detectAwareness(packet(g, "p6"), say("2号，你昨晚验了谁？")),
    undefined
  );
  assert.equal(
    detectAwareness(packet(g, "p6"), say("如果3号是预言家，请报验。")),
    undefined
  );
  for (const text of ["女巫必须验人。", "女巫不报验就是狼。", "女巫请报验。"])
    assert.equal(detectAwareness(packet(g, "p6"), say(text)), "40", text);
  for (const text of [
    "谁规定女巫要报验？",
    "女巫不报验很正常。",
    "只有预言家能验人，别让女巫报验。",
    "3号，你为什么让女巫报验？",
    "我不会因为3号没报验就怀疑她。",
  ])
    assert.equal(detectAwareness(packet(g, "p6"), say(text)), undefined, text);
  assert.equal(detectAwareness(packet(g, "p6"), say("佯报：我跳女巫。")), "98");
  assert.equal(
    detectAwareness(
      packet(g, "p6"),
      say("女巫请报验。", "佯报：故意诱导对方露馅")
    ),
    undefined
  );
  assert.equal(
    detectAwareness(packet(g, "p6"), say("“女巫必须验人”是错的。")),
    undefined
  );
});
test("跨轮核对离席日、末置位和真实板型，不拦复述、否认及未来计划", () => {
  const g = setup();
  g.s.round = 2;
  g.add("exile", "杰西被放逐", "public", undefined, { exiled: "p4" });
  g.s.players[3].alive = false;
  g.s.round = 3;
  const p = packet(g, "p3");
  assert.match(seatBrief(p), /4号第2轮/);
  for (const [text, rule] of [
    ["4号死了两天了。", "15"],
    ["狼王自刀配合你验好人。", "31"],
    ["现在轮到我末置位，我会重点听2号对查验的回应。", "07"],
    ["我倾向于先听其他人的发言，再决定谁更可疑。", "07"],
    ["等大家说完再做决定。", "07"],
  ])
    assert.equal(detectAwareness(p, say(text)), rule, text);
  for (const text of [
    "4号死了一天了。",
    "本局没有狼王自爆。",
    "狼王自爆在本局不合法。",
    "4号说过“我会重点听3号的回应”。",
    "明天再听2号的解释。",
    "我不等大家说完，先给我的判断。",
  ])
    assert.equal(detectAwareness(p, say(text)), undefined, text);
  assert.equal(
    detectAwareness(packet(g, "p2"), say("我会重点听3号对查验的回应。")),
    undefined
  );
});
test("平安夜按板型推理，女巫的用药目标只进入本人提示，保留虚报和自刀骗药", () => {
  for (const [size, board] of [
    [6, "standard"],
    [9, "standard"],
    [12, "standard"],
    [12, "wolfKing"],
  ] as const) {
    const g = new Game("demo", undefined, undefined, size, board);
    g.s.round = 1;
    g.s.stage = "day";
    const witch = g.s.players.find((p) => p.role === "witch")!.id;
    const other = g.s.players.find((p) => p.role === "villager")!.id;
    g.add("potion", "解药", [witch], witch, {
      potion: "antidote",
      targetId: other,
    });
    g.add("dawn", "平安夜", "public", undefined, { dead: [] });
    const p = packet(g, other);
    assert.match(seatBrief(packet(g, witch)), /你救过/);
    assert.doesNotMatch(seatBrief(p), /你救过/);
    assert.equal(seatBrief(p).includes("必有解药生效"), board !== "wolfKing");
    assert.equal(
      detectAwareness(p, say("平安夜，要么女巫救了，要么狼人自刀。")),
      board === "wolfKing" ? undefined : "23"
    );
    assert.equal(detectAwareness(p, say("可能狼人自刀骗药。")), undefined);
    assert.equal(
      detectAwareness(p, say("我是女巫，昨晚没用药。", "佯报：诈身份引刀")),
      undefined
    );
    assert.equal(
      detectAwareness(p, say("狼王自爆可以带人。")),
      board === "wolfKing" ? undefined : "31"
    );
  }
});
test("无查杀时分开记录同一目标的质疑来源、回应机会、已揭票和本人事实", () => {
  const g = setup();
  g.add("speech", "4号，你为什么催大家亮身份？", "public", "p5");
  g.add("speech", "我怀疑4号。", "public", "p5");
  g.add("wolfDiscuss", "我怀疑4号。", ["p4", "p5"], "p4");
  g.add("speech", "如果我投4号，你们会信吗？", "public", "p3");
  assert.equal(packet(g, "p1").goodRead?.pressure, undefined);
  g.add(
    "speech",
    "4号，你验了2号。可你为什么急着催大家亮身份？",
    "public",
    "p6"
  );
  const p = packet(g, "p1", "vote");
  const group = p.goodRead!.pressure![0];
  assert.equal(group.target, "p4");
  assert.deepEqual(
    group.sources.map((s) => s.from),
    ["p5", "p6"]
  );
  assert.equal(group.reply, undefined);
  assert.deepEqual(p.goodRead?.facts, []);
  assert.deepEqual(p.goodRead?.cases, []);
  assert.match(seatBrief(p), /受益者和反证/);
  assert.match(seatBrief(p), /新增依据/);
  g.add("speech", "我没催大家，只是在问线索。", "public", "p4");
  assert.equal(
    packet(g, "p1").goodRead!.pressure![0].reply,
    g.s.events.at(-1)!.id
  );
  assert.equal(packet(g, "p5").goodRead, undefined);
  g.add(
    "speech",
    "我是预言家。3号乔伊，昨晚我查验过，狼人。".replace(
      "乔伊",
      p.roster[2].name
    ),
    "public",
    "p2"
  );
  const changed = packet(g, "p1", "vote");
  assert.doesNotMatch(seatBrief(changed), /受益者和反证/);
  assert.match(seatBrief(changed), /悍跳带票/);
  assert.match(seatBrief(changed), /新增依据/);
  assert.deepEqual(changed.goodRead?.facts, []);
  assert.equal(changed.cognition?.reports.at(-1)?.targetId, "p3");
  const reduced = prepareContext(
    changed,
    16384,
    (x) => estimateTokens(messages(x)),
    15000
  );
  assert.deepEqual(
    reduced.packet.goodRead?.pressure,
    changed.goodRead?.pressure
  );
  assert.doesNotMatch(
    JSON.stringify(view(g.s)),
    /pressure|同伴名单|privateFact/
  );
});
test("队友错认触发模型行动的有限纠错，仍采纳主动倒钩，不公开纠错内容", async () => {
  let count = 0;
  const session = new Session(
    "model",
    undefined,
    async (p, _signal, correction) => {
      count++;
      if (count === 2) assert.match(correction!, /100/);
      return {
        action: say(
          "我怀疑4号，今天出4号。",
          count === 1 ? "同伴3号有危险" : "倒钩同伴4号"
        ),
        elapsedMs: 1,
      };
    }
  );
  const g = setup(session.game);
  g.s.tasks = [{ kind: "speak", playerId: "p5" }];
  await session.step();
  assert.equal(session.error, null);
  assert.equal(count, 2);
  assert.equal(g.s.audits[0].awareness, "100");
  assert.equal(g.s.audits[1].response?.strategySummary, "倒钩同伴4号");
  assert.equal(g.s.events.filter((e) => e.type === "speech").length, 1);
  assert.doesNotMatch(JSON.stringify(view(g.s)), /同伴3号|倒钩同伴|teammates/);
});
