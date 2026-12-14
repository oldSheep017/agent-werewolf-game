import { join } from "node:path";
import type { Experience, Interaction } from "../shared/character-history";
import type { State } from "./engine";
import type { CharacterBook } from "./characters";
import { CharacterEngine } from "./character-engine";
import { FileExperienceStore } from "./character-engine/files";

export function createCharacterEngine(dir: string, book: CharacterBook) {
  return new CharacterEngine(() => book.read().people, new FileExperienceStore(join(dir, "experiences")));
}

// A seat id and a built-in character id can both look like "p5". Never fall back to the former.
function participants(s: State) {
  const map = new Map<string, string>();
  for (const player of s.players) {
    if (!player.personaId || !player.id || map.has(player.id)) return;
    map.set(player.id, player.personaId);
  }
  if (new Set(map.values()).size !== map.size) return;
  return map;
}

export function werewolfExperience(s: State): Experience | undefined {
  if (s.mode !== "model" || s.stage !== "finished" || !s.result || s.result === "aborted") return;
  const people = participants(s);
  if (!people) return;
  const observations: Interaction[] = [];
  for (const e of s.events) {
    if (e.audience !== "public" || e.type !== "votes") continue;
    const votes = (e.data as { votes?: Record<string, string | null> })?.votes;
    if (!votes) continue;
    const choices = Object.entries(votes).filter(([voter,target]) =>
      people.has(voter) && target && people.has(target) && target !== voter);
    for (const [voter, target] of choices) {
      observations.push({ owner: people.get(target!)!, peer: people.get(voter)!, event: e.id,
        kind: "opposed", description: "在一次公开放逐投票中，对方投了我。" });
      for (const [other, choice] of choices) {
        if (voter !== other && choice === target)
          observations.push({ owner: people.get(voter)!, peer: people.get(other)!, event: e.id,
            kind: "aligned", description: "在一次公开放逐投票中，我们投给了同一个人。" });
      }
    }
  }
  return { source: "werewolf", reference: s.id, date: s.createdAt, participants: [...people.values()], observations };
}

export function openingMemories(engine: CharacterEngine, s: State) {
  const people = participants(s);
  if (s.mode !== "model" || !people) return;
  const peers = [...people.values()];
  const rows = peers.map(id => {
    const context = engine.buildCharacterContext(id, peers);
    const notes = context.relationships.map(r => {
      const latest = context.memories.find(m => m.peer === r.peer);
      return { name: engine.getCharacter(r.peer).name, shared: r.shared,
        ...(latest ? { recollection: latest.description } : {}) };
    });
    return [id, notes.slice(0, 3)] as const;
  });
  return Object.fromEntries(rows.filter(([, notes]) => notes.length));
}
