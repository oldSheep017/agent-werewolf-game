import { dither, threshold } from "./dither";

type Ctx = CanvasRenderingContext2D;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

// The seam travels from the viewport floor to the lower edge of the header.
export function forestMotion(progress: number) {
  const t = clamp(progress);
  const distance = Math.abs(t - 0.53);
  return {
    veil: smooth((0.43 - distance) / 0.37),
    trees: smooth((0.44 - distance) / 0.42),
    near: smooth((0.41 - distance) / 0.4),
    drift: t - 0.53,
  };
}

function layer(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext("2d", { willReadFrequently: true })!;
}

// A seeded silhouette stays identical going forward and back.
function noise(seed: number) {
  let s = seed;
  return () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296;
}

function palette(c: Ctx) {
  const { width: w, height: h } = c.canvas;
  const frame = c.getImageData(0, 0, w, h);
  dither(frame.data, w);
  for (let i = 3; i < frame.data.length; i += 4)
    frame.data[i] = frame.data[i] >= 128 ? 255 : 0;
  c.putImageData(frame, 0, 0);
}

function poly(c: Ctx, points: number[]) {
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  c.fill();
}

function pine(
  c: Ctx,
  x: number,
  y: number,
  size: number,
  random: () => number,
  breadth = size,
) {
  const lean = (random() - 0.5) * breadth * 0.09;
  poly(c, [x + lean, y - size, x - breadth * 0.021, y, x + breadth * 0.021, y]);
  for (let j = 1; j <= 15; j++) {
    const v = j / 18,
      top = y - size * (1 - v),
      center = x + lean * (1 - v);
    for (const side of [-1, 1]) {
      const reach =
        side * breadth * (0.024 + 0.22 * v) * (0.65 + random() * 0.48);
      const points = [
        center,
        top - size * 0.12,
        center + reach * 0.5,
        top - size * 0.025,
        center + reach,
        top + size * 0.035,
      ];
      for (let k = 8; k >= 0; k--) {
        points.push(
          center + (reach * k) / 10,
          top + size * (0.012 + random() * 0.052),
        );
      }
      poly(c, points);
    }
  }
}

