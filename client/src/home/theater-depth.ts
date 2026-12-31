import { dither, threshold } from "./dither";

// Positions in units of illustration width. Increase the table scale around
// its centre so its rim always covers the original rim in night.webp.
export function theaterDepth(top: number, height: number, viewport: number) {
  const t = Math.min(1, Math.max(0, (viewport - top) / (viewport + height)));
  return {
    village: 0.05 + 0.105 * t,
    tableScale: 1 + 0.18 * t,
    tableLift: 0.012 * t,
    seer: 0.6 - 0.13 * t,
    wolf: 0.69 - 0.225 * t,
    spread: 0.06 + 0.093 * t,
    t,
  };
}

// Time the reveal to the visible illustration, after the forest opens.
export function moonlightProgress(
  top: number,
  height: number,
  viewport: number,
) {
  return Math.max(
    0,
    Math.min(1, (viewport * 0.265 - top) / (viewport * 0.25 + height * 0.24)),
  );
}

// The moon in night.webp is at (1403, 89). The wave follows its parallax.
// Bayer thresholds break the expanding edge into discrete flecks of original color.
export function dissolveMoonlight(
  frame: ImageData,
  village: number,
  reveal: number,
) {
  const { width: w, height: h, data } = frame;
  const radius = reveal * 1.24;
  for (let y = 0; y < h; y++) {
    const dy = y / w - village - 0.05;
    for (let x = 0; x < w; x++) {
      const dx = x / w - 0.791;
      const edge = radius - 0.19 * threshold(x, y);
      if (edge > 0 && dx * dx + dy * dy < edge * edge)
        data[(y * w + x) * 4 + 3] = 0;
    }
  }
}

export function paintTheater(
  ctx: CanvasRenderingContext2D,
  stage: HTMLImageElement,
  cards: HTMLImageElement[],
  depth: ReturnType<typeof theaterDepth>,
  grain: CanvasRenderingContext2D,
  reveal: number,
) {
  const { width: w, height: h } = ctx.canvas;
  const { village, tableScale, tableLift, seer, wolf, spread, t } = depth;
  ctx.save();
  ctx.setTransform(w, 0, 0, w, 0, 0);
  ctx.fillStyle = "#060919";
  ctx.fillRect(0, 0, 1, 1);
  ctx.drawImage(stage, 0, village, 1, 0.5);

  // Trace the upper ellipse and apron in the source illustration's coordinates.
  ctx.save();
  ctx.translate(0.496, village + 0.263 - tableLift);
  ctx.scale(tableScale / 1774, tableScale / 1774);
  ctx.translate(-880, -467);
  ctx.beginPath();
  ctx.ellipse(880, 467, 610, 197, 0, Math.PI, 2 * Math.PI);
  ctx.lineTo(1489, 887);
  ctx.lineTo(270, 887);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(stage, 0, 0);
  ctx.restore();

  // Taper the lower edge of the stage before drawing the foreground cards.
  const shade = ctx.createLinearGradient(0, village + 0.32, 0, village + 0.5);
  shade.addColorStop(0, "rgba(6,9,25,0)");
  shade.addColorStop(1, "#060919");
  ctx.fillStyle = shade;
  ctx.fillRect(0, village + 0.32, 1, 0.45);
  function card(image: HTMLImageElement, x: number, y: number, angle: number) {
    if (!image.naturalWidth) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = "#060919";
    ctx.fillRect(-0.086, -0.125, 0.172, 0.25);
    ctx.fillStyle = "#ffcc87";
    ctx.fillRect(-0.08, -0.118, 0.16, 0.236);
    ctx.drawImage(image, -0.076, -0.114, 0.152, 0.228);
    ctx.restore();
  }
  card(cards[0], 0.311 - spread * 0.5, seer, -0.15 - spread);
  card(cards[1], 0.311 + spread * 0.5, wolf, 0.06 + spread);
  ctx.restore();

  // Keep the ink layer on a smaller grid. Original pixels never pass
  // through that grid, even at the moving edge of the dissolve.
  if (reveal < 1) {
    const { width, height } = grain.canvas;
    grain.drawImage(ctx.canvas, 0, 0, width, height);
    const frame = grain.getImageData(0, 0, width, height);
    dither(frame.data, width);
    dissolveMoonlight(frame, village, reveal);
    grain.putImageData(frame, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(grain.canvas, 0, 0, w, h);
    ctx.restore();
  }
  ctx.save();
  const side = ctx.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, "#060919");
  side.addColorStop(0.08, "rgba(6,9,25,0)");
  side.addColorStop(0.85, "rgba(6,9,25,0)");
  side.addColorStop(1, "#060919");
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, w, h);
  const top = ctx.createLinearGradient(
    0,
    village * w,
    0,
    (village + 0.036) * w,
  );
  top.addColorStop(0, "#060919");
  top.addColorStop(1, "rgba(6,9,25,0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const dot = Math.max(1, Math.round(w / 460));
  for (let i = 0; i < 44; i++) {
    const x = Math.round(
      w * (0.04 + (0.91 * ((i * 31) % 47)) / 47 + 0.018 * Math.sin(i + 5 * t)),
    );
    const y = Math.round(
      h * (0.27 + (0.69 * ((i * 13) % 47)) / 47 - t * (0.12 + 0.06 * (i % 3))),
    );
    if (y < 0.045 * h) continue;
    ctx.fillStyle = i % 3 ? "#ffbb71" : "#c7d2f9";
    const r = i % 7 === 0 ? 2 * dot : 0;
    ctx.fillRect(x - r, y, 2 * r + dot, dot);
    ctx.fillRect(x, y - r, dot, 2 * r + dot);
  }
}
