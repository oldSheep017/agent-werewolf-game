import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Game,
  rolesFor,
  view,
  MAX_SPEECH_CHARS,
  type Action,
  type Role,
  type Task,
} from "../server/engine";
import { DEMO_AGENTS } from "../shared/agents";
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
    ...(t.kind === "speak" || t.kind === "wolfDiscuss" || t.kind === "lastWords"
      ? { text: "这是公开讨论内容" }
      : t.kind === "potion"
        ? { potion: "none", targetId: null }
        : t.kind === "sheriffSignup" || t.kind === "sheriffWithdraw"
          ? { agree: true }
          : t.kind === "sheriffDirection"
            ? { direction: "left" }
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
  assert.ok(e.text.includes("程序在并列目标中等概率抽取"));
});
test("three wolf knives follow the majority and only draw among tied leaders", () => {
  const g = gameAt(9, nine);
  g.begin();
  while (g.task()?.kind === "wolfDiscuss") act(g);
  act(g, "p5");
  act(g, "p5");
  act(g, "p6");
  assert.equal(g.s.night.victim, "p5");
  const choice = g.s.events.at(-1)!;
  assert.equal(choice.type, "wolfChoice");
  assert.ok(choice.text.includes("狼人按票数采用多数"));
  assert.ok(!choice.text.includes("等概率"));
  const tie = gameAt(9, nine);
  tie.begin();
  while (tie.task()?.kind === "wolfDiscuss") act(tie);
  act(tie, "p5");
  act(tie, "p6");
  act(tie, "p7");
  assert.ok(["p5", "p6", "p7"].includes(tie.s.night.victim!));
  assert.ok(tie.s.events.at(-1)!.text.includes("程序在并列目标中等概率抽取"));
});
test("attacked seer still completes inspection; death is only applied at resolution", () => {
  const g = game();
  g.begin();
  act(g);
  act(g);
  act(g, "p3");
  act(g, "p3");
  assert.equal(g.task()?.kind, "potion");
  act(g);
  assert.equal(g.task()?.kind, "inspect");
  assert.equal(g.packet().player.id, "p3");
  act(g, "p1");
  assert.ok(g.s.events.some((e) => e.type === "inspect"));
  assert.equal(g.task(), null);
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
  // 放逐后先判胜负：狼人全部出局即结束，不进入遗言。
  assert.equal(g.s.result, "good");
  assert.equal(g.task(), null);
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
    { type: "wolfDiscuss", text: "a".repeat(MAX_SPEECH_CHARS + 1), strategySummary: "" },
    { type: "wolfDiscuss", text: "ok", strategySummary: "", admin: true },
    { type: "wolfDiscuss", text: "ok", strategySummary: "", targetId: "p1" },
  ])
    assert.throws(() => g.validate(a));
  assert.equal(JSON.stringify(g.s), before);
});

const nine: Role[] = [
  "wolf",
  "wolf",
  "wolf",
  "seer",
  "witch",
  "guard",
  "villager",
  "villager",
  "villager",
];
const twelve: Role[] = [
  "wolf",
  "wolf",
  "wolf",
  "wolf",
  "seer",
  "witch",
  "villager",
  "hunter",
  "fool",
  "villager",
  "villager",
  "villager",
];
const twelveWolfKing: Role[] = [
  "wolf",
  "wolf",
  "wolf",
  "wolfKing",
  "seer",
  "witch",
  "guard",
  "hunter",
  "villager",
  "villager",
  "villager",
  "villager",
];
function gameAt(size: 9 | 12, roles: Role[]) {
  const g = new Game("demo", undefined, DEMO_AGENTS, size, roles.includes("wolfKing") ? "wolfKing" : "standard");
  g.s.players.forEach((p, i) => (p.role = roles[i]));
  return g;
}
function nightSized(
  g: Game,
  victim: string,
  guardTarget: string,
  potion: Partial<Action> = {},
) {
  g.begin();
  while (g.task()) {
    const t = g.task()!;
    act(
      g,
      t.kind === "wolfVote"
        ? victim
        : t.kind === "inspect"
          ? "p1"
          : t.kind === "guard"
            ? guardTarget
            : null,
      t.kind === "potion" ? potion : {},
    );
  }
}
function tally(roles: Role[]) {
  const count = (r: Role) => roles.filter((x) => x === r).length;
  return {
    wolf: count("wolf"),
    wolfKing: count("wolfKing"),
    seer: count("seer"),
    witch: count("witch"),
    guard: count("guard"),
    hunter: count("hunter"),
    fool: count("fool"),
    villager: count("villager"),
  };
}

