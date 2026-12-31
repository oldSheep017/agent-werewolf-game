import { test } from "node:test";
import assert from "node:assert/strict";
import { guideDepth } from "../client/src/home/guide-depth";

test("幕布先开，聚光灯随后点亮，问答最后入场", () => {
  const at = (p: number) => guideDepth(880 - p * 800, 880, 80);
  assert.deepEqual(at(0), { curtain: 0, lamps: 0, words: 0, drift: 1 });
  assert.ok(at(0.25).curtain > 0);
  assert.equal(at(0.25).lamps, 0);
  assert.ok(at(0.5).lamps > 0);
  assert.equal(at(0.5).words, 0);
  for (const p of [0.93, 1, 1.5]) {
    const { curtain, lamps, words } = at(p);
    assert.deepEqual([curtain, lamps, words], [1, 1, 1]);
  }
});
test("反向滚动时各层按原路复位，不受问答高度影响", () => {
  for (const [viewport, bar] of [
    [844, 66],
    [800, 76],
    [390, 56],
  ]) {
    let last = guideDepth(bar, viewport, bar);
    for (let top = bar + 1; top <= viewport; top++) {
      const state = guideDepth(top, viewport, bar);
      assert.ok(
        state.curtain <= last.curtain &&
          state.lamps <= last.lamps &&
          state.words <= last.words &&
          state.drift >= last.drift,
      );
      last = state;
    }
  }
});
