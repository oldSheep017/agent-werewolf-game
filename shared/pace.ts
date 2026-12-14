export type Pace = { holdMs: number; actionMs: number; fastNight: boolean; captionSpeed?: number; showWolfChat?: boolean };
export const defaultPace: Pace = { holdMs: 3000, actionMs: 300, fastNight: false };

export function parsePace(value: unknown): Pace {
  const p = value as Pace;
  if (!p || !Number.isInteger(p.holdMs) || p.holdMs < 0 || p.holdMs > 10000 ||
      !Number.isInteger(p.actionMs) || p.actionMs < 0 || p.actionMs > 3000 ||
      (p.captionSpeed !== undefined && ![0, 0.5, 0.75, 1, 1.5, 2, 3].includes(p.captionSpeed)) ||
      (p.showWolfChat !== undefined && typeof p.showWolfChat !== "boolean") ||
      typeof p.fastNight !== "boolean") throw new Error("演出间隔无效");
  return { holdMs: p.holdMs, actionMs: p.actionMs, fastNight: p.fastNight,
    ...(p.captionSpeed !== undefined && {captionSpeed:p.captionSpeed}),
    ...(p.showWolfChat !== undefined && {showWolfChat:p.showWolfChat}) };
}

export function letterDelay(char: string, speed: number) {
  const pause = /[。！？!?…\n]/u.test(char) ? 320 : /[，、；：,;:]/u.test(char) ? 150 : 0;
  return (125 + pause) / speed;
}
