import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { portraits, type Expression } from "../client/src/portraits";

const sheets: Record<Expression, string> = {
  idle: "ensemble-v1", speaking: "speaking", night: "night",
};
mkdirSync("client/public/cast", { recursive: true });
for (const [expression, base] of Object.entries(sheets)) {
  const input = `assets/cast/${base}.png`;
  const png = readFileSync(input);
  const cell = png.readUInt32BE(16) / 4;
  if (cell * 3 !== png.readUInt32BE(20) || cell % 2 !== 0) {
    throw new Error(`Expected a 4 × 3 sheet with even tile dimensions: ${input}`);
  }
  // Inset each edge to avoid picking up neighboring tiles after resampling.
  for (const [i, slug] of [...portraits.values()].entries()) {
    const x = (i % 4) * cell + 4;
    const y = Math.floor(i / 4) * cell + 4;
    execFileSync("cwebp", ["-quiet", "-q", "88", "-crop", String(x), String(y),
      String(cell - 8), String(cell - 8), input, "-o", `client/public/cast/${slug}-${expression}.webp`]);
  }
}
