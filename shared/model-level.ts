import { battleScore, type BattleSeat } from "./competition";

export const focusNames = {
  cover: "狼队保密",
  facts: "规则与事实",
  format: "行动格式",
  vote: "投票核对",
  read: "好人推理",
  pack: "狼队配合",
  reply: "减少复读",
  basics: "核实依据",
  counter: "反向推演",
};
export type Focus = keyof typeof focusNames;
export type ModelPlan = { model: string; focus: Focus[] };
export type ModelLevel = ModelPlan & {
  games: number;
  score: number;
  level: "观察中" | "基础" | "常规" | "进阶";
  reasons: string[];
};

// One score per model per game. Counts for individual skills retain their own denominators.
export function modelLevels(matches: BattleSeat[][]): ModelLevel[] {
  const groups = new Map<string, BattleSeat[][]>();
  for (const game of matches) {
    const seats = new Map<string, BattleSeat[]>();
    for (const row of game) {
      if (!row.checks?.accepted) continue;
      if (!seats.has(row.model)) seats.set(row.model, []);
      seats.get(row.model)!.push(row);
    }
    for (const [id, rows] of seats) {
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push(rows);
    }
  }
  return Array.from(groups, ([model, games]): ModelLevel => {
    const rows = games.flat();
    const sum = (fn: (row: BattleSeat) => number) =>
      rows.reduce((n, r) => n + fn(r), 0);
    const score =
      games.reduce(
        (n, g) => n + g.reduce((s, r) => s + battleScore(r), 0) / g.length,
        0,
      ) / games.length;
    const level =
      games.length < 5
        ? "观察中"
        : score < 40
          ? "基础"
          : score >= 60
            ? "进阶"
            : "常规";
    const focus: Focus[] = [],
      reasons: string[] = [];
    const add = (key: Focus, reason: string) => {
      focus.push(key);
      reasons.push(reason);
    };
    if (level !== "观察中") {
      for (const key of ["cover", "facts", "format"] as const) {
        const count = games.filter((g) => g.some((r) => r.checks![key])).length;
        if (count >= 2 && count / games.length >= 0.15)
          add(key, count + " 局出现");
      }
      const skill = (
        key: Focus,
        good: number,
        total: number,
        min: number,
        threshold: number,
      ) => {
        if (total >= min && good / total < threshold)
          add(key, good + "/" + total);
      };
      skill(
        "vote",
        sum((r) => r.hits),
        sum((r) => r.votes),
        8,
        0.45,
      );
      skill(
        "read",
        sum((r) => r.aligned),
        sum((r) => r.reads),
        12,
        0.55,
      );
      skill(
        "pack",
        sum((r) => r.misexiles),
        sum((r) => r.days),
        6,
        0.4,
      );
      const repeated = sum((r) => r.repeats),
        comparisons = sum((r) => r.comparisons);
      if (comparisons >= 6 && repeated / comparisons >= 0.25)
        add("reply", repeated + "/" + comparisons);
      if (level === "基础") add("basics", "基础");
      if (level === "进阶") add("counter", "进阶");
    }
    return { model, level, games: games.length, score, focus, reasons };
  }).sort(
    (a, b) =>
      b.games - a.games || b.score - a.score || a.model.localeCompare(b.model),
  );
}
