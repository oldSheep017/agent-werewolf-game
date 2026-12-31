import type { VoiceBindings } from "./voices";
import type { Character } from "./characters";
import type { Experience } from "./character-history";
import type { AgentSpec } from "./agents";

export type LocalGame = {
  id: string; date: string; mode: string; round: number; result: string | null;
  size: number; frames: number; bytes: number; damaged: boolean; portraits: string[];
};
export type PortableModel = { agent: AgentSpec; base: string; enabled: boolean; builtin: boolean };
export type Package = {
  format: "moon-theatre.data"; version: 1; createdAt: string;
  voiceBindings?:VoiceBindings; people?: Character[]; history?: { id: string; entries: Experience[] }[];
  models?: PortableModel[]; removed?: string[];
  games?: { id: string; br: string; review?: string }[];
  images?: Record<string,string>;
  artwork?: Record<string,Record<string,string>>;
  browser?: unknown;
};
export type Summary = {
  revision: string; bytes: number; active: string | null;
  games: LocalGame[]; people: Character[]; models: PortableModel[];
  counts: { id: string; memories: number; relations: number; encounters: number }[];
  orphanCount: number; damaged: number; blocked: boolean;
};
export type Section = "people" | "history" | "models" | "games" | "browser";
export type Change = {
  action: "delete" | "forget" | "resetMemory" | "resetRelations" | "recalculate" |
    "clean" | "factory" | "clearModels" | "clearHistory" | "clearPeople" | "import";
  ids?: string[]; id?: string; peer?: string; reference?: string; source?: string; event?: number; kind?: string;
  bundle?: Package; sections?: Section[];
};