test("rolesFor returns correct composition for 6, 9 and 12 players", () => {
  assert.deepEqual(tally(rolesFor(6)), {
    wolf: 2, wolfKing: 0, seer: 1, witch: 1, guard: 0, hunter: 0, fool: 0, villager: 2,
  });
  assert.deepEqual(tally(rolesFor(9)), {
    wolf: 3, wolfKing: 0, seer: 1, witch: 1, guard: 0, hunter: 1, fool: 0, villager: 3,
  });
  assert.deepEqual(tally(rolesFor(12)), {
    wolf: 4, wolfKing: 0, seer: 1, witch: 1, guard: 0, hunter: 1, fool: 1, villager: 4,
  });
  assert.deepEqual(tally(rolesFor(12, "wolfKing")), {
    wolf: 3, wolfKing: 1, seer: 1, witch: 1, guard: 1, hunter: 1, fool: 0, villager: 4,
  });
});
test("nine-player game always allocates 3 wolves, 1 seer, 1 witch, 1 hunter, 3 villagers", () => {
  const g = new Game("demo", undefined, undefined, 9);
  assert.equal(g.s.players.length, 9);
  assert.deepEqual(g.s.players.map((p) => p.role).sort(), rolesFor(9).sort());
});
test("twelve-player game always allocates 4 wolves, 1 seer, 1 witch, 1 hunter, 1 fool, 4 villagers", () => {
  const g = new Game("demo", undefined, undefined, 12);
  assert.equal(g.s.players.length, 12);
  assert.equal(g.s.board, "standard");
  assert.deepEqual(g.s.players.map((p) => p.role).sort(), rolesFor(12).sort());
});
test("wolf king board seats twelve: 3 wolves, wolf king, seer, witch, hunter, guard, 4 villagers", () => {
  const g = new Game("demo", undefined, undefined, 12, "wolfKing");
  assert.equal(g.s.players.length, 12);
  assert.equal(g.s.board, "wolfKing");
  assert.deepEqual(g.s.players.map((p) => p.role).sort(), rolesFor(12, "wolfKing").sort());
  assert.equal(view(g.s).board, "wolfKing");
});
test("guard saves the wolf's target; victim survives and guardSaved is emitted", () => {
  const g = gameAt(9, nine);
  nightSized(g, "p7", "p7");
  g.settle();
  assert.equal(g.s.players[6].alive, true);
  assert.equal(g.s.lastGuard, "p7");
  assert.equal(g.s.stage, "day");
  const saved = g.s.events.find((e) => e.type === "guardSaved")!;
  assert.equal(saved.playerId, "p6");
  assert.deepEqual(saved.data, { targetId: "p7" });
  assert.ok(!view(g.s).events.some((e) => e.type === "guardSaved"));
});
test("guard cannot protect the same player two nights in a row", () => {
  const g = gameAt(9, nine);
  nightSized(g, "p8", "p7");
  g.settle();
  assert.equal(g.s.lastGuard, "p7");
  g.night();
  const guardTask = g.s.tasks.find((t) => t.kind === "guard")!;
  assert.ok(guardTask);
  assert.ok(!g.packet(guardTask).task.legalTargets.includes("p7"));
});
test("hunter exiled by day vote shoots first, then gives last words", () => {
  const g = gameAt(12, twelve);
  g.endDay("p8");
  assert.equal(g.s.players[7].alive, false);
  assert.equal(g.task()?.kind, "hunterShoot");
  assert.equal(g.task()?.playerId, "p8");
  const shoot = g.packet(g.task()!);
  assert.equal(shoot.player.id, "p8");
  act(g, "p9");
  assert.equal(g.s.players[8].alive, false);
  assert.equal(g.task()?.kind, "lastWords");
  assert.equal(g.task()?.playerId, "p8");
  act(g, null);
  assert.equal(g.s.stage, "night");
});
test("if the hunter's shot ends the game, the exile has no last words", () => {
  const g = game();
  g.s.players[4].role = "hunter"; // p5 改为猎人
  g.s.players[1].alive = false; // 仅剩 p1 一名狼人
  g.endDay("p5");
  assert.equal(g.task()?.kind, "hunterShoot");
  act(g, "p1"); // 带走最后一狼
  assert.equal(g.s.result, "good");
  assert.equal(g.task(), null);
});
test("hunter killed by wolves at night triggers hunterShoot before day speech", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p8", "p10");
  g.s.round = 2; // 跳过第一天的警长竞选
  g.settle();
  assert.equal(g.s.players[7].alive, false);
  assert.equal(g.s.stage, "day");
  assert.ok(g.s.events.some((e) => e.type === "hunterTrigger"));
  assert.equal(g.s.tasks[0]?.kind, "hunterShoot");
  assert.equal(g.s.tasks[0]?.playerId, "p8");
  act(g, "p9");
  assert.equal(g.s.players[8].alive, false);
  assert.equal(g.s.tasks[0]?.kind, "speak");
});
test("hunter knifed and poisoned the same night does not shoot", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p8", "p10", { potion: "poison", targetId: "p8" });
  g.s.round = 2;
  g.settle();
  assert.equal(g.s.players[7].alive, false);
  assert.equal(g.s.hunter, null);
  assert.ok(!g.s.events.some((e) => e.type === "hunterTrigger"));
  assert.ok(!g.s.tasks.some((t) => t.kind === "hunterShoot"));
});
test("hunter poisoned by witch does not trigger hunterShoot", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p9", "p10", { potion: "poison", targetId: "p8" });
  g.s.round = 2; // 跳过第一天的警长竞选
  g.settle();
  assert.equal(g.s.players[7].alive, false);
  assert.equal(g.s.hunter, null);
  assert.ok(!g.s.events.some((e) => e.type === "hunterTrigger"));
  assert.ok(!g.s.tasks.some((t) => t.kind === "hunterShoot"));
});
test("fool exiled by day vote reveals and survives", () => {
  const g = gameAt(12, twelve);
  g.endDay("p9");
  assert.equal(g.s.players[8].alive, true);
  assert.equal(g.s.fool, "p9");
  assert.equal(g.s.stage, "night");
  assert.ok(g.s.events.some((e) => e.type === "exile" && e.text.includes("白痴")));
  assert.ok(g.s.tasks.length > 0);
});
test("fool loses the right to vote after revealing", () => {
  const g = gameAt(12, twelve);
  g.endDay("p9");
  nightSized(g, "p10", "p7");
  g.s.round = 2; // 跳过第一天的警长竞选
  g.settle();
  let guard = 0;
  while (g.task()?.kind === "speak" && guard++ < 20) act(g, null);
  g.settle();
  const votes = g.s.tasks.filter((t) => t.kind === "vote");
  assert.ok(votes.length > 0);
  assert.ok(!votes.some((t) => t.playerId === "p9"));
});
test("wolf king exiled by day vote cannot bomb and only gives last words", () => {
  const g = gameAt(12, twelveWolfKing);
  g.endDay("p4");
  assert.equal(g.s.players[3].alive, false);
  assert.equal(g.task()?.kind, "lastWords");
  assert.equal(g.task()?.playerId, "p4");
  assert.ok(!g.s.events.some((e) => e.type === "hunterTrigger"));
  assert.ok(!g.s.tasks.some((t) => t.kind === "wolfBomb" || t.kind === "hunterShoot"));
  act(g, null);
  assert.equal(g.s.stage, "night");
});
test("wolf king can bomb before another player's speech and skip the rest of the day", () => {
  const g = gameAt(12, twelveWolfKing);
  g.s.round = 2;
  g.s.stage = "day";
  const queue = g.exileSpeeches();
  const at = queue.findIndex(
    (task, index) => task.kind === "speak" && task.playerId !== "p4" && queue[index - 1]?.kind === "wolfBomb",
  );
  g.s.tasks = queue.slice(at - 1);
  assert.equal(g.task()?.kind, "wolfBomb");
  assert.equal(g.task()?.playerId, "p4");
  assert.notEqual(g.s.tasks[1]?.playerId, "p4");
  const offer = g.packet();
  assert.equal(offer.task.allowAbstain, true);
  assert.ok(offer.task.legalTargets.includes("p1"));
  assert.ok(offer.task.legalTargets.includes("p5"));
  assert.ok(!offer.task.legalTargets.includes("p4"));
  assert.equal(view(g.s).taskKind, null);
  assert.equal(view(g.s, true).taskKind, "wolfBomb");
  act(g, null);
  assert.equal(g.task()?.kind, "speak");
  assert.ok(!view(g.s).events.some((e) => e.type === "wolfBomb"));
  g.s.tasks = g.exileSpeeches();
  act(g, "p5");
  assert.equal(g.s.players[3].alive, false);
  assert.equal(g.s.players[4].alive, false);
  assert.equal(g.s.stage, "night");
  assert.ok(!g.s.tasks.some((t) => t.kind === "speak" || t.kind === "vote" || t.kind === "wolfBomb"));
  assert.ok(g.s.events.some((e) => e.type === "wolfBomb" && e.audience === "public" && e.text.includes("带走")));
});
test("wolf king gets no bomb window during sheriff speeches or runoff speeches", () => {
  const g = gameAt(12, twelveWolfKing);
  g.s.round = 1;
  g.s.stage = "day";
  g.s.sheriffStage = "signup";
  g.s.sheriffSignups = ["p4", "p5"];
  g.settle();
  assert.equal(g.s.sheriffStage, "speak");
  assert.ok(g.s.tasks.every(t => t.kind === "speak" && t.sheriff));
  g.s.sheriffStage = null;
  g.s.tasks = [];
  g.s.votes = { p1: "p4", p2: "p5" };
  g.settle();
  assert.equal(g.s.stage, "tie");
  assert.equal(g.s.tasks.length, 2);
  assert.ok(g.s.tasks.every(t => t.kind === "speak" && t.runoff));
});

