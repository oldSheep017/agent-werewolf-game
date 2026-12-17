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
