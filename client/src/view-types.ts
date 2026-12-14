import type { view } from "../../server/engine";

export type View = ReturnType<typeof view> & {
  cursor: number;
  frameCount: number;
  running: boolean;
  inFlight: boolean;
  pending: boolean;
  error: string | null;
  liveId: string;
  chapters?: { key: string; label: string; cursor: number }[];
};

export type DraftUpdate = {liveId: string; draft: {playerId: string; kind: string; text: string; attempt: number; eventId?: number} | null};
