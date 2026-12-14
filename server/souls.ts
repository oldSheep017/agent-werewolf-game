import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Stable cast identifiers, never seat numbers or editable display names.
const sources = {
  p1: "sean", p2: "lindsay", p3: "hugh", p4: "luke", p5: "wendy", p6: "joey",
  p7: "jessie", p8: "susan", p9: "gavin", p10: "tracy", p11: "allen", p12: "bella",
};
const originals = new Map<string, string>();
const versions = new Map<string, string>();
const instructions = new Map<string, string>();
for (const [id, slug] of Object.entries(sources)) {
  const text = readFileSync(new URL(`./souls/${slug}/SOUL.md`, import.meta.url), "utf8").trim();
  const version = slug + "-" + createHash("sha256").update(text).digest("hex").slice(0, 12);
  originals.set(id, text);
  versions.set(id, version);
  instructions.set(version, text);
}

export const initialSoul = (id: string) => originals.get(id) ?? "";
export const trustedSoul = (version: string) => instructions.get(version);

// Only the shipped text may appear directly in a system message. Edited material
// travels as the current player's data, once, in the normal user message.
export function soulReference(id: string | undefined, soul: string | undefined) {
  if (!soul) return {};
  if (id && originals.get(id) === soul) return { soulVersion: versions.get(id) };
  return { personality: soul };
}
