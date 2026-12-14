import type { Character } from "../../shared/characters";
import type { Experience, History, Memory, Relationship } from "../../shared/character-history";

export interface ExperienceStore {
  list(): Iterable<Experience>;
  insert(value: Experience): boolean;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

// The engine only reads profiles. All scores are reproducible from observations.
export class CharacterEngine {
  constructor(private roster: () => readonly Character[], private store: ExperienceStore) {}

  getCharacter(id: string) {
    const profile = this.roster().find(c => c.id === id);
    if (!profile) throw new Error("人物不存在");
    return structuredClone(profile);
  }

  getSoul(id: string) { return this.getCharacter(id).soul; }

  recordExperience(input: Experience) {
    const { source, reference, date, participants, observations } = input;
    const members = new Set(participants);
    if (!source || !reference || !Number.isFinite(Date.parse(date)) ||
        members.size < 2 || members.size !== participants.length)
      throw new Error("经历来源或人物列表无效");
    for (const id of members) this.getCharacter(id);
    const seen = new Set<string>();
    const cleaned = observations.map(({ owner, peer, kind, event, description }) => {
      const key = JSON.stringify([owner, peer, kind, event]);
      if (!members.has(owner) || !members.has(peer) || owner === peer ||
          !["aligned", "opposed", "supported"].includes(kind) ||
          !Number.isSafeInteger(event) || event < 0 || seen.has(key) ||
          typeof description !== "string" || !description.trim() || description.length > 160)
        throw new Error("人物互动无效或重复");
      seen.add(key);
      return { owner, peer, kind, event, description };
    });
    return this.store.insert({ source, reference, date, participants: [...members], observations: cleaned });
  }

  history(id: string, peers?: readonly string[]): History {
    this.getCharacter(id);
    const allowed = peers && new Set(peers);
    const present = new Set(this.roster().map(p => p.id));
    const peerNames: Record<string,string> = {};
    const ledger = new Map<string, Relationship>();
    const memories: Memory[] = [];
    let encounters = 0;
    for (const entry of this.store.list()) {
      if (!(entry.owners ?? entry.participants).includes(id)) continue;
      const reset = entry.reset?.includes(id);
      encounters++;
      for (const peer of entry.participants) {
        if (peer === id || (allowed && !allowed.has(peer))) continue;
        if (!present.has(peer) && entry.peerNames?.[peer]) peerNames[peer] = entry.peerNames[peer];
        if (reset) continue;
        const rel = ledger.get(peer) ?? { peer, shared: 0, aligned: 0, opposed: 0, supported: 0,
          affinity: 0, trust: 50, vigilance: 0 };
        rel.shared++;
        ledger.set(peer, rel);
      }
      const counted = new Set<string>();
      for (const item of entry.observations) {
        if (item.owner !== id || (allowed && !allowed.has(item.peer))) continue;
        const { source, reference, date } = entry;
        memories.push({ ...item, source, reference, date });
        // Repeated interactions in one encounter count once per kind.
        const key = JSON.stringify([item.peer, item.kind]);
        if (reset || counted.has(key)) continue;
        counted.add(key);
        ledger.get(item.peer)![item.kind]++;
      }
    }
    const relationships = [...ledger.values()];
    for (const r of relationships) {
      r.affinity = clamp(r.shared * 2 + r.aligned * 2 + r.supported * 4);
      r.trust = clamp(50 + r.aligned + 3 * r.supported - r.opposed);
      r.vigilance = clamp(3 * r.opposed);
    }
    relationships.sort((a,b) => b.shared - a.shared || b.affinity - a.affinity || a.peer.localeCompare(b.peer));
    memories.sort((a,b) => Date.parse(b.date) - Date.parse(a.date) ||
      b.reference.localeCompare(a.reference) || b.event - a.event);
    return { characterId: id, encounters, relationships, memories, ...(Object.keys(peerNames).length ? { peerNames } : {}) };
  }

  getRelationships(id: string) { return this.history(id).relationships; }
  getMemories(id: string) { return this.history(id).memories; }

  buildCharacterContext(id: string, peers: readonly string[]) {
    const { relationships, memories } = this.history(id, peers);
    return { character: this.getCharacter(id), relationships, memories };
  }
}
