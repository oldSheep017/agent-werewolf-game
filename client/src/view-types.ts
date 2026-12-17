import type { view } from "../../server/engine";

export type View = ReturnType<typeof view> & {
  stageCue?: number;
  cursor: number;
  frameCount: number;
  running: boolean;
  inFlight: boolean;
  pending: boolean;
  error: string | null;
  liveId: string;
  chapters?: { key: string; label: string; cursor: number }[];
};

export type DraftUpdate = {liveId: string; draft: import("../../server/session").SpeechDraft | null};
