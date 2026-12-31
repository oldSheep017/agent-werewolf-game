import assert from "node:assert/strict";
import { test } from "node:test";
import { castDestination, castFrame } from "../client/src/home/cast-scroll";
import recordings from "../client/src/home/cast.json";

const count = recordings.length;

test("官网人物志在首尾停留完整一页，反向滚动与正向滚动对应同一人物", () => {
  const travel = count * 300;
  const offsets = [-30, 0, 299, 300, travel - 301, travel - 300, travel, travel + 30];
  const frames = offsets.map(distance => castFrame(distance, travel, count));
  assert.deepEqual(frames.map(f => f.index), [0,0,0,1,count-2,count-1,count-1,count-1]);
  assert.equal(frames[0].progress, 0);
  assert.equal(frames.at(-1)!.progress, 1);
  for (let offset = travel; offset > 0; offset -= 300) {
    const before = castFrame(offset - .01, travel, count);
    const after = castFrame(offset, travel, count);
    assert.ok(Math.abs(before.drift - after.drift) < .001, "换页时缩放连续");
  }
});

test("跨页点选落在目标区间正中，像素取整和小幅滚动不会切错人", () => {
  for (const travel of [2820, 3479, 5160]) {
    for (let index = 0; index < count; index++) {
      const target = castDestination(index, travel, count);
      for (const delta of [-40, 0, 40]) {
        const frame = castFrame(Math.round(target) + delta, travel, count);
        assert.equal(frame.index, index);
        assert.ok(frame.drift >= 0 && frame.drift <= 1);
      }
    }
  }
});

test("停在换人边缘时触控板回弹不会反复换人或打断试听", () => {
  for (const step of [820, 1011, 1340]) {
    const travel = count * step;
    let current = 0;
    function scroll(offset: number) {
      const frame = castFrame(offset, travel, count, current);
      assert.equal(frame.drift, castFrame(offset, travel, count).drift);
      current = frame.index;
      return current;
    }
    assert.equal(scroll(400), 0);
    assert.equal(scroll(step + 80), 0);
    assert.equal(scroll(step * 1.14), 1);
    assert.equal(scroll(step - 80), 1);
    assert.equal(scroll(step * .86), 0);
    for (let i = count - 1; i >= 0; i--) {
      const target = castDestination(i, travel, count);
      assert.equal(scroll(target), i);
      assert.equal(scroll(target + 450), i);
      assert.equal(scroll(target - 450), i);
    }
    assert.equal(scroll(travel), count - 1);
    assert.equal(scroll(0), 0);
  }
});