function glow(c: Ctx, x: number, y: number, r: number, color: string) {
  const halo = c.createRadialGradient(x, y, 0, x, y, r);
  halo.addColorStop(0, color);
  halo.addColorStop(1, "transparent");
  c.fillStyle = halo;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

function valley(w: number, h: number) {
  const c = layer(w, h),
    r = noise(8632),
    u = Math.min(w, h),
    cx = w / 2,
    cy = h * 0.31;
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#080e2d");
  sky.addColorStop(0.56, "#849ce0");
  sky.addColorStop(1, "#182046");
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  glow(c, cx, cy, u * 0.41, "#a6bcff");
  for (let i = 0; i < w * 0.35; i++) {
    const x = Math.floor(r() * w),
      y = Math.floor(r() * h * 0.45);
    c.fillStyle = i % 3 ? "#738ace" : "#fff3ce";
    c.fillRect(x, y, 1, 1);
    if (i % 17 === 0) {
      c.fillRect(x - 2, y, 5, 1);
      c.fillRect(x, y - 2, 1, 5);
    }
  }
  c.fillStyle = "#fff8de";
  c.beginPath();
  c.arc(cx, cy, u * 0.117, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < 45; i++) {
    const x = cx + (r() - 0.5) * u * 0.18,
      y = cy + (r() - 0.5) * u * 0.18;
    if (Math.hypot(x - cx, y - cy) > u * 0.093) continue;
    c.fillStyle = "#b4c5ec66";
    c.beginPath();
    c.arc(x, y, r() * u * 0.024, 0, Math.PI * 2);
    c.fill();
  }
  for (let i = 0; i < 55; i++) {
    const x = r() * w,
      y = (0.19 + r() * 0.3) * h;
    c.fillStyle = "#6478af40";
    c.beginPath();
    c.ellipse(
      x,
      y,
      u * (0.035 + r() * 0.19),
      r() * u * 0.009,
      -0.05,
      0,
      Math.PI * 2,
    );
    c.fill();
  }
  for (let j = 0; j < 4; j++) {
    c.fillStyle = ["#556cb3", "#3d5089", "#26355f", "#111934"][j];
    for (let x = 0; x < w; x++) {
      const y =
        h * (0.535 + j * 0.079 - 0.29 * Math.abs(x / w - 0.5)) +
        u *
          (Math.sin(x * 0.031 + j * 4) * 0.035 +
            Math.sin(x * 0.072 + j) * 0.013 +
            r() * 0.012);
      c.fillRect(x, Math.floor(y), 1, h);
      if (j > 0 && x % 4 === 0) pine(c, x, y + 3, u * (0.025 + r() * 0.09), r);
    }
  }
  // A winding trail of warm reflected light leads to the bell tower.
  for (let y = Math.floor(h * 0.69); y < h; y++) {
    const v = (y / h - 0.69) / 0.31;
    const x = cx + u * Math.sin(v * 8) * v * 0.14;
    c.fillStyle = "#425388";
    c.fillRect(x - u * (0.02 + v * v * 0.26), y, u * (0.04 + v * v * 0.52), 1);
    c.fillStyle = r() > 0.8 ? "#b58065" : "#7285b9";
    c.fillRect(
      x + (r() - 0.55) * v * v * u * 0.34,
      y,
      1 + r() * u * v * 0.07,
      1,
    );
  }
  for (let i = -5; i <= 5; i++) {
    const x = Math.round(cx + i * u * 0.039),
      y = Math.round(h * 0.682 + r() * 5);
    const a = u * (i === 0 ? 0.038 : 0.024),
      b = i === 0 ? u * 0.096 : a * (0.6 + r());
    c.fillStyle = "#111631";
    c.fillRect(x - a * 0.8, y - b, a * 1.6, b + 4);
    poly(c, [x - a, y - b, x, y - b - a * (i === 0 ? 2.4 : 1), x + a, y - b]);
    glow(c, x, y - b * 0.75, a * 1.5, "#ff843890");
    c.fillStyle = "#ffcd83";
    c.fillRect(x - 1, y - b * 0.75, 2, i === 0 ? 5 : 2);
    c.fillRect(x + 3, y - b * 0.75, 1, 2);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 26; i++) {
      const v = r(),
        x = cx + side * (u * 0.19 + v * w * 0.42);
      c.fillStyle = i < 15 ? "#182148" : "#080b1e";
      pine(c, x, h * (0.75 + v * 0.32), h * (0.15 + r() * 0.25 + v * 0.27), r);
    }
  }
  palette(c);
  return c.canvas;
}

// Each wing has a solid trunk, irregular boughs and needles at the inner edge.
function wing(w: number, h: number, seed: number, near: boolean) {
  const c = layer(w, h),
    r = noise(seed);
  c.fillStyle = near ? "#050818" : "#141d40";
  if (!near) {
    // Keep the moon and tower visible when the viewport is tall.
    for (let i = 0; i < 14; i++) {
      const x = r() * w * 0.66,
        size = h * (0.58 + r() * 0.68);
      pine(c, x, h * 1.14, size, r, Math.min(size, w * 1.25));
    }
  } else {
    poly(c, [
      0,
      0,
      w * 0.35,
      0,
      w * 0.25,
      h * 0.31,
      w * 0.29,
      h * 0.68,
      w * 0.41,
      h * 0.92,
      w * 0.78,
      h,
      0,
      h,
    ]);
    function branch(
      x: number,
      y: number,
      len: number,
      angle: number,
      depth: number,
    ) {
      const ex = x + Math.cos(angle) * len,
        ey = y + Math.sin(angle) * len;
      c.lineWidth = Math.max(1, len * depth * 0.028);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(ex, ey);
      c.stroke();
      if (depth > 1) {
        branch(ex, ey, len * 0.68, angle + 0.34 + r() * 0.27, depth - 1);
        branch(ex, ey, len * 0.76, angle - 0.45 + r() * 0.26, depth - 1);
      } else {
        for (let i = 0; i < 12; i++)
          c.fillRect(
            ex + (r() - 0.5) * len * 2,
            ey + (r() - 0.5) * len,
            1 + r() * len * 0.52,
            1 + r() * 3,
          );
      }
    }
    c.strokeStyle = "#050818";
    for (let j = 0; j < 7; j++)
      branch(
        w * 0.15,
        h * (0.03 + j * 0.047),
        w * (0.13 + r() * 0.15),
        -0.7 + r() * 0.58,
        5,
      );
    const lx = Math.floor(w * 0.48),
      ly = Math.floor(h * (seed === 1474 ? 0.39 : 0.32));
    const a = Math.max(2, Math.round(Math.min(w, h) / 42));
    c.fillRect(lx, 0, 1, ly);
    c.fillStyle = "#ee974b";
    c.fillRect(lx - a, ly, a * 2, a * 3);
    c.fillStyle = "#fff1bd";
    c.fillRect(lx - a + 1, ly + 1, 2 * a - 2, a * 2);
    c.fillStyle = "#060919";
    poly(c, [lx - a * 1.6, ly, lx, ly - a, lx + a * 1.6, ly]);
    c.fillRect(lx - a - 1, ly + a * 3, a * 2 + 2, 2);
    c.fillRect(lx, ly, 1, a * 3);
    c.fillStyle = "#da7449";
    c.fillRect(lx, ly + a * 3 + 2, 1, a);
    c.fillStyle = "#060919";
    for (let i = 0; i < 7; i++)
      pine(c, r() * w * 0.66, h * 1.13, h * (0.22 + r() * 0.47), r, w * 0.58);
  }
  palette(c);
  return c.canvas;
}

