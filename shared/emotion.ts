// 游戏适配器只提交人物可感知的刺激。这里不依赖座位、身份、模型或游戏规则。
export type Stimulus = {
  type: "pressure" | "loss" | "betrayal" | "relief" | "success" | "danger" | "focus";
  cause: string;
  round: number;
  eventId: number;
  strength: number;
};
export type Mood = "平静" | "警觉" | "恼火" | "委屈" | "失落" | "紧张" | "释然" | "得意" | "笃定";
export type Emotion = {
  mood: Mood;
  intensity: number;
  cause?: string;
  eventId?: number;
  since?: number;
};

export function feel(style: string, round: number, stimuli: readonly Stimulus[]): Emotion {
  const fiery = /直接|积极|急躁|冲动|火爆|好胜|直率/.test(style);
  const gentle = /温和|耐心|倾听|体谅|温柔|感性/.test(style);
  const reserved = /谨慎|沉稳|克制|冷静|归纳|时间线|理性/.test(style);
  const reactions: Record<Stimulus["type"], Mood> = {
    pressure: fiery ? "恼火" : gentle ? "委屈" : "警觉",
    betrayal: fiery ? "恼火" : gentle ? "委屈" : "失落",
    loss: "失落", relief: "释然", success: "得意", danger: "紧张", focus: "笃定",
  };
  // 逐轮减弱。同一事件重复读取不叠加，多个独立来源只提供有限增幅。
  const peaks = new Map<Mood, Emotion>();
  const seen = new Set<number>();
  for (const signal of stimuli) {
    const age = round - signal.round;
    if (age < 0 || age > 2 || seen.has(signal.eventId)) continue;
    seen.add(signal.eventId);
    const mood = reactions[signal.type];
    const factor = reserved ? .78 : fiery || (gentle && mood === "委屈") ? 1.14 : 1;
    const strength = Math.round(signal.strength * factor * .5 ** age);
    if (strength < 15) continue;
    const prev = peaks.get(mood);
    const intensity = Math.min(100, Math.max(strength, prev?.intensity ?? 0) +
      Math.min(10, Math.round(Math.min(strength, prev?.intensity ?? 0) / 4)));
    peaks.set(mood, prev && prev.intensity > strength ? {...prev, intensity} :
      {mood, intensity, cause:signal.cause, eventId:signal.eventId, since:signal.round});
  }
  return [...peaks.values()].sort((a,b) => b.intensity - a.intensity ||
    (b.eventId ?? 0) - (a.eventId ?? 0))[0] ?? {mood:"平静", intensity:0};
}
