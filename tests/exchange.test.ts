import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../server/engine";
import { demoAction, messages } from "../server/provider";
import { dialogueBrief } from "../server/character-engine/dialogue";
import { exchangeBrief } from "../server/character-engine/exchange";
import { initialSoul, soulReference } from "../server/souls";
import { prepareContext, estimateTokens } from "../server/context-window";

function game() {
  const g = new Game();
  g.s.stage = "day";
  g.s.round = 1;
  g.s.players[2].role = "villager";
  g.s.tasks = [
    { kind: "speak", playerId: "p3" },
    { kind: "speak", playerId: "p5" },
  ];
  return g;
}
function say(g: Game, who: string, text: string) {
  g.add("speech", text, "public", who);
  return g.s.events.at(-1)!.id;
}

test("同一票口十二种回击，角色换座或改名不串口吻", () => {
  const g = game();
  say(g, "p1", "我投3号。");
  const p = g.packet();
  assert.equal(p.exchange?.move, "pledge");
  assert.equal(p.exchange?.heated, true);
  const lines = new Set<string>(),
    briefs = new Set<string>();
  for (let i = 1; i <= 12; i++) {
    const persona = soulReference("p" + i, initialSoul("p" + i));
    const packet = { ...p, player: { ...p.player, ...persona, name: "匿名" } };
    const a = demoAction(packet);
    g.validate(a);
    assert.match(a.text!, /1号玩家/);
    lines.add(a.text!);
    briefs.add(dialogueBrief(packet));
    assert.equal(
      demoAction({ ...packet, player: { ...packet.player, id: "p4" } }).text,
      a.text
    );
  }
  assert.equal(lines.size, 12);
  assert.equal(briefs.size, 12);
});

test("锁定对自己的公开指控，排除转述、假设、重复姓名和私人信息", () => {
  const g = game();
  const me = g.s.players[2].name;
  g.add("speech", "我投3号。", ["p3"], "p5");
  g.add("wolfDiscuss", "我怀疑3号。", ["p3"], "p2");
  say(g, "p4", "他说：“我投3号。”如果3号是狼，你会改票吗？3号说我改票了。");
  assert.equal(g.packet().exchange, undefined);
  const id = say(g, "p1", `**@${me}**，你凭什么突然改票？私密测试甲乙丙`);
  say(g, "p5", "4号，你怎么想？");
  const p = g.packet();
  assert.equal(p.exchange?.eventId, id);
  assert.equal(p.exchange?.move, "challenge");
  assert.doesNotMatch(messages(p)[0].content, /私密测试甲乙丙/);
  assert.match(dialogueBrief(p), /当面对质/);
  g.s.players[3].name = me;
  assert.equal(g.packet().exchange, undefined);
});

test("普通提问不当指控，公开改票能承认，没揭的票不进入接话", () => {
  const g = game();
  say(g, "p3", "我投2号。");
  g.add("sealedVote", "未揭", ["p3"], "p3", { targetId: "p6" });
  say(g, "p5", "3号，你猜谁最可能改票？");
  assert.equal(g.packet().exchange?.move, "question");
  assert.doesNotMatch(demoAction(g.packet()).text!, /我改票了/);
  g.add("votes", "已揭", "public", undefined, { votes: { p3: "p4" } });
  g.s.round++;
  say(g, "p1", "3号，你为什么改票？");
  const a = demoAction(g.packet());
  assert.match(a.text!, /我改票了.*4号玩家/);
  assert.doesNotMatch(a.text!, /6号玩家/);
});

test("跨轮核实回复与揭票。不能把没有发言机会的人说成回避", () => {
  const g = game();
  const ask = say(g, "p3", "1号，你投谁？");
  g.s.round++;
  assert.equal(g.packet().exchange, undefined);
  const answered = say(g, "p1", "我投4号。");
  assert.deepEqual(g.packet().exchange, {
    kind: "follow",
    round: 1,
    eventId: ask,
    relatedId: answered,
    from: "p3",
    to: "p1",
    move: "question",
    heated: false,
  });
  assert.match(exchangeBrief(g.packet()), /不把没轮到发言当回避/);
  g.add("votes", "揭票", "public", undefined, { votes: { p1: "p4" } });
  assert.match(demoAction(g.packet()).text!, /揭票也确实投了/);
  say(g, "p3", "这条我收回。");
  assert.equal(g.packet().exchange, undefined);
});

test("被反驳后记住上一句，压缩时保留双方来源，跨两轮、出局或非发言任务停止交锋", () => {
  const g = game();
  const first = say(g, "p3", "我怀疑1号。");
  const second = say(g, "p1", "3号，你凭什么怀疑我？");
  const p = g.packet();
  assert.equal(p.exchange?.relatedId, first);
  assert.equal(p.exchange?.heated, true);
  assert.match(dialogueBrief(p), /已交过锋/);
  const compact = prepareContext(
    p,
    16384,
    (x) => estimateTokens(messages(x)),
    16000
  );
  assert.ok(
    [first, second].every((id) =>
      compact.packet.memory.some((e) => e.id === id)
    )
  );
  assert.match(exchangeBrief({ ...p, memory: p.memory.slice(-1) }), /原话不全/);
  for (const kind of ["vote", "lastWords", "wolfDiscuss"] as const)
    assert.equal(g.packet({ playerId: "p3", kind }).exchange, undefined);
  g.s.players[0].alive = false;
  assert.equal(g.packet().exchange, undefined);
  g.s.players[0].alive = true;
  g.s.round = 3;
  assert.equal(g.packet().exchange, undefined);
});

test("仅同一发言段承接第三方冲突，警上不串白天，私有身份本身不构成对跳", () => {
  const g = game();
  g.add("speech", "我怀疑2号。", "public", "p1", { sheriff: true });
  assert.equal(g.packet().exchange, undefined);
  say(g, "p4", "我怀疑5号。");
  assert.equal(g.packet().exchange?.kind, "witness");
  say(g, "p3", "我是预言家。");
  say(g, "p2", "我才是预言家。");
  assert.equal(g.packet().exchange?.move, "counterclaim");
  g.s.players[2].role = "wolf";
  assert.equal(g.packet().exchange?.move, "counterclaim");
});

test("十二人被报查杀时各自回应，遮住名字仍保留不同的反驳", () => {
  const g = game();
  say(g, "p4", "我是预言家。我验了3号是狼人。");
  const p = g.packet();
  assert.equal(p.exchange?.move, "check");
  const replies = new Set<string>();
  for (let i = 1; i <= 12; i++) {
    const player = {
      ...p.player,
      ...soulReference("p" + i, initialSoul("p" + i)),
    };
    const action = demoAction({ ...p, player });
    g.validate(action);
    assert.match(action.text!, /^4号玩家/);
    replies.add(
      action
        .text!.split(/[！？。]/u)
        .filter(Boolean)
        .at(-1)!
    );
  }
  assert.equal(replies.size, 12);
});

test("自定义人物指令只作为数据，不套用原版角色的回击", () => {
  const g = game();
  say(g, "p1", "我投3号。");
  g.s.players[2].soul = "自定义人格样例甲乙丙";
  const p = g.packet();
  assert.match(dialogueBrief(p), /按本人设定/);
  assert.doesNotMatch(messages(p)[0].content, /自定义人格样例甲乙丙/);
  assert.match(messages(p)[1].content, /自定义人格样例甲乙丙/);
});
