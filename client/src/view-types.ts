import type { view } from "../../server/engine";

export type View = ReturnType<typeof view> & {
  stageCue?: number;
  cursor: number;
  frameCount: number;
  running: boolean;
  inFlight: boolean;
  requiresRecovery?: boolean;
  retryingRequest?: boolean;
  retryingTimeout?: boolean;
  pending: boolean;
  error: string | null;
  liveId: string;
  chapters?: { key: string; label: string; cursor: number }[];
};

export type DraftUpdate = {host?: import("../../shared/night-host").HostCue; liveId: string; draft: import("../../server/session").SpeechDraft | null};
