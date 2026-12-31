import type { Role } from "./boards";

export const WIN_RULES = ["parity", "edge", "city"] as const;
export type WinRule = (typeof WIN_RULES)[number];
export const DEFAULT_WIN_RULE: WinRule = "parity";

export const victory: Record<WinRule, { label: string; goal: string }> = {
  parity: { label: "人数优势", goal: "存活狼人数量达到或超过存活好人数量" },
  edge: { label: "屠边", goal: "让村民全部出局，或让神职全部出局" },
  city: { label: "屠城", goal: "让所有好人出局，包括全部村民和神职" },
};

export function isWinRule(value: unknown): value is WinRule {
  return WIN_RULES.some((rule) => rule === value);
}

export function victoryText(rule: WinRule = DEFAULT_WIN_RULE) {
  const { label, goal } = victory[rule];
  const groups =
    rule === "edge"
      ? "好人中除村民外均为神职，按存活状态计算，警长职务不改变分组。"
      : "";
  return `本局采用${label}规则。双方同时全灭判平局。狼人全部出局则好人胜。仍有狼人存活时，狼人需${goal}才能获胜。${groups}`;
}

export function isWolf(role: Role) {
  return role === "wolf" || role === "wolfKing";
}

export function judgeVictory(
  players: readonly { alive: boolean; role: Role }[],
  rule: WinRule = DEFAULT_WIN_RULE,
) {
  let wolves = 0,
    villagers = 0,
    gods = 0;
  for (const player of players) {
    if (!player.alive) continue;
    if (isWolf(player.role)) wolves++;
    else if (player.role === "villager") villagers++;
    else gods++;
  }
  const good = villagers + gods;
  if (!wolves) return good ? "good" : "draw";
  switch (rule) {
    case "parity":
      return wolves >= good ? "wolves" : null;
    case "edge":
      return !villagers || !gods ? "wolves" : null;
    case "city":
      return !good ? "wolves" : null;
  }
}

// Wolves know the size of their team but cannot see the village's actual role split.
export function oneGoodLeftToWin(
  rule: WinRule = DEFAULT_WIN_RULE,
  wolves: number,
  good: number,
) {
  return rule === "parity"
    ? good === wolves + 1
    : rule === "edge"
      ? good === 2
      : good === 1;
}
