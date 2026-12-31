import { rosterFor, ROLE_NAMES, type Board } from "./boards";
import type { SpeechFile } from "./voices";

const orders = [
  ["wolf", "商定并确认今晚的袭击目标"],
  ["witch", "依次询问解药与毒药，每晚至多用一瓶"],
  ["seer", "选择查验对象，确认其阵营"],
  ["guard", "选择守护对象，不能连续守护同一人"],
] as const;
export type NightRole = typeof orders[number][0];
export type NightIcon =
  | NightRole
  | "moon"
  | "sun"
  | "attack"
  | "antidote"
  | "poison";
export type NightLine = {
  phase: "night" | "open" | "action" | "result" | "close" | "dawn";
  role?: NightRole;
  icon: NightIcon;
  text: string;
};
export type HostCue = NightLine & {
  round: number;
  cue: number;
  audio?: SpeechFile & { cue: number };
  silent?: boolean;
};

export function nightRoles(size: number, board: Board) {
  const roster = rosterFor(size, board);
  return orders.filter(([role]) => roster.some((item) => item.role === role));
}

export function nightLines(size: number, board: Board): NightLine[] {
  const lines: NightLine[] = [
    { phase: "night", icon: "moon", text: "天黑，请闭眼。" },
  ];
  for (const [role] of nightRoles(size, board)) {
    const name = ROLE_NAMES[role];
    lines.push({ phase: "open", role, icon: role, text: name + "，请睁眼。" });
    const ask = (icon: NightIcon, text: string) =>
      lines.push({ phase: "action", role, icon, text });
    if (role === "wolf") ask("attack", "请选择今晚的袭击目标。");
    if (role === "witch") {
      ask("antidote", "今晚，你要使用解药吗？");
      ask("poison", "你要使用毒药吗？");
    }
    if (role === "seer") ask("seer", "请选择你要查验的玩家。");
    if (role === "guard") ask("guard", "请选择今晚要守护的玩家。");
    lines.push({ phase: "close", role, icon: role, text: name + "，请闭眼。" });
  }
  lines.push({ phase: "dawn", icon: "sun", text: "天亮了，请睁眼。" });
  return lines;
}
