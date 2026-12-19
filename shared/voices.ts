// Platform mappings live alongside, never inside, the portable character descriptions.
export type VoiceBindings=Record<string, Record<string,string>>;
export type VoiceCatalog={
  label:string; provider:string; configured:boolean; revision:number;
  options:{value:string;label:string}[]; bindings:Record<string,string>;
};
export const voiceDefaults:Record<string,string>={
  p1:"清冷克制的年轻男声，追问前略停顿。", p2:"明快有力的年轻女声，表态干脆。",
  p3:"略带笑意的年长男声，擅长反问。", p4:"浑厚有力的中年男声，气息充足，平时沉稳，关键时落字铿锵。",
  p5:"明亮亲切的女声，语气温和，反驳时干脆。", p6:"有活力的青年男声，行动感强。",
  p7:"柔和知性的女声，语调平稳，善于缓和气氛。", p8:"成熟冷静的女声，质疑时咬字清晰。",
  p9:"低沉睿智的老年男声，节奏从容。", p10:"清亮灵动的少女声，尾音轻快。",
  p11:"阳光清晰的青年男声，分析时条理分明。", p12:"温柔耐心的女声，语速舒缓。",
};
export function spokenText(text:string) {
  return text.replace(/[*＊@]/g,"").replace(/\bp(\d+)\b/gi,"$1号玩家").replace(/→/g,"投给").replace(/\s+/g," ").trim();
}
export const speechUrl=(id:string)=>"/api/studio-tts?id="+id;
export type SpeechFile={id:string;seconds:number};

// Live PCM has no duration when the first packet arrives. Keep its rate fixed
// through the final packet so a duration update cannot restart the line.
const liveRates = new Map<string, number>([
  ["p1", 1.10], // 肖恩
  ["p2", 1.03], // 琳赛
  ["p3", 1.48], // 休伊
  ["p4", 1],    // 卢克
  ["p5", 1],    // 温蒂
  ["p6", 1],    // 乔伊
  ["p7", 1.04], // 杰西
  ["p8", 1],    // 苏珊
  ["p9", 1.38], // 盖文
  ["p10", 1.05], // 崔西
  ["p11", 1],    // 艾伦
  ["p12", 1.04], // 贝拉
]);

// Count the same spoken characters (including punctuation) as the observatory.
// Short auditions contain disproportionate pauses. Blend toward the live rate.
export function voiceRate(personaId?: string, text?: string, seconds?: number) {
  if (!personaId || personaId === "narrator") return 1;
  const base = liveRates.get(personaId) ?? 1;
  if (!text || !seconds || !Number.isFinite(seconds) || seconds <= 0) return base;
  const length = Array.from(spokenText(text)).length;
  if (!length) return base;
  const speed = length / seconds;
  const weight = Math.min(1, length / 32);
  const desired = base + (4.7 / speed - base) * weight;
  // Preserve faster deliveries and cap acceleration on unusually slow ones.
  const rate = Math.max(1, Math.min(1.55, 5.2 / speed, desired));
  return Math.round(rate * 100) / 100;
}
