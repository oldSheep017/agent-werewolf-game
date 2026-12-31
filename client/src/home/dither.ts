// One screen-locked 4×4 Bayer lattice. Reuse it for the artwork and the
// sprites, so their edges never turn into smooth, translucent gradients.
const bayer = [0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5];
export const threshold = (x: number, y: number) =>
  (bayer[(x & 3) + (y & 3) * 4] + .5) / 16;

const ink = [6, 9, 25], paper = [255, 241, 212];
const moon = [ink, [28, 36, 81], [69, 83, 153], [132, 149, 221], [199, 210, 249], paper];
const ember = [ink, [57, 32, 56], [144, 63, 66], [218, 116, 73], [255, 187, 113], paper];

export function toneAt(r: number, g: number, b: number, x: number, y: number) {
  const value = .32 * r + .50 * g + .18 * b;
  return Math.max(0, Math.min(5, (value - 10) / 47)) + threshold(x, y);
}

export function applyTone(data: Uint8ClampedArray, i: number, warm: boolean, tone: number) {
  const color = (warm ? ember : moon)[Math.max(0, Math.min(5, Math.floor(tone)))];
  data[i] = color[0];
  data[i+1] = color[1];
  data[i+2] = color[2];
}

export function dither(data: Uint8ClampedArray, width: number) {
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % width, y = Math.floor(i / (4 * width));
    const r = data[i], g = data[i+1], b = data[i+2];
    applyTone(data, i, r > b + 9, toneAt(r, g, b, x, y));
  }
}

// Fit the whole cast above the copy in portrait. Keep the upper row and
// the village in frame on wide screens instead of cropping top and bottom.
export function frameRect(width: number, height: number, portrait: boolean) {
  const ratio = 1672 / 941;
  const w = Math.round(portrait
    ? Math.min(width * 1.62, height * .71 * ratio)
    : Math.min(width, height * ratio));
  const h = Math.round(w / ratio);
  return { x: width - w, y: portrait ? 0 : Math.round((height - h) / 2), w, h };
}

// Apply readability shading before quantization so that even the fades
// at the edges are made entirely from the palette.
export function shade(ctx: CanvasRenderingContext2D, portrait: boolean, night: boolean, clean: boolean) {
  const { width, height } = ctx.canvas;
  const { x, y, h } = frameRect(width, height, portrait);
  function fade(x1: number, y1: number, x2: number, y2: number, strength: number) {
    const gradient = ctx.createLinearGradient(x1, y1, x2, y2);
    gradient.addColorStop(0, "rgba(6,9,25," + strength + ")");
    gradient.addColorStop(1, "rgba(6,9,25,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  if (x > 0) fade(x, 0, x + width * .17, 0, 1);
  if (y > 0) fade(0, y, 0, y + h * .065, 1);
  if (portrait || y > 0 || !clean) {
    fade(0, y + h, 0, y + h * (portrait ? .73 : .84), portrait || y > 0 ? 1 : .82);
  }
  if (!portrait && !clean) {
    fade(night ? 0 : width * .27, 0, width * .49, 0, night ? .34 : .66);
  }
}

const leaf = ["      +++", "   +++## ", "  +####  ", " ###++   ", " ++      "];
export function drawParticles(ctx: CanvasRenderingContext2D, seconds: number, travel = 0) {
  const { width, height } = ctx.canvas;
  for (let i = 0; i < 60; i++) {
    const phase = i * 2.71;
    const t = seconds * (.42 + (i % 5) / 8) + phase;
    const light = Math.sin(t);
    const star = i % 3 === 0;
    const x = Math.floor(width * (i * 37 % 101) / 101 + (star ? 0 : Math.sin(t / 3) * 14));
    const y = Math.floor(height * (i * 47 % 99) / 99 + (star ? 0 : Math.cos(t / 4) * 21));
    if (light < -.28) continue;
    ctx.fillStyle = star ? "#c7d2f9" : "#ffbb71";
    if (light > .78) {
      const radius = light > .98 ? 3 : 1;
      ctx.fillRect(x - radius, y, radius * 2 + 1, 1);
      ctx.fillRect(x, y - radius, 1, radius * 2 + 1);
    }
    ctx.fillStyle = light > .35 ? "#fff1d4" : star ? "#455399" : "#903f42";
    ctx.fillRect(x, y, 1, 1);
  }
  for (let i = 0; i < 6; i++) {
    const phase = (seconds / (15 + i) + i * .237) % 1;
    const x = Math.floor(width * (.13 + i * .17 - .18 * phase) + Math.sin(phase * 15) * 18 + travel * .24);
    const y = Math.floor((phase * (height + 12) + travel * (1 + i % 3 * .4) + height + 12) % (height + 12) - 6);
    const flip = Math.cos(phase * 21 + i);
    leaf.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) {
        if (row[dx] === " ") continue;
        ctx.fillStyle = row[dx] === "#" ? "#903f42" : "#da7449";
        ctx.fillRect(x + dx, y + Math.round((dy - 2) * flip), 1, 1);
      }
    });
  }
}