test("dead wolf king is not offered a bomb during exile speeches", () => {
  const g = gameAt(12, twelveWolfKing);
  g.s.players[3].alive = false;
  g.s.stage = "day";
  g.s.round = 2;
  g.s.tasks = g.exileSpeeches();
  assert.ok(g.s.tasks.every((t) => t.kind === "speak"));
});
test("public statements never mark a player or restrict votes, even after an explicit admission", () => {
  const g = game();
  g.s.round = 1;
  g.s.stage = "day";
  const speeches = [
    "如果我是狼，昨晚女巫救的难道是我同伴？",
    "他遗言咬死我是狼，说我带风向。",
    "我没说过我是狼。",
    "你凭什么说我是狼人？",
    "我是狼人。",
    "咱们三狼商量着要刀。",
  ];
  g.s.tasks = g.s.players.map((p) => ({ kind: "speak", playerId: p.id }));
  for (const text of speeches) act(g, null, { text });
  g.settle();
  assert.ok(!g.s.events.some((e) => e.type === "exposure"));
  for (const task of g.s.tasks) {
    const packet = g.packet(task);
    assert.deepEqual(packet.memory.filter((e) => e.type === "speech").map((e) => e.text), speeches);
    assert.deepEqual(packet.task.legalTargets, g.s.players.map((p) => p.id).filter((id) => id !== task.playerId));
    assert.ok(packet.task.allowAbstain);
    g.validate({ type: "vote", targetId: null, strategySummary: "" }, task);
    assert.throws(() => g.validate({ type: "vote", targetId: task.playerId, strategySummary: "" }, task));
  }
});

