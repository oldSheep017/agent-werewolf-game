import { applyTone, frameRect, threshold, toneAt } from "./dither";

type Rect = ReturnType<typeof frameRect>;
const tau = Math.PI * 2;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Coordinates are relative to the original illustration, including on a
// cropped phone screen. The masks leave the faces and silhouettes intact.
export function prepareLighting(
  pixels: Uint8ClampedArray, width: number, box: Rect, scene: number,
) {
  const count = pixels.length / 4;
  const offset = new Uint32Array(count);
  const tone = new Float32Array(count);
  const weight = new Float32Array(count);
  const band = new Uint16Array(count);
  const warm = new Uint8Array(count);
  const light = new Float32Array(256 * 4);
  let n = 0;
  const [mx, my] = scene === 0 ? [.553, .16] : [.721, .173];

  for (let y = box.y; y < box.y + box.h; y++) {
    const v = (y - box.y) / box.h;
    const right = scene === 0 ? .57 - v * .5 : .44 - v * .16;
    const ripple = 14 * Math.sin(42*v) + 6 * Math.sin(101*v) + 3 * Math.sin(235*v);
    for (let x = Math.max(0, box.x); x < width; x++) {
      const u = (x - box.x) / box.w;
      const i = (y * width + x) * 4;
      const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
      const amber = r > b + 9;
      let strength = 0, channel = 0;
      if (scene !== 2 && u < .39 && v > .53 && amber && r > 85) {
        // Warm windows in a single house flicker together.
        channel = 512 + ((Math.floor(u*75) * 19 + Math.floor(v*44) * 37) & 255);
        strength = clamp((r - 85) / 75) * clamp((v - .53) * 6);
      } else if (scene === 1 && u > .58 && v > .66) {
        const dx = (u - .69) * 1.78, dy = v - .838;
        const radius = Math.sqrt(dx*dx + dy*dy);
        strength = clamp((.143 - radius) * 22);
        channel = 768 + Math.floor(radius * 1250) % 256;
      } else if (scene !== 2 && v < .42 && Math.abs(u - mx) < .18) {
        const dx = (u - mx) * 1.78, dy = v - my;
        const distance = Math.sqrt(dx*dx + dy*dy);
        strength = clamp((.30 - distance)*9) * clamp((b - 47)/90);
        channel = 256 + (Math.floor(690*v + 95*u + ripple) & 255);
      }
      if (strength === 0 && u < right && !amber) {
        strength = clamp((right - u)*20) * clamp((.82-v)*8) * clamp((b-23)/65);
        channel = scene === 2
          ? Math.floor(370*u + 170*v) & 255
          : Math.floor(630*v + 115*u + ripple) & 255;
      }
      if (!strength) continue;
      offset[n] = i;
      warm[n] = Number(amber);
      tone[n] = toneAt(r, g, b, x, y);
      weight[n] = strength;
      band[n++] = channel;
    }
  }

  // Compute waves once per band, then adjust only the lit pixels using
  // their original tone and Bayer threshold. Frames never accumulate error.
  return (seconds: number) => {
    for (let k = 0; k < 256; k++) {
      const a = k / 256 * tau;
      const cloud = .5 + .24 * Math.sin(a - seconds * .53)
        + .17 * Math.sin(3*a - seconds * 1.08) + .09 * Math.cos(7*a - seconds * 2);
      light[k] = scene === 2
        ? .82 * Math.pow(.5 + .5 * Math.sin(3*a + Math.sin(seconds * .83)), 7) - .13
        : cloud * cloud * 1.12 - .18;
      light[256+k] = .22 + .29 * Math.sin(seconds * 1.54) - cloud * cloud * 1.28;
      light[512+k] = .57 * Math.sin(a + seconds * 2.4) + .33 * Math.cos(7*a - seconds * 4.6);
      light[768+k] = .65 * Math.cos(a - seconds * 2.9) + .32 * Math.sin(seconds * 1.7);
    }
    for (let j = 0; j < n; j++) {
      applyTone(pixels, offset[j], !!warm[j], tone[j] + weight[j] * light[band[j]]);
    }
  };
}

// A small flock glides and beats its wings across the clear part of the sky.
function flock(ctx: CanvasRenderingContext2D, box: Rect, scene: number, seconds: number) {
  const pass = (seconds + 1.8) % 13;
  if (pass > 7) return;
  const scale = Math.max(1, Math.round(box.w / 820));
  ctx.fillStyle = "#060919";
  for (let i = 0; i < 5; i++) {
    const t = pass - i * .33;
    if (t < 0 || t > 5.5) continue;
    const u = (scene === 0 ? .583 : scene === 1 ? .35 : .42) - .065*t;
    const v = (scene === 1 ? .17 : .085) + Math.sin(i*9)*.035 + .013*Math.sin(2*t+i) - t*.006;
    const x = Math.round(box.x + box.w*u), y = Math.round(box.y + box.h*v);
    const size = Math.round((i % 2 ? 5 : 7) * Math.min(1, t*2, 5.5-t));
    if (!size) continue;
    const wing = Math.sin(10*t + 2*i) * clamp(1.5 + 2*Math.sin(t*3+i));
    ctx.fillRect(x-2*scale, y, 4*scale, scale*2);
    for (let j = 1; j <= size; j++) {
      const progress = j / size;
      const lift = Math.round((Math.sin(progress*Math.PI) * 1.7 + progress*wing*3) * size/6);
      const thickness = j <= size/2 ? 2*scale : scale;
      ctx.fillRect(x-j*scale, y-lift*scale, scale, thickness);
      ctx.fillRect(x+j*scale, y-lift*scale, scale, thickness);
    }
  }
}

export function drawSceneAccents(ctx: CanvasRenderingContext2D, box: Rect, scene: number, seconds: number, castDelta = 0) {
  flock(ctx, box, scene, seconds);
  if (scene !== 2) {
    const t = (seconds + .28) % 8;
    if (t < 1.25) {
      const x = Math.round(box.x + box.w * (.405 - .23*t));
      const y = Math.round(box.y + box.h * (.018 + .17*t));
      const tail = Math.round(box.w*.102);
      const intensity = Math.sin(t*Math.PI/1.25);
      for (let j = 0; j < tail; j++) {
        const py = y - Math.round(j*.418);
        if (py < box.y || threshold(x+j, py) > (1-j/tail)*intensity) continue;
        ctx.fillStyle = j < 6 ? "#fff1d4" : "#8495dd";
        ctx.fillRect(x+j, py, 1, 1);
      }
      if (intensity > .55) {
        ctx.fillStyle = "#fff1d4";
        ctx.fillRect(x-2,y,5,1);
        ctx.fillRect(x,y-2,1,5);
      }
    }
  }
  // Reflections on the card's gilt edge, the crystal and the hunter's clasp.
  const [u, v] = [[.51,.796],[.67,.792],[.818,.742]][scene];
  const radius = Math.round(7 * Math.max(0, Math.cos(seconds * 1.8 - 1.8)) ** 10);
  if (radius > 0) {
    const x = Math.round(box.x + u*box.w), y = Math.round(box.y + v*box.h) + castDelta;
    ctx.fillStyle = "#fff1d4";
    ctx.fillRect(x-radius, y, 2*radius+1, 1);
    ctx.fillRect(x, y-radius, 1, 2*radius+1);
    if (radius > 4) ctx.fillRect(x-1,y-1,3,3);
  }
}
