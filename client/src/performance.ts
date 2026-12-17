import { feel, type Emotion, type Stimulus } from "../../shared/emotion";
import type { View } from "./view-types";

export const expressions = ["常态","微笑","怀疑","愤怒","紧张","惊讶","得意","沮丧"] as const;
export type Look = typeof expressions[number];
export type Affect = Pick<Emotion, "mood" | "intensity">;
const looks: Record<Emotion["mood"], Look> = {
  平静:"常态", 警觉:"怀疑", 恼火:"愤怒", 委屈:"沮丧", 失落:"沮丧",
  紧张:"紧张", 释然:"微笑", 得意:"得意", 笃定:"得意",
};

// Never infer a public reaction from a private result, alliance or identity.
export function publicAffect(v: Pick<View,"round"|"events"|"declarations">, player: {id:string;style:string}): Affect {
  const signals: Stimulus[] = [];
  for (const e of v.events) {
    if (e.audience !== "public" || e.round < v.round - 2) continue;
    const push = (type: Stimulus["type"], strength: number) =>
      signals.push({type, strength, round:e.round, eventId:e.id, cause:e.type});
    if (e.type === "votes") {
      const votes = (e.data as {votes?:Record<string,string|null>})?.votes ?? {};
      const n = Object.values(votes).filter(id => id === player.id).length;
      if (n) push(n >= 3 ? "danger" : "pressure", Math.min(85,34+16*n));
    } else if (e.type === "exile") {
      const data = e.data as {exiled?:string; foolReveal?:boolean};
      if (data?.exiled === player.id) push(data.foolReveal ? "relief" : "loss", 90);
    } else if (e.type === "dawn" && (e.data as {dead?:string[]})?.dead?.length === 0) push("relief",28);
  }
  for (const d of v.declarations) {
    if (d.kind === "vote" && d.targetId === player.id)
      signals.push({type:"pressure",strength:44,round:d.round,eventId:d.eventId,cause:"vote"});
  }
  return feel(player.style, v.round, signals);
}

// A spoken reaction lasts through the current sentence. No look-ahead during streaming.
const reactions: [Look, RegExp][] = [
  ["惊讶",/没想到|居然|竟然|什么情况|怎么可能|不会吧|天哪|等等[！!？?]|[？！!?]{2}/],
  ["愤怒",/胡说|够了|太过分|闭嘴|别再|气死|别乱|放屁|凭什么/],
  ["紧张",/紧张|慌了|来不及|别投我|听我解释|冷静一下|怕是/],
  ["沮丧",/遗憾|可惜|抱歉|对不起|唉|我错了|失望|心寒/],
  ["得意",/果然|早就说|我就知道|猜对了|不出我所料|说中了/],
  ["微笑",/哈哈|谢谢|太好了|放心了|松了口气|好消息/],
  ["怀疑",/怀疑|可疑|说不通|不对劲|矛盾|有问题|为什么|确定吗/],
];
export function expressionAt(text:string, emotion?:Affect):Look {
  const sentence = text.slice(-80).replace(/[。！？!?…]+$/u,"").split(/[。！？!?…]/u).at(-1) ?? "";
  const reaction = reactions.find(([,pattern]) => pattern.test(sentence));
  return reaction?.[0] ?? (emotion && emotion.intensity >= 15 ? looks[emotion.mood] : "常态");
}

export type Lip = "rest" | "small" | "wide" | "round";
export function lipAt(text:string): Lip {
  const c = text.at(-1);
  if (!c || /[\s，、。！？；：…—,.!?;:“”‘’「」*]/u.test(c)) return "rest";
  if (/[我说不出如果多都过哦做么]/u.test(c)) return "round";
  if (/[啊呀他她大家查杀话吗吧]/u.test(c)) return "wide";
  return (["small","wide","small","rest","round","small"] as const)[text.length % 6];
}