test("legacy exposure events stay in replay but cannot direct a resumed ballot or runoff", () => {
  const g = game();
  g.s.stage = "day";
  Object.assign(g.s, { exposed: ["p1"] });
  g.add("speech", "如果我是狼呢？", "public", "p1");
  g.add("exposure", "旧版自动认狼标记", "public", "p1");
  const voter: Task = { kind: "vote", playerId: "p3" };
  assert.ok(view(g.s).events.some((e) => e.type === "exposure"));
  assert.ok(!g.packet(voter).memory.some((e) => e.type === "exposure"));
  assert.ok(g.packet(voter).task.legalTargets.includes("p4"));
  g.s.stage = "tie";
  g.s.candidates = ["p1", "p4"];
  const runoff = { ...voter, runoff: true };
  assert.deepEqual(g.packet(runoff).task.legalTargets, ["p1", "p4"]);
  for (const targetId of ["p4", null])
    g.validate({ type: "vote", targetId, strategySummary: "" }, runoff);
  assert.throws(() => g.validate({ type: "vote", targetId: "p2", strategySummary: "" }, runoff));
});
test("vote phase does not spotlight one seat and drops the previous intent", () => {
  const g = game();
  g.s.stage = "day";
  g.s.round = 1;
  g.s.tasks = g.s.players.map((p) => ({ kind: "vote" as const, playerId: p.id }));
  assert.equal(view(g.s).activeId, null);
  assert.equal(view(g.s, true).activeId, null);
  assert.equal(view(g.s).taskKind, "vote");
  g.add("assessment", "局势判断快照（模型自述）", ["p3"], "p3", {
    kind: "speak",
    assessment: {
      suspects: [{ playerId: "p1", reason: "发言对不上" }],
      trusted: [],
      intent: "今天投三号",
    },
  });
  const packet = g.packet({ kind: "vote", playerId: "p3" });
  assert.deepEqual(packet.mind, {
    suspects: [{ playerId: "p1", reason: "发言对不上" }],
    trusted: [],
  });
  assert.equal(JSON.stringify(packet).includes("今天投三号"), false);
});
test("wolf may target a teammate or itself for a self-knife", () => {
  const g = game(); // p1、p2 为狼人
  g.begin();
  const task = g.s.tasks.find((t) => t.kind === "wolfVote" && t.playerId === "p1")!;
  const targets = g.packet(task).task.legalTargets;
  assert.ok(targets.includes("p1")); // 可以刀自己
  assert.ok(targets.includes("p2")); // 可以刀同伴
});
test("wolf king counts as a wolf and participates in wolfDiscuss and wolfVote", () => {
  const g = gameAt(12, twelveWolfKing);
  g.begin();
  assert.ok(g.s.tasks.some((t) => t.kind === "wolfDiscuss" && t.playerId === "p4"));
  assert.ok(g.s.tasks.some((t) => t.kind === "wolfVote" && t.playerId === "p4"));
});

