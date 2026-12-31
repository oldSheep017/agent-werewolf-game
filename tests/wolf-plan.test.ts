import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, view, type Kind } from "../server/engine";
import { actionContract, demoAction, messages } from "../server/provider";
import { Session } from "../server/session";
import type { WolfPlan } from "../server/wolf-plan";

function table(size: 6 | 9 | 12 = 6) {
  const g = new Game("demo", undefined, undefined, size);
  g.s.players.sort(
    (a, b) => Number(b.role === "wolf") - Number(a.role === "wolf")
  );
  g.s.players.forEach((p, i) => (p.id = "p" + (i + 1)));
  g.begin();
  return g;
}
const packet = (g: Game, id = "p1", kind: Kind = "wolfVote") =>
  g.packet({ playerId: id, kind });
const strategy = (g: Game, id = "p1", kind: Kind = "wolfVote") =>
  packet(g, id, kind).coordination?.council?.strategy;
function talk(g: Game, wolfPlan: WolfPlan) {
  g.apply({
    type: "wolfDiscuss",
    text: "我有个想法。",
    strategySummary: "讨论",
    wolfPlan,
  });
}

test("真实请求处理链将个人计划送到下一位同伴，私票、普通观众和好人保持隔离", async (t) => {
  const s = new Session("model", undefined, async (p) => ({
    elapsedMs: 1,
    action: {
      type: p.task.type,
      text: "我先潜伏。",
      strategySummary: "观察",
      wolfPlan: { duty: "hide", attack: "3号玩家" },
      assessment: { suspects: [], trusted: [], intent: "观察" },
    },
  }));
  t.after(() => s.close());
  await s.step();
  const g = s.game;
  assert.ok("wolfPlan" in actionContract(g.packet()).properties);
  await s.step();
  const next = g.packet();
  assert.equal(next.coordination?.council?.proposals[0].attack, "p3");
  assert.equal(
    next.coordination?.council?.strategy?.attack?.status,
    "proposal"
  );
  assert.match(JSON.stringify(view(g.s, true).events), /wolfPlan/);
  assert.doesNotMatch(JSON.stringify(view(g.s, false)), /wolfPlan|我先潜伏/);
  const good = g.s.players.find((x) => x.role === "seer")!;
  assert.doesNotMatch(
    JSON.stringify(messages(packet(g, good.id, "speak"))),
    /wolfPlan|我先潜伏|council/
  );
  await s.step();
  assert.equal(
    g.packet().coordination?.council?.strategy?.attack?.status,
    "unanimous"
  );
  g.apply({ type: "wolfVote", targetId: "p4", strategySummary: "另有想法" });
  assert.equal(
    g.packet().memory.some((e) => e.type === "wolfVote"),
    false
  );
  assert.equal(
    g.packet().coordination?.council?.strategy?.attack?.options[0].target,
    "p3"
  );
});

test("三狼分歧、过半与全员表态分开，不靠最后一票定刀", () => {
  const g = table(9);
  talk(g, { duty: "lead", attack: "p7", push: "p5" });
  talk(g, { duty: "support", attack: "p6", push: "p5" });
  assert.equal(strategy(g)?.attack?.status, "split");
  assert.match(messages(g.packet())[0].content, /刀口有分歧/);
  talk(g, { duty: "hide", attack: "p6" });
  assert.equal(strategy(g)?.attack?.status, "majority");
  assert.deepEqual(strategy(g)?.volunteers, ["p1"]);
  assert.equal(demoAction(g.packet()).targetId, "p6");
  g.s.stage = "day";
  assert.equal(strategy(g, "p2", "speak")?.duty, "support");
  assert.equal(demoAction(packet(g, "p2", "vote")).targetId, "p5");
  g.s.players[4].alive = false;
  assert.equal(strategy(g, "p2", "vote")?.push?.status, "open");
  g.s.players[0].alive = false;
  assert.deepEqual(strategy(g, "p2", "vote")?.volunteers, []);
  assert.match(messages(packet(g, "p2", "speak"))[0].content, /主跳者已出局/);
  assert.equal(strategy(g, "p2", "vote")?.duty, "support");
  g.s.round++;
  assert.equal(
    packet(g, "p2", "wolfDiscuss").coordination?.council?.proposals.length,
    0
  );
});

