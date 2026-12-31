import type { Role } from "./boards";

export type BattleSeat = {
  model: string;
  version: "P0.1.4" | "P0.1.3" | "P0.1.2" | "P0.1.1" | "P1.4-R3" | "P1.4" | "P1.3" | "P1.2" | "P1.1" | "P1" | "未标记" | "混合";
  role: Role;
  board: string;
  day: string;
  won: boolean;
  votes: number;
  hits: number;
  reviewedHits?: number;
  flaggedHits?: number;
  reads: number;
  aligned: number;
  days: number;
  misexiles: number;
  repeats: number;
  comparisons: number;
  checks?: { accepted: number; facts: boolean; cover: boolean; format: boolean };
};

export const isPack = (role: Role) => role === "wolf" || role === "wolfKing";

// Missing components have no weight. Average per seat so long games don't dominate scores.
export function battleScore(row: BattleSeat) {
  let weight = 50;
  let points = row.won ? 50 : 0;
  function include(value: number, count: number, share: number) {
    if (!count) return;
    points += (share * value) / count;
    weight += share;
  }
  if (isPack(row.role)) include(row.misexiles, row.days, 50);
  else {
    include(row.hits, row.votes, 30);
    include(row.aligned, row.reads, 20);
  }
  return (100 * points) / weight;
}

export type Dimension = "model" | "role" | "board";
export function rankBattles(rows: BattleSeat[], dimension: Dimension) {
  const groups = new Map<string, BattleSeat[]>();
  for (const row of rows) {
    const key = row[dimension];
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return [...groups]
    .map(([key, seats]) => {
      const sum = (fn: (s: BattleSeat) => number) =>
        seats.reduce((n, s) => n + fn(s), 0);
      return {
        key,
        seats: seats.length,
        wins: sum((s) => Number(s.won)),
        score: sum(battleScore) / seats.length,
        votes: sum((s) => s.votes),
        hits: sum((s) => s.hits),
        reviewedHits: sum((s) => s.reviewedHits ?? 0),
        flaggedHits: sum((s) => s.flaggedHits ?? 0),
        reads: sum((s) => s.reads),
        aligned: sum((s) => s.aligned),
        days: sum((s) => s.days),
        misexiles: sum((s) => s.misexiles),
        comparisons: sum((s) => s.comparisons),
        repeats: sum((s) => s.repeats),
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score || b.seats - a.seats || a.key.localeCompare(b.key)
    );
}

export const scenarios = {
  "6": "6 人标准",
  "9": "9 人标准",
  "12": "12 人标准",
  wolfKing: "12 人白狼王",
};
export type Scenario = keyof typeof scenarios;
export type Trial = {
  wins: number;
  losses: number;
  draws: number;
  aborted: number;
  changes: number;
  rounds: number;
  hits: number;
  votes: number;
};
export type Experiment = {
  scenario: Scenario;
  camp: "good" | "wolves";
  pairs: number;
  seed: number;
  baseline: Trial;
  variant: Trial;
};
