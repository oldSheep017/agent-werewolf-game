import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Game,
  view,
  type Action,
  type Role,
  type Task,
} from "../server/engine";
const fixed: Role[] = ["wolf", "wolf", "seer", "witch", "villager", "villager"];
function game() {
  const g = new Game();
  g.s.players.forEach((p, i) => (p.role = fixed[i]));
  return g;
}
function act(
  g: Game,
  targetId: string | null = null,
  extra: Partial<Action> = {},
) {
  const t = g.task()!;
  const a: Action = {
    type: t.kind,
    strategySummary: "测试行动",
    ...(t.kind === "speak" || t.kind === "wolfDiscuss"
      ? { text: "这是公开讨论内容" }
      : t.kind === "potion"
        ? { potion: "none", targetId: null }
        : { targetId }),
    ...extra,
  };
  g.apply(a);
}
function night(g: Game, victim = "p5", potion: Partial<Action> = {}) {
  g.begin();
  while (g.task()) {
    const t = g.task()!;
    act(
      g,
      t.kind === "wolfVote" ? victim : t.kind === "inspect" ? "p1" : null,
      t.kind === "potion" ? potion : {},
    );
  }
}
function day(g: Game) {
  g.s.round = 1;
  g.s.stage = "day";
  g.s.tasks = g.s.players.map((p) => ({ kind: "speak", playerId: p.id }));
  while (g.task()) act(g);
  g.settle();
}
function vote(g: Game, choices: (string | null)[]) {
  let i = 0;
  while (g.task()) act(g, choices[i++] ?? null);
  g.settle();
}