test("sheriff election starts after first night only in 12-player games", () => {
  const g12 = gameAt(12, twelve);
  nightSized(g12, "p11", "p7");
  g12.settle();
  assert.equal(g12.s.sheriffStage, "signup");
  assert.equal(g12.s.tasks[0]?.kind, "sheriffSignup");
  assert.equal(g12.s.tasks.length, 11); // p11 昨夜离席
  const g9 = gameAt(9, nine);
  nightSized(g9, "p9", "p7");
  g9.settle();
  assert.equal(g9.s.sheriffStage, null);
  assert.equal(g9.s.tasks[0]?.kind, "speak");
});
test("nobody signs up means no sheriff and normal day speech follows", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p11", "p7");
  g.settle();
  while (g.task()?.kind === "sheriffSignup") act(g, null, { agree: false });
  g.settle();
  assert.equal(g.s.sheriffStage, null);
  assert.equal(g.s.sheriff, null);
  assert.equal(g.s.tasks[0]?.kind, "speak");
  assert.ok(g.s.events.some((e) => e.type === "sheriff" && e.text.includes("无人上警")));
});
test("all signups withdraw means no sheriff and normal day speech follows", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p11", "p7");
  g.settle();
  const signups = ["p1", "p2", "p3"];
  while (g.task()?.kind === "sheriffSignup")
    act(g, null, { agree: signups.includes(g.task()!.playerId) });
  g.settle();
  assert.equal(g.s.sheriffStage, "speak");
  assert.deepEqual(g.s.tasks.map((t) => t.playerId).sort(), [...signups].sort());
  while (g.task()?.kind === "speak") act(g);
  g.settle();
  assert.equal(g.s.sheriffStage, "withdraw");
  while (g.task()?.kind === "sheriffWithdraw") act(g, null, { agree: true });
  g.settle();
  assert.equal(g.s.sheriffStage, null);
  assert.equal(g.s.sheriff, null);
  assert.equal(g.s.tasks[0]?.kind, "speak");
  assert.ok(g.s.events.some((e) => e.type === "sheriff" && e.text.includes("退水")));
});
test("full sheriff election: signup, sheriff speech, withdraw, vote, direction", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p11", "p7");
  g.settle();
  // p1、p2 上警，其余不上警
  while (g.task()?.kind === "sheriffSignup")
    act(g, null, { agree: g.task()!.playerId === "p1" || g.task()!.playerId === "p2" });
  g.settle();
  assert.equal(g.s.sheriffStage, "speak");
  assert.deepEqual(
    [...g.s.tasks.map((t) => t.playerId)].sort(),
    ["p1", "p2"],
  );
  assert.ok(g.s.tasks.every((t) => t.sheriff));
  while (g.task()?.kind === "speak") act(g);
  g.settle();
  assert.equal(g.s.sheriffStage, "withdraw");
  // 都坚持竞选
  while (g.task()?.kind === "sheriffWithdraw") act(g, null, { agree: false });
  g.settle();
  assert.equal(g.s.sheriffStage, "vote");
  assert.deepEqual(g.s.sheriffCandidates, ["p1", "p2"]);
  // 警下 9 人投票（p11 昨夜离席）：p3-p7 投 p1，p8-p10、p12 投 p2 → 5:4，p1 当选
  while (g.task()?.kind === "sheriffVote")
    act(g, Number(g.task()!.playerId.slice(1)) <= 7 ? "p1" : "p2");
  g.settle();
  assert.equal(g.s.sheriffStage, null);
  assert.equal(g.s.sheriff, "p1");
  assert.ok(g.s.events.some((e) => e.type === "sheriff" && e.text.includes("当选警长")));
  assert.equal(g.s.tasks[0]?.kind, "sheriffDirection");
  act(g, null, { direction: "right" });
  assert.equal(g.s.tasks[0]?.kind, "speak");
  assert.equal(g.order()[0], "p1");
});
test("single candidate is elected without a vote; direction starts speech from sheriff", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p11", "p7");
  g.settle();
  while (g.task()?.kind === "sheriffSignup")
    act(g, null, { agree: g.task()!.playerId === "p3" });
  g.settle();
  while (g.task()?.kind === "speak") act(g);
  g.settle();
  while (g.task()?.kind === "sheriffWithdraw") act(g, null, { agree: false });
  g.settle();
  assert.equal(g.s.sheriff, "p3");
  assert.equal(g.s.tasks[0]?.kind, "sheriffDirection");
  act(g, null, { direction: "right" });
  assert.equal(g.s.sheriffDirection, "right");
  assert.equal(g.s.tasks[0]?.kind, "speak");
  const order = g.order();
  assert.equal(order[0], "p3");
});
test("sheriff vote counts 1.5 so a 1.5 vs 1 split exiles the sheriff's target", () => {
  const g = gameAt(12, twelve);
  g.s.round = 1;
  g.s.stage = "day";
  g.s.sheriff = "p1";
  g.s.sheriffDirection = "left";
  g.s.votes = { p1: "p2", p2: "p1", p3: null };
  g.s.tasks = [];
  g.settle();
  assert.equal(g.s.players[1].alive, false); // p2 被放逐（1.5 > 1）
  assert.ok(
    g.s.events.some(
      (e) => e.type === "votes" && (e.data as { tally: Record<string, number> }).tally["p2"] === 1.5,
    ),
  );
});
test("sheriff direction governs speaking order each round while sheriff is alive", () => {
  const g = gameAt(12, twelve);
  g.s.round = 2;
  g.s.stage = "day";
  g.s.sheriff = "p4";
  g.s.sheriffDirection = "left"; // 警左 = 逆时针
  const order = g.order();
  assert.equal(order[0], "p4");
  assert.equal(order[1], "p3");
  assert.equal(order[2], "p2");
});
test("exile opens a public lastWords task before the next phase", () => {
  const g = game();
  day(g);
  vote(g, ["p5", "p5", "p5", "p5", null, "p5"]);
  assert.equal(g.task()?.kind, "lastWords");
  assert.equal(g.task()?.playerId, "p5");
  assert.equal(g.s.players[4].alive, false);
  act(g, null);
  assert.equal(g.s.stage, "night");
});
test("dead player can answer lastWords while living players cannot", () => {
  const g = game();
  g.endDay("p1");
  const dead = g.task()!;
  assert.equal(dead.kind, "lastWords");
  const packet = g.packet(dead);
  assert.equal(packet.player.id, "p1");
  assert.equal(packet.roster.find((r) => r.id === "p1")?.alive, false);
  assert.throws(() => g.packet({ kind: "speak", playerId: "p1" }));
});
test("lastWords requires text and rejects targetId", () => {
  const g = game();
  g.endDay("p1");
  assert.throws(() => g.validate({ type: "lastWords", strategySummary: "测试" }));
  assert.throws(() =>
    g.validate({
      type: "lastWords",
      text: "这是我的遗言。",
      targetId: "p2",
      strategySummary: "测试",
    }),
  );
});

