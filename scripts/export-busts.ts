import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { portraits } from "../client/src/portraits";

// Each 2 × 2 sheet has a different transparent gutter and shoulder baseline.
const speaking = [
  { upperEnd: 602, lowerStart: 628, lowerEnd: 1232 },
  { upperEnd: 597, lowerStart: 620, lowerEnd: 1224 },
  { upperEnd: 586, lowerStart: 614, lowerEnd: 1218 },
];
const idle = [
  { upperEnd: 600, lowerStart: 624, lowerEnd: 1231 },
  { upperEnd: 597, lowerStart: 616, lowerEnd: 1226 },
  { upperEnd: 584, lowerStart: 610, lowerEnd: 1216 },
];
const slugs = [...portraits.values()];
mkdirSync("client/public/cast", { recursive: true });
for (const [prefix, sheets] of [["", speaking], ["idle-", idle]] as const) {
  for (const [index, sheet] of sheets.entries()) {
    const input = `assets/cast/${prefix}busts-${index + 1}.png`;
    const png = readFileSync(input);
    if (png.readUInt32BE(16) !== 1254 || png.readUInt32BE(20) !== 1254) {
      throw new Error(`Check crop coordinates for ${input}`);
    }
    for (let tile = 0; tile < 4; tile++) {
      const slug = slugs[index * 4 + tile];
      const x = tile % 2 === 0 ? 0 : 626;
      const y = tile < 2 ? 0 : sheet.lowerStart;
      const height = (tile < 2 ? sheet.upperEnd : sheet.lowerEnd) - y;
      execFileSync("cwebp", ["-quiet", "-q", "90", "-crop", String(x), String(y),
        "628", String(height), input, "-o", `client/public/cast/${slug}-${prefix}bust.webp`]);
    }
  }
}
