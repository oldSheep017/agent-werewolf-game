import assert from "node:assert/strict";
import test from "node:test";
import { theaterDepth, dissolveMoonlight, moonlightProgress } from "../client/src/home/theater-depth";

test("剧场视差在画面外停止，静态构图与视口居中时一致", () => {
  for (const [h, view] of [[293, 844], [510, 854], [660, 760]]) {
    assert.deepEqual(theaterDepth(view + 200, h, view), theaterDepth(view, h, view));
    assert.deepEqual(theaterDepth(-h - 200, h, view), theaterDepth(-h, h, view));
    assert.equal(theaterDepth((view - h) / 2, h, view).t, 0.5);
  }
});

test("远景慢移，圆桌推进，前景双牌以不同速度向上展开", () => {
  let prev = theaterDepth(800, 450, 800);
  for (let top = 790; top >= -450; top -= 10) {
    const next = theaterDepth(top, 450, 800);
    assert.ok(next.village > prev.village);
    assert.ok(next.tableScale > prev.tableScale);
    assert.ok(next.spread > prev.spread);
    assert.ok(prev.wolf - next.wolf > prev.seer - next.seer);
    assert.ok(next.seer < prev.seer);
    const rim = next.village + 0.263 - next.tableLift - (197 / 1774) * next.tableScale;
    assert.ok(rim <= next.village + 270 / 1774);
    assert.ok(rim > next.village + 126 / 1774);
    prev = next;
  }
});

test("月光从村庄上空向圆桌、左下身份牌推进，反向滚动复原", () => {
  const width = 240, height = 180;
  const village = .1;
  function alpha(progress: number) {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    dissolveMoonlight({data, width, height} as ImageData, village, progress);
    return data.filter((_, i) => i % 4 === 3);
  }
  const start = alpha(0), middle = alpha(.4), end = alpha(1);
  assert.ok(start.every(a => a === 255));
  assert.equal(middle[36 * width + 190], 0);
  assert.equal(middle[135 * width + 60], 255);
  assert.ok(end.every(a => a === 0));
  assert.deepEqual(alpha(.4), middle);
});

test("剧场画面入场保持抖色，离开之前完全显出原画", () => {
  for (const [height, view] of [[293,844],[510,854],[660,760]]) {
    assert.equal(moonlightProgress(view * .28, height, view), 0);
    const center = moonlightProgress(view * .2, height, view);
    assert.ok(center > 0 && center < 1);
    assert.equal(moonlightProgress(-height * .25, height, view), 1);
  }
});
