import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, view } from "../server/engine";
import { messages } from "../server/provider";
import {
  WIN_RULES,
  victory,
  judgeVictory,
  type WinRule,
} from "../shared/victory";
import { rolesFor, type Role } from "../shared/boards";

function judge(rule: WinRule, ...roles: Role[]) {
  return judgeVictory(
    roles.map((role) => ({ role, alive: true })),
    rule,
  );
}

test("四个板型开局均继续，全灭判平，最后一狼与最后一神同时出局好人胜", () => {
  for (const rule of WIN_RULES) {
    for (const roles of [
      rolesFor(6),
      rolesFor(9),
      rolesFor(12),
      rolesFor(12, "wolfKing"),
    ]) {
      assert.equal(judge(rule, ...roles), null);
    }
    assert.equal(judge(rule), "draw");
    assert.equal(judge(rule, "villager"), "good");
    assert.equal(judge(rule, "wolfKing"), "wolves");
  }
});
test("屠边只看神民两边，屠城必须清空全部好人，狼王计入狼队", () => {
  for (const god of ["seer", "witch", "hunter", "guard", "fool"] as const) {
    assert.equal(
      judge("parity", "wolf", "wolfKing", "villager", god),
      "wolves",
    );
    assert.equal(
      judge("edge", "wolf", "wolfKing", "wolf", "villager", god),
      null,
    );
    assert.equal(judge("city", "wolf", "wolfKing", "villager", god), null);
    for (const role of ["villager", god] as const) {
      assert.equal(judge("edge", "wolfKing", role, role), "wolves");
      assert.equal(judge("city", "wolfKing", role), null);
    }
  }
});
function endgame(rule: WinRule, roles: Role[]) {
  const g = new Game(
    "demo",
    { rounds: 8, calls: 120, winRule: rule },
    undefined,
    12,
  );
  g.s.stage = "day";
  g.s.round = 2;
  for (const p of g.s.players) {
    const i = roles.indexOf(p.role);
    p.alive = i >= 0;
    if (i >= 0) roles.splice(i, 1);
  }
  assert.equal(roles.length, 0);
  return g;
}

test("翻牌白痴仍算神职，警徽不改变村民分组", () => {
  const g = endgame("edge", ["wolf", "villager", "fool"]);
  const fool = g.s.players.find((p) => p.role === "fool")!;
  g.s.sheriff = g.s.players.find((p) => p.alive && p.role === "villager")!.id;
  g.endDay(fool.id);
  assert.equal(g.s.fool, fool.id);
  assert.equal(g.s.result, null);
  g.endDay(fool.id);
  assert.equal(g.s.result, "wolves");
});

test("末位神职猎人出局，屠边直接结束，屠城保留开枪翻盘机会", () => {
  for (const rule of ["edge", "city"] as const) {
    const g = endgame(rule, ["wolf", "hunter", "villager"]);
    const seat = (role: Role) =>
      g.s.players.find((p) => p.alive && p.role === role)!.id;
    g.endDay(seat("hunter"));
    if (rule === "edge") {
      assert.equal(g.s.result, "wolves");
      assert.equal(g.task(), null);
    } else {
      assert.equal(g.task()?.kind, "hunterShoot");
      g.apply({
        type: "hunterShoot",
        targetId: seat("wolf"),
        strategySummary: "带走最后一狼",
      });
      assert.equal(g.s.result, "good");
    }
  }
});

test("白狼王自爆带走最后一民，按本局规则结算", () => {
  for (const rule of ["edge", "city"] as const) {
    const g = new Game(
      "demo",
      { rounds: 8, calls: 120, winRule: rule },
      undefined,
      12,
      "wolfKing",
    );
    const [target, ...others] = g.s.players.filter(
      (p) => p.role === "villager",
    );
    others.forEach((p) => (p.alive = false));
    g.s.stage = "day";
    g.s.round = 2;
    g.s.tasks = [
      {
        kind: "wolfBomb",
        playerId: g.s.players.find((p) => p.role === "wolfKing")!.id,
      },
    ];
    g.apply({
      type: "wolfBomb",
      targetId: target.id,
      strategySummary: "带走村民",
    });
    assert.equal(g.s.result, rule === "edge" ? "wolves" : null);
    assert.equal(g.s.stage, rule === "edge" ? "finished" : "night");
  }
});
test("AI 遵循选定目标，不能在屠边或屠城时按人数追平判断胜线", () => {
  for (const winRule of WIN_RULES) {
    const g = endgame(winRule, [
      "wolf",
      "wolf",
      "seer",
      "villager",
      "villager",
    ]);
    const packet = g.packet({
      kind: "wolfDiscuss",
      playerId: g.s.players.find((p) => p.alive && p.role === "wolf")!.id,
    });
    const prompt = messages(packet)[0].content;
    assert.ok(prompt.includes(victory[winRule].goal));
    assert.equal(
      prompt.includes("再少一名好人且狼数不变即达胜线"),
      winRule === "parity",
    );
    assert.equal(
      packet.coordination?.council?.strategy?.mode === "finish",
      winRule === "parity",
    );
    assert.equal(view(g.s).limits.winRule, winRule);
  }
});

test("好人不会把人数追平当成屠边或屠城的败局，也不获知隐蔽身份", () => {
  for (const winRule of ["edge", "city"] as const) {
    const g = endgame(winRule, ["wolf", "wolf", "wolf", "seer", "villager"]);
    const p = g.packet({kind:"speak",playerId:g.s.players.find(p=>p.alive&&p.role==="villager")!.id});
    const prompt = messages(p)[0].content;
    assert.match(prompt, winRule === "edge" ? /最多可能有3狼/ : /最多可能有4狼/);
    assert.doesNotMatch(prompt,/误放逐一名好人就会输/);
    assert.ok(p.roster.every(seat=>!("role" in seat)));
  }
});
