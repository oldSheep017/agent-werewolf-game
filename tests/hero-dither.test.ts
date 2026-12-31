import { forestMotion } from "../client/src/home/forest";
import test from "node:test";
import assert from "node:assert/strict";
import { dither, drawParticles, frameRect, threshold } from "../client/src/home/dither";
import { drawSceneAccents, prepareLighting } from "../client/src/home/hero-motion";

test("首屏抖色矩阵固定在像素网格，换景的四步各替换四个点", () => {
  const ranks = new Set<number>();
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const value = threshold(x, y);
      assert.equal(threshold(x + 4, y + 4), value);
      ranks.add(value);
    }
  }
  assert.equal(ranks.size, 16);
  for (let step = 1; step <= 4; step++) {
    assert.equal([...ranks].filter(value => value < step / 4).length, 4 * step);
  }
});

test("平涂色产生相邻色阶的点阵，冷暖分开且字标透明度不变", () => {
  function block(red: number, green: number, blue: number) {
    const pixels = new Uint8ClampedArray(64);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([red, green, blue, i], i);
    dither(pixels, 4);
    const colors = new Set<string>();
    for (let i = 0; i < pixels.length; i += 4) {
      assert.equal(pixels[i+3], i);
      colors.add(pixels.slice(i, i + 3).join(","));
    }
    return colors;
  }
  assert.deepEqual(block(85, 135, 200), new Set(["69,83,153", "132,149,221"]));
  assert.deepEqual(block(200, 110, 66), new Set(["144,63,66", "218,116,73"]));
});

test("桌面保留整幅群像，竖屏完整展示右侧人物并给标题留位置", () => {
  for (const [w, h] of [[720, 410], [960, 490], [1024, 900]]) {
    const box = frameRect(w, h, false);
    assert.equal(box.x + box.w, w);
    assert.ok(box.x >= 0 && box.y >= 0 && box.y + box.h <= h);
  }
  const phone = frameRect(390, 778, true);
  assert.equal(phone.x + phone.w, 390);
  assert.ok(phone.x + phone.w * .4 >= 0 && phone.h <= 778 * .71);
});

test("星光、萤火和落叶随时间移动且只画整数像素", () => {
  function positions(time: number) {
    const boxes: number[][] = [];
    drawParticles({
      canvas: { width: 720, height: 405 },
      fillRect: (...box: number[]) => boxes.push(box),
    } as unknown as CanvasRenderingContext2D, time);
    assert.ok(boxes.length > 0 && boxes.flat().every(Number.isInteger));
    return boxes;
  }
  assert.notDeepEqual(positions(1), positions(2));
});

test("三景的光影随时间变化，人物中心稳定，重复渲染同一时刻无色差", () => {
  const width = 320, height = 180;
  const box = frameRect(width, height, false);
  for (const scene of [0, 1, 2]) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set([80, 112, 178, 255], i);
    const light = prepareLighting(data, width, box, scene);
    dither(data, width);
    const base = data.slice();
    light(0);
    const start = data.slice();
    light(1.8);
    assert.ok(data.some((v, i) => v !== start[i]));
    for (let y = 85; y < 112; y++) {
      const i = (y * width + 216) * 4;
      assert.deepEqual(data.subarray(i, i + 128), base.subarray(i, i + 128));
    }
    light(0);
    assert.ok(data.every((v, i) => v === start[i]));
  }
});

test("飞鸟、流星和高光在横竖屏上均按整像素绘制", () => {
  for (const scene of [0, 1, 2]) {
    for (const box of [frameRect(736, 414, false), frameRect(390, 778, true)]) {
      const positions = (time: number) => {
        const boxes: number[][] = [];
        drawSceneAccents({
          fillRect: (...rect: number[]) => boxes.push(rect),
        } as unknown as CanvasRenderingContext2D, box, scene, time);
        assert.ok(boxes.length > 0);
        assert.ok(boxes.every(rect => rect.every(Number.isInteger) && rect[2] > 0 && rect[3] > 0));
        return boxes;
      };
      assert.notDeepEqual(positions(0), positions(1));
    }
  }
});

import { heroOffsets } from "../client/src/home/hero-depth";

test("首屏滚动可逆，近景快于远景，横竖屏位移只取整像素", () => {
  for (const portrait of [true, false]) {
    const offsets = (distance: number) => heroOffsets(distance, 360, portrait);
    const start = offsets(0);
    assert.ok(Object.values(start).every(v => v === 0));
    const mid = offsets(120);
    assert.ok(mid.sky > mid.town && mid.town > mid.ensemble && mid.ensemble > mid.cast);
    assert.ok(mid.cast > 0 && mid.leaves < 0);
    for (const distance of [1, 16, 80, 320, 10000]) {
      const frame = offsets(distance);
      assert.ok(Object.values(frame).every(Number.isInteger));
      assert.ok(frame.sky <= distance && frame.sky < 360);
    }
    assert.deepEqual(offsets(120), mid);
    assert.deepEqual(offsets(-20), start);
  }
});

test("森林在章节交界完全合拢，往返滚动对称，首屏和正文处无残留", () => {
  for (const progress of [-1, 0, 1, 2]) {
    const { veil, trees, near } = forestMotion(progress);
    assert.deepEqual([veil, trees, near], [0, 0, 0]);
  }
  const peak = forestMotion(0.53);
  assert.deepEqual([peak.veil, peak.trees, peak.near], [1, 1, 1]);
  for (const key of ["veil", "trees", "near"] as const) {
    let previous = 1;
    for (let i = 1; i <= 45; i++) {
      const left = forestMotion(0.53 - i / 100)[key];
      const right = forestMotion(0.53 + i / 100)[key];
      assert.ok(Math.abs(left - right) < 1e-10);
      assert.ok(left <= previous && left >= 0);
      previous = left;
    }
  }
});
