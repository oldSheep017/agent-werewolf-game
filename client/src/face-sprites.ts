import { lipAt, type Look } from "./performance";

export type Mouth = 0|1|2|3|4|5;
export function speakingFrame(text:string, level?:number):Mouth {
  if (level !== undefined && level < .009) return 0;
  const lip=lipAt(text);
  if (level === undefined && lip==="rest") return 0;
  if (level !== undefined && level < .03) return 1;
  if (lip==="round") return 4;
  if (/[一你的是里以自己]/u.test(text.at(-1)??"")) return 5;
  if (level !== undefined) return level>.095 ? 3 : 2;
  return lip==="wide" ? 3 : text.length%2 ? 1 : 2;
}

const frames:Record<Look,number>={常态:0,微笑:1,得意:2,怀疑:3,愤怒:4,惊讶:5,紧张:6,沮丧:7};
const effects:Partial<Record<Look,number>>={紧张:0,微笑:1,沮丧:2,愤怒:3};
export function reaction(look:Look,intensity:number) {
  const effect = effects[look];
  return intensity>=75 && effect!==undefined
    ? {sheet:"effects",cols:2,index:effect}
    : {sheet:"expressions",cols:4,index:frames[look]};
}
