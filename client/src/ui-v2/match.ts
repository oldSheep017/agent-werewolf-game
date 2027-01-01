import type { View } from "../view-types";
import type { Board } from "../../../shared/boards";
import { defaultSetup, type Preferences } from "../preferences";

/** Only public, top-level match facts are used by the lobby. No role, task or private payload. */
export type LobbyMatch = {
  size: number;
  board: Board;
  round: number;
  stage: View["stage"];
  running: boolean;
  mode: string;
};

export function lobbyMatch(view: Pick<View, "board" | "round" | "stage" | "running" | "mode"> & { players: readonly unknown[] }): LobbyMatch {
  return { size: view.players.length, board: view.board, round: view.round, stage: view.stage, running: view.running, mode: view.mode };
}

export function lobbyMatchTitle(match: LobbyMatch) {
  const count = ({ 6: "六", 9: "九", 12: "十二" } as Record<number, string>)[match.size] ?? String(match.size);
  return `${count}人${match.board === "wolfKing" ? "白狼王" : match.size === 6 ? "入门" : match.size === 9 ? "进阶" : "标准"}局`;
}

export function lobbyMatchPhase(match: LobbyMatch) {
  if (match.stage === "ready") return "等待开局";
  if (match.stage === "finished") return "对局已结束";
  if (match.stage === "night") return `第 ${match.round} 夜 · 夜间行动`;
  if (match.stage === "tie") return `第 ${match.round} 天 · 平票加赛`;
  return `第 ${match.round} 天 · 白昼议事`;
}

/** The plainly labelled demo entry must remain free of model assignments even if auto mode is enabled. */
export function lobbyDemoSetup(prefs: Preferences) {
  return defaultSetup({ ...prefs, defaultBoard: "6", defaultMode: "demo" }, false);
}
