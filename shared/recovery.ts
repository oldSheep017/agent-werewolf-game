export type RecoveryPlan = {
  id: string;
  liveId: string | null;
  frameCount: number;
  round: number;
  mode: "demo" | "model";
  seats: {
    id: string;
    name: string;
    seat: number;
    model: string;
    missing: boolean;
    failed?: boolean;
  }[];
  models: { id: string; label: string; modelId: string }[];
};
