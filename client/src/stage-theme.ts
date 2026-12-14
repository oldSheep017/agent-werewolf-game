import type { CSSProperties } from "react";

export const stage = {
  midnight: "#101A2A",
  moon: "#F0CA82",
  parchment: "#F5E8CC",
  wine: "#963F42",
  heading: '"Source Han Serif SC", "Noto Serif SC Variable", "Songti SC", SimSun, "ZCOOL XiaoWei", serif',
  dialogue: '"LXGW WenKai", "霞鹜文楷", "Kaiti SC", KaiTi, "ZCOOL XiaoWei", serif',
  body: '"Manrope Variable", "Noto Sans SC Variable", "PingFang SC", "Microsoft YaHei", sans-serif',
};

export const stageStyle = {
  "--stage-night": stage.midnight,
  "--stage-gold": stage.moon,
  "--stage-paper": stage.parchment,
  "--stage-wine": stage.wine,
  "--stage-heading": stage.heading,
  "--stage-dialogue": stage.dialogue,
  "--font-ui": stage.body,
} as CSSProperties;

// Auto keeps the moonlit lobby and follows the displayed phase in a game or replay.
export function nightTheme(preference: string, phase: string) {
  return preference === "auto" ? phase === "lobby" || phase === "night" : preference === "dark";
}
