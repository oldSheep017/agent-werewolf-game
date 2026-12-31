export type Pace = { nightDetails?:boolean; nightHost?:boolean; pipeline?:boolean; voice?: boolean; holdMs: number; actionMs: number; fastNight: boolean; captionSpeed?: number; showWolfChat?: boolean; scenes?: "full" | "simple" | "off" };
export const defaultPace: Pace = { holdMs: 3000, actionMs: 300, fastNight: false };

export function parsePace(value: unknown): Pace {
  const p = value as Pace;
  if (!p || (p.nightDetails!==undefined && typeof p.nightDetails!=="boolean") || (p.nightHost!==undefined && typeof p.nightHost!=="boolean") || (p.pipeline!==undefined && typeof p.pipeline!=="boolean") || (p.voice!==undefined && typeof p.voice!=="boolean") || !Number.isInteger(p.holdMs) || p.holdMs < 0 || p.holdMs > 10000 ||
      !Number.isInteger(p.actionMs) || p.actionMs < 0 || p.actionMs > 3000 ||
      (p.captionSpeed !== undefined && ![0, 0.5, 0.75, 1, 1.5, 2, 3].includes(p.captionSpeed)) ||
      (p.showWolfChat !== undefined && typeof p.showWolfChat !== "boolean") ||
      (p.scenes !== undefined && !["full","simple","off"].includes(p.scenes)) ||
      typeof p.fastNight !== "boolean") throw new Error("演出间隔无效");
  return { ...(p.nightDetails!==undefined && {nightDetails:p.nightDetails}), ...(p.nightHost!==undefined && {nightHost:p.nightHost}), ...(p.pipeline!==undefined && {pipeline:p.pipeline}), ...(p.voice!==undefined && {voice:p.voice}), holdMs: p.holdMs, actionMs: p.actionMs, fastNight: p.fastNight,
    ...(p.captionSpeed !== undefined && {captionSpeed:p.captionSpeed}),
    ...(p.scenes && {scenes:p.scenes}),
    ...(p.showWolfChat !== undefined && {showWolfChat:p.showWolfChat}) };
}

export function letterDelay(char: string, speed: number) {
  const pause = /[。！？!?…\n]/u.test(char) ? 320 : /[，、；：,;:]/u.test(char) ? 150 : 0;
  return (125 + pause) / speed;
}