test("guard plus antidote on the same target pierces: victim dies with god-only guardPierced", () => {
  const g = gameAt(9, nine);
  nightSized(g, "p7", "p7", { potion: "antidote", targetId: "p7" });
  g.settle();
  assert.equal(g.s.players[6].alive, false);
  assert.equal(g.s.potions.antidote, false);
  const pierced = g.s.events.find((e) => e.type === "guardPierced")!;
  assert.equal(pierced.playerId, "p6");
  assert.deepEqual(pierced.data, { targetId: "p7" });
  assert.ok(!g.s.events.some((e) => e.type === "guardSaved"));
  assert.ok(!view(g.s).events.some((e) => e.type === "guardPierced"));
  const dawn = g.s.events.find((e) => e.type === "dawn")!;
  assert.deepEqual((dawn.data as { dead: string[] }).dead, ["p7"]);
});
test("hunter pierced by guard plus antidote does not shoot", () => {
  const g = gameAt(12, twelveWolfKing);
  nightSized(g, "p8", "p8", { potion: "antidote", targetId: "p8" });
  g.settle();
  assert.equal(g.s.players[7].alive, false);
  assert.equal(g.s.hunter, null);
  assert.ok(!g.s.tasks.some((t) => t.kind === "hunterShoot"));
  assert.ok(g.s.events.some((e) => e.type === "guardPierced"));
});