export function forestRenderer(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas,
    side = Math.ceil(w * 0.51);
  const view = valley(w, h);
  const wings = [
    wing(side, h, 147, false),
    wing(side, h, 317, false),
    wing(side, h, 1474, true),
    wing(side, h, 248, true),
  ];
  const mask = layer(w, h);
  const pixels = mask.createImageData(w, h);
  const closing = new Float32Array(w * h),
    opening = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const edge = (Math.min(x, w - x) / w) * 2;
      const wave =
        Math.sin(y * 0.043) * 0.032 +
        Math.sin(y * 0.14) * 0.016 +
        Math.sin(y * 0.29 + x * 0.08) * 0.015;
      // Cover the incoming chapter from below, then uncover it from below.
      const grain = Math.max(0, 0.16 * threshold(x, y) + wave);
      const sides = 0.66 * edge + grain + 0.08;
      closing[y * w + x] = clamp(
        Math.min(sides, 1.12 * (1 - y / h) + grain * 0.55),
      );
      opening[y * w + x] = clamp(
        Math.min(sides, (1.12 * y) / h + grain * 0.55),
      );
    }
  return (progress: number) => {
    const { veil, trees, near, drift } = forestMotion(progress);
    c.clearRect(0, 0, w, h);
    if (veil > 0) {
      c.drawImage(view, 0, 0);
      if (veil < 1) {
        const ranks = drift < 0 ? closing : opening;
        for (let i = 0; i < ranks.length; i++)
          pixels.data[i * 4 + 3] = ranks[i] < veil ? 255 : 0;
        mask.putImageData(pixels, 0, 0);
        c.globalCompositeOperation = "destination-in";
        c.drawImage(mask.canvas, 0, 0);
        c.globalCompositeOperation = "source-over";
      }
    }
    for (const i of [0, 1, 2, 3]) {
      const right = i % 2 === 1;
      const inset = Math.round(side * ((i < 2 ? trees : near) * 0.97 - 1));
      c.save();
      if (right) {
        c.translate(w, 0);
        c.scale(-1, 1);
      }
      c.drawImage(wings[i], inset, 0);
      c.restore();
    }
    if (veil > 0.12) {
      for (let i = 0; i < 42; i++) {
        const x = Math.round(
          w * (0.04 + (0.92 * ((i * 37) % 43)) / 43) +
            Math.sin(i * 13 + drift * 7) * 6,
        );
        const y = Math.round(
          h * (0.44 + (0.5 * ((i * 17) % 43)) / 43 - drift * 0.42),
        );
        if (threshold(i, i >> 2) > veil) continue;
        c.fillStyle = i % 4 ? "#ffbb71" : "#fff1d4";
        c.fillRect(x, y, 1, 1);
        if (i % 9 === 0) {
          c.fillRect(x - 1, y, 3, 1);
          c.fillRect(x, y - 1, 1, 3);
        }
      }
    }
  };
}
