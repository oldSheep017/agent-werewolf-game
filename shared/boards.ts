export type Role = "wolf" | "seer" | "witch" | "villager" | "guard" | "hunter" | "fool" | "wolfKing";
export const ROLE_NAMES: Record<Role, string> = {
  wolf: "狼人",
  seer: "预言家",
  witch: "女巫",
  villager: "村民",
  guard: "守卫",
  hunter: "猎人",
  fool: "白痴",
  wolfKing: "白狼王",
};

export const SIZES = [6, 9, 12] as const;
export type GameSize = (typeof SIZES)[number];
export const BOARDS = ["standard", "wolfKing"] as const;
export type Board = (typeof BOARDS)[number];
export function rolesFor(size: GameSize, board: Board = "standard"): Role[] {
  if (board === "wolfKing") {
    if (size !== 12) throw new Error("白狼王板子仅支持十二人局");
    return [
      "wolf",
      "wolf",
      "wolf",
      "wolfKing",
      "seer",
      "witch",
      "hunter",
      "guard",
      "villager",
      "villager",
      "villager",
      "villager",
    ];
  }
  if (size === 9)
    return [
      "wolf",
      "wolf",
      "wolf",
      "seer",
      "witch",
      "hunter",
      "villager",
      "villager",
      "villager",
    ];
  if (size === 12)
    return [
      "wolf",
      "wolf",
      "wolf",
      "wolf",
      "seer",
      "witch",
      "hunter",
      "fool",
      "villager",
      "villager",
      "villager",
      "villager",
    ];
  return ["wolf", "wolf", "seer", "witch", "villager", "villager"];
}

export function rosterFor(size: number, board: Board = "standard") {
  if (size !== 6 && size !== 9 && size !== 12) throw new Error("仅支持六人、九人、十二人局");
  const counts = new Map<Role, number>();
  for (const role of rolesFor(size, board)) counts.set(role, (counts.get(role) ?? 0) + 1);
  return Array.from(counts, ([role, count]) => ({ role, name: ROLE_NAMES[role], count }));
}

export const WOLF_KING_RULE =
  "白狼王计入狼人阵营，与狼队共同讨论并选择夜间袭击目标。放逐发言阶段每位玩家开口前，只有存活的白狼王可以自爆，带走任意一名其他存活玩家（包括狼同伴）。双方出局且无遗言，取消剩余发言和本轮投票，结算后若对局继续则进入黑夜。警上竞选、平票补充发言和出局时均不能自爆。被放逐、夜杀、毒杀或被猎人带走均不触发。";