test("random allocation always contains exactly 2 wolves, 1 seer, 1 witch, 2 villagers", () => {
  const patterns = new Set();
  for (let i = 0; i < 50; i++) {
    const g = new Game();
    assert.deepEqual(g.s.players.map((p) => p.role).sort(), [...fixed].sort());
    patterns.add(g.s.players.map((p) => p.role).join());
  }
  assert.ok(patterns.size > 1);
});
test("each packet contains only own secrets; wolves know teammate, roster contains no identities", () => {
  const g = game();
  g.begin();
  g.add("secret", "seer-only-sentinel", ["p3"], "p3");
  g.add("secret", "witch-only-sentinel", ["p4"], "p4");
  g.add("secret", "omniscient-sentinel", "god");
  for (const player of g.s.players) {
    const task: Task = { kind: "speak", playerId: player.id };
    const p = g.packet(task),
      str = JSON.stringify(p);
    assert.equal(p.player.role, player.role);
    assert.ok(p.roster.every((r) => !("role" in r)));
    assert.ok(!str.includes("omniscient-sentinel"));
    assert.equal(str.includes("seer-only-sentinel"), player.id === "p3");
    assert.equal(str.includes("witch-only-sentinel"), player.id === "p4");
    assert.equal(!!p.teammates, player.role === "wolf");
  }
});
test("god view has no effect on actual player packet; ordinary night view hides active role", () => {
  const g = game();
  g.begin();
  const before = JSON.stringify(g.packet());
  const god = view(g.s, true);
  assert.ok(god.privateState);
  assert.equal(view(g.s).activeId, null);
  assert.equal(view(g.s).taskKind, null);
  assert.ok(view(g.s).players.every((p) => !p.role));
  assert.equal(JSON.stringify(g.packet()), before);
});
test("wolf disagreement resolves by a recorded rule among proposed targets", () => {
  const g = game();
  g.begin();
  act(g);
  act(g);
  act(g, "p5");
  act(g, "p6");
  assert.ok(["p5", "p6"].includes(g.s.night.victim!));
  const e = g.s.events.at(-1)!;
  assert.equal(e.type, "wolfChoice");
  assert.ok(e.text.includes("程序等概率抽取"));
});
test("attacked seer still completes inspection; death is only applied at resolution", () => {
  const g = game();
  g.begin();
  act(g);
  act(g);
  act(g, "p3");
  act(g, "p3");
  assert.equal(g.task()?.kind, "inspect");
  assert.equal(g.packet().player.id, "p3");
  act(g, "p1");
  assert.ok(g.s.events.some((e) => e.type === "inspect"));
  act(g);
  assert.equal(g.s.players[2].alive, true);
  g.settle();
  assert.equal(g.s.players[2].alive, false);
  assert.equal(g.s.stage, "day");
  assert.throws(() => g.packet({ kind: "speak", playerId: "p3" }), /死亡/);
});
test("witch first-night self-save is legal; later self-save is rejected", () => {
  const g = game();
  g.begin();
  while (g.task()?.kind !== "potion")
    act(
      g,
      g.task()?.kind === "wolfVote"
        ? "p4"
        : g.task()?.kind === "inspect"
          ? "p1"
          : null,
    );
  assert.equal(g.packet().task.potions?.victim, "p4");
  g.validate({
    type: "potion",
    potion: "antidote",
    targetId: "p4",
    strategySummary: "",
  });
  g.s.round = 2;
  assert.throws(
    () =>
      g.validate({
        type: "potion",
        potion: "antidote",
        targetId: "p4",
        strategySummary: "",
      }),
    /解药/,
  );
});
test("antidote use is consumed and cannot be used twice; victim hidden when antidote is spent", () => {
  const g = game();
  night(g, "p5", { potion: "antidote", targetId: "p5" });
  g.settle();
  assert.ok(g.s.players.every((p) => p.alive));
  assert.equal(g.s.potions.antidote, false);
  g.s.stage = "night";
  g.s.tasks = [{ kind: "potion", playerId: "p4" }];
  assert.equal(g.packet().task.potions?.victim, null);
  assert.throws(() =>
    g.validate({
      type: "potion",
      potion: "antidote",
      targetId: "p5",
      strategySummary: "",
    }),
  );
});
test("one potion per night and legal targets enforced; antidote cannot clear poison", () => {
  const g = game();
  night(g, "p5", { potion: "poison", targetId: "p6" });
  assert.equal(g.s.potions.poison, false);
  g.settle();
  assert.equal(g.s.players[4].alive, false);
  assert.equal(g.s.players[5].alive, false);
  const h = game();
  night(h, "p5", { potion: "antidote", targetId: "p5" });
  h.s.night.poison = "p5";
  h.settle();
  assert.equal(h.s.players[4].alive, false);
});
test("night public announcement does not expose identities or causes", () => {
  const g = game();
  night(g);
  g.settle();
  const pub = view(g.s);
  const dawn = pub.events.find((e) => e.type === "dawn")!;
  assert.ok(!JSON.stringify(dawn).includes("villager"));
  assert.ok(!dawn.text.includes("毒"));
  assert.ok(!pub.players[4].role);
});
test("votes stay sealed until all submitted; abstention allowed and self-vote rejected", () => {
  const g = game();
  day(g);
  const id = g.task()!.playerId;
  assert.throws(
    () => g.validate({ type: "vote", targetId: id, strategySummary: "" }),
    /目标非法/,
  );
  act(g, null);
  assert.ok(
    !view(g.s).events.some(
      (e) => e.type === "sealedVote" || e.type === "votes",
    ),
  );
  while (g.task()) act(g, null);
  assert.ok(!view(g.s).events.some((e) => e.type === "votes"));
  g.settle();
  assert.ok(view(g.s).events.some((e) => e.type === "votes"));
  assert.ok(g.s.players.every((p) => p.alive));
});
test("tie: only candidates speak, only others vote, repeated tie means no exile", () => {
  const g = game();
  day(g);
  vote(g, ["p2", "p1", "p1", "p2", null, null]);
  assert.equal(g.s.stage, "tie");
  assert.deepEqual(g.s.candidates.sort(), ["p1", "p2"]);
  assert.deepEqual(g.s.tasks.map((t) => t.playerId).sort(), ["p1", "p2"]);
  while (g.task()) act(g);
  g.settle();
  assert.deepEqual(
    g.s.tasks.map((t) => t.playerId),
    ["p3", "p4", "p5", "p6"],
  );
  assert.throws(() =>
    g.validate({ type: "vote", targetId: "p5", strategySummary: "" }),
  );
  vote(g, ["p1", "p2", "p1", "p2"]);
  assert.equal(g.s.stage, "night");
  assert.equal(g.s.round, 2);
  assert.ok(g.s.players.every((p) => p.alive));
});
test("all-player tie has no eligible runoff voters and safely advances", () => {
  const g = game();
  day(g);
  vote(g, ["p2", "p3", "p4", "p5", "p6", "p1"]);
  assert.equal(g.s.candidates.length, 6);
  while (g.task()) act(g);
  g.settle();
  assert.equal(g.s.stage, "night");
  assert.equal(g.s.round, 2);
});
test("unique highest vote exiles exactly one player without revealing role", () => {
  const g = game();
  day(g);
  vote(g, ["p5", "p5", "p5", "p5", null, "p5"]);
  assert.equal(g.s.players[4].alive, false);
  assert.equal(g.s.players.filter((p) => !p.alive).length, 1);
  assert.equal(view(g.s).players[4].role, undefined);
});
test("win / draw rules; victory takes priority over round limit", () => {
  for (const [aliveIds, result] of [
    [[], "draw"],
    [["p3", "p4"], "good"],
    [["p1", "p3"], "wolves"],
  ] as const) {
    const g = game();
    g.s.players.forEach(
      (p) => (p.alive = (aliveIds as readonly string[]).includes(p.id)),
    );
    assert.ok(g.checkWin());
    assert.equal(g.s.result, result);
    assert.ok(view(g.s).players.every((p) => p.role));
  }
  const g = game();
  g.s.players[1].alive = false;
  g.s.round = 8;
  g.endDay("p1");
  assert.equal(g.s.result, "good");
  const h = game();
  h.s.round = 8;
  h.endDay(null);
  assert.equal(h.s.result, "aborted");
});
test("malformed, overlong, unknown, off-phase, dead-target actions do not mutate state", () => {
  const g = game();
  g.begin();
  const before = JSON.stringify(g.s);
  for (const a of [
    null,
    [],
    { type: "vote", targetId: "p5", strategySummary: "" },
    { type: "wolfDiscuss", text: "a".repeat(181), strategySummary: "" },
    { type: "wolfDiscuss", text: "ok", strategySummary: "", admin: true },
    { type: "wolfDiscuss", text: "ok", strategySummary: "", targetId: "p1" },
  ])
    assert.throws(() => g.validate(a));
  assert.equal(JSON.stringify(g.s), before);
});