function badgeNight(g: Game, victim: string) {
  nightSized(g, victim, "p7");
  g.s.sheriff = victim;
  g.s.round = 2; // 跳过首日竞选，直接模拟已当选的警长
  g.settle();
}
test("night-killed sheriff hands the badge over: heir inherits direction and 1.5 vote", () => {
  const g = gameAt(12, twelve);
  badgeNight(g, "p5");
  assert.equal(g.s.sheriff, null);
  assert.equal(g.task()?.kind, "badgeHandover");
  assert.equal(g.task()?.playerId, "p5");
  const packet = g.packet(g.task()!);
  assert.ok(packet.task.allowAbstain);
  assert.ok(!packet.task.legalTargets.includes("p5"));
  assert.ok(packet.task.legalTargets.includes("p6"));
  act(g, "p6");
  assert.equal(g.s.sheriff, "p6");
  assert.equal(g.task()?.kind, "sheriffDirection");
  assert.equal(g.task()?.playerId, "p6");
  act(g, null, { direction: "right" });
  assert.equal(g.s.sheriffDirection, "right");
  assert.equal(g.task()?.kind, "speak");
  assert.equal(g.order()[0], "p6");
  assert.ok(g.s.events.some((e) => e.type === "badge" && e.text.includes("移交")));
  // 新警长的放逐票仍计 1.5
  while (g.task()) act(g);
  g.settle();
  g.s.votes = { p6: "p1", p1: "p6", p2: null };
  g.s.tasks = [];
  g.settle();
  assert.equal(g.s.players[0].alive, false);
});
test("sheriff may destroy the badge: no sheriff for the rest of the game", () => {
  const g = gameAt(12, twelve);
  badgeNight(g, "p5");
  act(g, null);
  assert.equal(g.s.sheriff, null);
  assert.equal(g.s.badge, null);
  assert.equal(g.task()?.kind, "speak");
  assert.ok(g.s.events.some((e) => e.type === "badge" && e.text.includes("撕毁")));
});
test("badge handover rejects dead/self targets, missing decision and speech text", () => {
  const g = gameAt(12, twelve);
  badgeNight(g, "p5");
  const t = g.task()!;
  assert.throws(() => g.validate({ type: "badgeHandover", targetId: "p5", strategySummary: "测试" }, t));
  assert.throws(() => g.validate({ type: "badgeHandover", strategySummary: "测试" }, t));
  assert.throws(() =>
    g.validate({ type: "badgeHandover", targetId: "p6", text: "警徽给你", strategySummary: "测试" }, t),
  );
});
test("exiled sheriff hands the badge before last words", () => {
  const g = gameAt(12, twelve);
  g.s.round = 2;
  g.s.stage = "day";
  g.s.sheriff = "p5";
  g.endDay("p5");
  assert.equal(g.task()?.kind, "badgeHandover");
  assert.equal(g.task()?.playerId, "p5");
  act(g, "p6");
  assert.equal(g.s.sheriff, "p6");
  act(g, null, { direction: "left" });
  assert.equal(g.task()?.kind, "lastWords");
  assert.equal(g.task()?.playerId, "p5");
  act(g);
  assert.equal(g.s.stage, "night");
});
test("exiled sheriff hunter shoots first, then badge, then last words", () => {
  const g = gameAt(12, twelve);
  g.s.round = 2;
  g.s.stage = "day";
  g.s.sheriff = "p8";
  g.endDay("p8");
  assert.equal(g.task()?.kind, "hunterShoot");
  act(g, "p1");
  assert.equal(g.task()?.kind, "badgeHandover");
  assert.equal(g.task()?.playerId, "p8");
  act(g, null);
  assert.equal(g.s.sheriff, null);
  assert.equal(g.task()?.kind, "lastWords");
  act(g);
  assert.equal(g.s.stage, "night");
});
test("hunter's night shot killing the sheriff triggers badge handover before speeches", () => {
  const g = gameAt(12, twelve);
  nightSized(g, "p8", "p7");
  g.s.sheriff = "p5";
  g.s.round = 2;
  g.settle();
  assert.equal(g.task()?.kind, "hunterShoot");
  act(g, "p5");
  assert.equal(g.task()?.kind, "badgeHandover");
  assert.equal(g.task()?.playerId, "p5");
  act(g, "p6");
  assert.equal(g.s.sheriff, "p6");
  act(g, null, { direction: "left" });
  assert.equal(g.task()?.kind, "speak");
});
test("wolf king bomb killing the sheriff triggers badge before the next night", () => {
  const g = gameAt(12, twelveWolfKing);
  g.s.round = 2;
  g.s.stage = "day";
  g.s.sheriff = "p5";
  g.s.tasks = [{ kind: "wolfBomb", playerId: "p4" }];
  act(g, "p5");
  assert.equal(g.task()?.kind, "badgeHandover");
  assert.equal(g.task()?.playerId, "p5");
  act(g, null);
  assert.equal(g.s.sheriff, null);
  assert.equal(g.s.stage, "night");
});
test("self-destructing sheriff also passes the badge", () => {
  const g = gameAt(12, twelveWolfKing);
  g.s.round = 2;
  g.s.stage = "day";
  g.s.sheriff = "p4";
  g.s.tasks = [{ kind: "wolfBomb", playerId: "p4" }];
  act(g, "p9");
  assert.equal(g.task()?.kind, "badgeHandover");
  assert.equal(g.task()?.playerId, "p4");
});

