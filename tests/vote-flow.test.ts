import { test } from "node:test";
import assert from "node:assert/strict";
import { curvedArrow, openBallot } from "../client/src/vote-flow";

const votes = {
  type: "votes",
  round: 1,
  data: { votes: { p1: "p3", p2: null, p4: "p3" }, runoff: false },
};

test("揭晓前普通观战没有箭头，上帝视角能看到已封存的票", () => {
  const sealing = [
    { type: "dawn", round: 1 },
    { type: "voting", round: 1 },
    { type: "sealedVote", round: 1, playerId: "p1", data: { targetId: "p3" } },
    { type: "sealedVote", round: 1, playerId: "p2", data: { targetId: null } },
  ];
  assert.equal(openBallot(sealing, false), null);
  const god = openBallot(sealing, true);
  assert.deepEqual(god?.cast, [{ voterId: "p1", targetId: "p3" }]);
  assert.deepEqual(god?.abstain, ["p2"]);
});

test("揭晓后使用公开票型，弃票不画箭头，下一夜收起", () => {
  const opened = openBallot([{ type: "dawn" }, { type: "voting" }, votes], false);
  assert.deepEqual(opened?.cast, [
    { voterId: "p1", targetId: "p3" },
    { voterId: "p4", targetId: "p3" },
  ]);
  assert.deepEqual(opened?.abstain, ["p2"]);
  assert.equal(openBallot([{ type: "dawn" }, votes, { type: "night" }], false), null);
});

test("新一轮投票替换上一轮票型", () => {
  const next = openBallot(
    [
      votes,
      { type: "voting", round: 1 },
      { type: "votes", round: 1, data: { votes: { p5: "p1" }, runoff: true } },
    ],
    false,
  );
  assert.equal(next?.runoff, true);
  assert.deepEqual(next?.cast, [{ voterId: "p5", targetId: "p1" }]);
});

test("互投的两根箭头分别弯向弦线两侧", () => {
  const center = { x: 400, y: 260 };
  const allen = { x: 400, y: 70 };
  const gavin = { x: 140, y: 360 };
  const forward = curvedArrow(allen, gavin, center, 0, 1, true);
  const back = curvedArrow(gavin, allen, center, 0, 1, true);
  assert.ok(forward && back);
  const mid = { x: (allen.x + gavin.x) / 2, y: (allen.y + gavin.y) / 2 };
  const chord = { x: gavin.x - allen.x, y: gavin.y - allen.y };
  const sideOf = (point: { x: number; y: number }) =>
    chord.x * (point.y - mid.y) - chord.y * (point.x - mid.x);
  assert.ok(sideOf(forward.crest) * sideOf(back.crest) < 0, "两根箭头仍叠在同一侧");
  const gap = Math.hypot(forward.crest.x - back.crest.x, forward.crest.y - back.crest.y);
  assert.ok(gap > 80, `对向箭头中段靠得太近：${gap}`);
});

test("箭头尾部比头部细，并且停在席位外侧", () => {
  const shape = curvedArrow({ x: 80, y: 40 }, { x: 320, y: 280 }, { x: 200, y: 160 });
  assert.ok(shape);
  assert.ok(shape.tailWidth < shape.headWidth);
  assert.ok(shape.d.startsWith("M ") && shape.d.endsWith("Z"));
  const fromSeat = Math.hypot(shape.from.x - 80, shape.from.y - 40);
  const tipGap = Math.hypot(shape.tip.x - 320, shape.tip.y - 280);
  assert.ok(fromSeat > 24, `尾部离投票人过近：${fromSeat}`);
  assert.ok(tipGap > 20 && tipGap < 70, `箭头没有落在目标席位外侧：${tipGap}`);
});
