import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { IDENTITY_ORDER } from "../client/src/IdentityCards";

for (const [index, role] of IDENTITY_ORDER.entries()) {
  if (role === "fool") {
    execFileSync("cwebp", ["-quiet", "-q", "92", "-resize", "504", "756",
      "assets/cast/role-fool.png", "-o", "client/public/cards/fool.webp"]);
    continue;
  }
  const sheet = `assets/cast/roles-${1 + Math.floor(index / 4)}.png`;
  const png = readFileSync(sheet);
  if (png.readUInt32BE(16) !== 1024 || png.readUInt32BE(20) !== 1536)
    throw new Error(`Expected a 1024 × 1536 role sheet: ${sheet}`);
  // Inset the cut lines and retain the same 2:3 ratio as the seat badge.
  const x = (index % 2) * 512 + 4;
  const y = (Math.floor(index / 2) % 2) * 768 + 6;
  execFileSync("cwebp", ["-quiet", "-q", "92", "-crop", String(x), String(y),
    "504", "756", sheet, "-o", `client/public/cards/${role}.webp`]);
}
