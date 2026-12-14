import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { CharacterBook } from "../server/characters";
import { createCharacterEngine, werewolfExperience } from "../server/werewolf-characters";
import type { State } from "../server/engine";

const dir = resolve("data");
const engine = createCharacterEngine(dir, new CharacterBook(dir));
const write = process.argv.includes("--apply");
const totals = { eligible: 0, added: 0, skipped: 0, invalid: 0 };
for (const name of readdirSync(dir).filter(name => /^[a-f0-9-]{36}\.json$/.test(name))) {
  try {
    const archive = JSON.parse(readFileSync(join(dir, name), "utf8"));
    const state: State = archive.frames.at(-1);
    if (archive.schemaVersion !== 1 || !state || name !== state.id + ".json") {
      totals.invalid++; continue;
    }
    const entry = werewolfExperience(state);
    if (!entry) { totals.skipped++; continue; }
    for (const id of entry.participants) engine.getCharacter(id);
    totals.eligible++;
    if (write && engine.recordExperience(entry)) totals.added++;
  } catch { totals.invalid++; }
}
console.log(write ? "本机经历补录" : "仅预览", totals);
