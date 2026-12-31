import assert from "node:assert/strict";
import { test } from "node:test";
import recordings from "../client/src/home/cast.json";
import { paintStars } from "../client/src/home/cast-depth";
import { foreground, scenery } from "../client/src/home/cast-environment";

test("星光避开中央面部区域", () => {
  for (const { slug } of recordings) {
    let drawn = 0;
    paintStars(
      {
        canvas: { width: 448, height: 448 },
        fillStyle: "",
        clearRect() {},
        fillRect(x, y, w, h) {
          assert.ok(x + w < 448 * 0.26 || x > 448 * 0.74);
          assert.ok(y >= 0 && y + h <= 448);
          drawn++;
        },
      },
      slug,
    );
    assert.ok(drawn > 0);
  }
});

test("十二人的环境和前景各异，时间推进且前景避开面部", (t) => {
  Object.defineProperty(globalThis, "Path2D", {
    value: class {},
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "Path2D");
  });
  function trace(draw: typeof foreground, slug: string, time: number) {
    const ops: unknown[] = [];
    let depth = 0;
    const brush = new Proxy(
      {},
      {
        get(_, key) {
          return (...args: number[]) => {
            if (key === "save") depth++;
            if (key === "restore") depth--;
            if (key === "translate" && depth === 1 && draw === foreground)
              assert.ok(args[0] < 125 || args[0] > 381, slug);
            if (key === "createRadialGradient") return { addColorStop() {} };
            ops.push([key, ...args]);
          };
        },
      },
    ) as CanvasRenderingContext2D;
    draw(brush, slug, time);
    assert.equal(depth, 0);
    return JSON.stringify(ops);
  }
  for (const draw of [foreground, scenery]) {
    const frames = new Set<string>();
    for (const { slug } of recordings) {
      const first = trace(draw, slug, 0);
      frames.add(first);
      assert.notEqual(first, trace(draw, slug, 1.23), slug);
    }
    assert.equal(frames.size, 12);
  }
});
