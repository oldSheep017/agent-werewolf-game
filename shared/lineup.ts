import { isWinRule, type WinRule } from "./victory";
// Empty fields are drawn independently when the game is created.
export type SeatChoice = { person: string; model: string };
export type Setup = {
  mode: "demo" | "model";
  size: number;
  board: "standard" | "wolfKing";
  winRule?: WinRule;
  rounds: number;
  calls: number;
  maxTokens?: number;
  maxCny?: number;
  seats: SeatChoice[];
};

export function resizeSeats(seats: SeatChoice[], size: number, demo = false): SeatChoice[] {
  return Array.from({ length: size }, (_, i) => ({
    person: seats[i]?.person ?? "",
    model: demo ? "" : seats[i]?.model ?? "",
  }));
}

export function checkSeats(value: unknown, size: number, demo: boolean): asserts value is SeatChoice[] {
  if (!Array.isArray(value) || value.length !== size) throw new Error("席位数量与板型不符");
  const used = new Set<string>();
  for (const seat of value) {
    if (!seat || typeof seat.person !== "string" || typeof seat.model !== "string")
      throw new Error("席位设置格式错误");
    if (demo && seat.model) throw new Error("演示模式不能指定真实模型");
    if (seat.person && used.has(seat.person)) throw new Error("同一人物不能重复入席");
    used.add(seat.person);
  }
}

export function validSetup(value: unknown): value is Setup {
  if (!value || typeof value !== "object") return false;
  const s = value as Setup;
  if ((s.winRule !== undefined && !isWinRule(s.winRule)) || !["demo", "model"].includes(s.mode) || ![6, 9, 12].includes(s.size) ||
      !(s.board === "standard" || (s.board === "wolfKing" && s.size === 12)) ||
      !Number.isInteger(s.rounds) || s.rounds < 1 || s.rounds > 12 ||
      !Number.isInteger(s.calls) || s.calls < 1 || s.calls > 200 ||
      (s.maxTokens !== undefined && (!Number.isSafeInteger(s.maxTokens)||s.maxTokens<1||s.maxTokens>100_000_000)) ||
      (s.maxCny !== undefined && (!Number.isFinite(s.maxCny)||s.maxCny<0.000001||s.maxCny>1_000_000))) return false;
  try { checkSeats(s.seats, s.size, s.mode === "demo"); return true; }
  catch { return false; }
}
