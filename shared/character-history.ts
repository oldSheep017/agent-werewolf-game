// Directed observations. Only a trusted activity adapter may create these.
export type Interaction = {
  owner: string;
  peer: string;
  kind: "aligned" | "opposed" | "supported";
  event: number;
  description: string;
};
export type Experience = {
  source: string;
  reference: string;
  date: string;
  participants: string[];
  owners?: string[];
  reset?: string[];
  peerNames?: Record<string, string>;
  observations: Interaction[];
};
export type Memory = Interaction & Pick<Experience, "source" | "reference" | "date">;
export type Relationship = {
  peer: string;
  shared: number;
  aligned: number;
  opposed: number;
  supported: number;
  affinity: number;
  trust: number;
  vigilance: number;
};
export type History = {
  peerNames?: Record<string, string>;
  characterId: string;
  encounters: number;
  relationships: Relationship[];
  memories: Memory[];
};