for (const heir of ["p6", null]) {
  test(`被放逐的猎人带走警长，${heir ? "传徽并选方向" : "撕徽"}后只有猎人发表遗言`, () => {
    const g = gameAt(12, twelve);
    g.s.round = 2;
    g.s.stage = "day";
    g.s.sheriff = "p5";
    g.endDay("p8");
    assert.deepEqual(g.task(), { kind: "hunterShoot", playerId: "p8" });
    act(g, "p5");
    assert.deepEqual(g.task(), { kind: "badgeHandover", playerId: "p5" });
    act(g, heir);
    if (heir) {
      assert.deepEqual(g.task(), { kind: "sheriffDirection", playerId: heir });
      act(g, null, { direction: "right" });
    }
    assert.equal(g.s.sheriff, heir);
    assert.equal(g.s.badge, null);
    assert.deepEqual(g.task(), { kind: "lastWords", playerId: "p8" });
    act(g);
    assert.deepEqual(g.s.events.filter(e => e.type === "lastWords").map(e => e.playerId), ["p8"]);
    assert.equal(g.s.stage, "night");
  });
}

test("旧存档在处理警徽时恢复，仍能找回本轮被放逐的猎人", () => {
  const g = gameAt(12, twelve);
  g.s.round = 2;
  g.s.stage = "day";
  g.s.sheriff = "p5";
  g.endDay("p8");
  act(g, "p5");
  g.s.badge = JSON.parse('{"from":"p5","after":"lastWords"}');
  act(g, null);
  assert.deepEqual(g.task(), { kind: "lastWords", playerId: "p8" });
});