test("两名外部玩家施压后切换止损，改票撤销压力，胜线优先且重投只考虑合法目标", () => {
  const g = table();
  talk(g, { duty: "lead", push: "p4" });
  talk(g, { duty: "distance", push: "p4" });
  g.s.stage = "day";
  const say = (id: string, text: string) => g.add("speech", text, "public", id);
  say("p3", "我投1号。");
  say("p3", "我投1号。");
  say("p2", "我投1号。");
  assert.equal(strategy(g, "p1", "vote")?.mode, "build");
  say("p5", "我投1号。");
  assert.equal(strategy(g, "p1", "vote")?.mode, "salvage");
  say("p5", "我投6号。");
  assert.equal(strategy(g, "p1", "vote")?.mode, "build");
  g.s.players[3].alive = false;
  assert.equal(strategy(g, "p1", "vote")?.mode, "finish");
  assert.equal(demoAction(packet(g, "p1", "vote")).targetId, "p6");
  g.s.stage = "tie";
  g.s.candidates = ["p2", "p3"];
  const pk = g.packet({ kind: "vote", playerId: "p1", runoff: true });
  assert.deepEqual(pk.coordination?.council?.strategy?.targets, []);
  assert.notEqual(demoAction(pk).targetId, "p6");
});

test("公开报验可以改变刀口，隐藏角色置换不改变方案，公开发言不能携带计划", () => {
  const g = table();
  g.s.stage = "day";
  g.add("speech", "我是预言家。我昨晚验了2号是狼。", "public", "p5");
  g.s.stage = "night";
  g.s.round++;
  talk(g, { duty: "hide", attack: "p6" });
  const before = strategy(g, "p2", "wolfDiscuss");
  assert.equal(before?.risks?.find((r) => r.target === "p5")?.accuses, true);
  const action = demoAction(g.packet());
  assert.equal(action.wolfPlan?.attack, "p5");
  assert.match(action.text!, /不同意/);
  const [a, b] = [g.s.players[2], g.s.players[4]];
  [a.role, b.role] = [b.role, a.role];
  assert.deepEqual(strategy(g, "p2", "wolfDiscuss"), before);
  assert.throws(
    () =>
      g.validate(
        { ...action, type: "speak" },
        { kind: "speak", playerId: "p2" }
      ),
    /wolfPlan/
  );
  assert.throws(() => talk(g, { duty: "hide", push: "p2" }), /wolfPlan/);
  assert.throws(() => talk(g, { duty: "hide", attack: "p12" }), /wolfPlan/);
});

test("白狼王局两两分票和重复主跳都保留，恢复存档后建议一致", () => {
  const g = new Game("demo", undefined, undefined, 12, "wolfKing");
  g.begin();
  const king = g.s.players.find((p) => p.role === "wolfKing")!.id;
  const pool = g.s.players.filter(
    (p) => p.role !== "wolf" && p.role !== "wolfKing"
  );
  for (let i = 0; i < 4; i++)
    talk(g, { duty: i < 2 ? "lead" : "hide", attack: pool[i % 2].id });
  const plan = strategy(g, king);
  assert.equal(plan?.attack?.status, "split");
  assert.equal(plan?.conflict, true);
  assert.match(messages(packet(g, king))[0].content, /多人主跳/);
  const restored = new Game();
  restored.s = JSON.parse(JSON.stringify(g.s));
  assert.deepEqual(strategy(restored, king), plan);
  assert.doesNotMatch(JSON.stringify(view(restored.s)), /wolfPlan|volunteers/);
});
