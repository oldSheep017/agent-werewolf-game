import { splitMentions, type SeatMention } from "./speech-mark";
import { naturalSeats } from "./viewpoint";
import { letterDelay } from "../../shared/pace";
import type { Affect } from "./performance";

export type Shot = {kind:"table"} | {kind:"speaker"|"farewell"} |
  {kind:"reaction"|"duet"; target:string; affect:Affect};

const dispute = /凭什么|胡说|撒谎|说谎|别装|别转移|怎么解释|自相矛盾|带节奏|甩锅|狡辩|反驳|你倒是|污蔑|诬陷|我不认|你才是|骗谁|瞎说|别演/;
const accusation = /查杀|怀疑|投你|出你|可疑|有问题|不信|是狼|说不通/;

export function latestCall(text:string, seats:SeatMention[], speaker:string) {
  const parts=splitMentions(naturalSeats(text).replace(/[*＊]/g,""),seats);
  for(let i=parts.length-1;i>=0;i--) {
    const target=parts[i].id;
    if (!target || target===speaker) continue;
    const before=(parts[i-1]?.text ?? "").split(/[。！？；]/).at(-1)!.slice(-14);
    const after=(parts[i+1]?.text ?? "").split(/[。！？；]/)[0].slice(0,24);
    const phrase=before+" "+after;
    return {target,phrase,position:i};
  }
}

// Collect a little context before revealing a reaction. Once visible, keep the
// composition stable instead of cutting again as more characters arrive.
type Call = NonNullable<ReturnType<typeof latestCall>>;
export type CallCut = Call & {at:number; count:number};
const leadIn=1100;
export function trackCall(previous:CallCut|undefined, call:Call, elapsed:number):CallCut|undefined {
  if (previous) {
    const age=elapsed-previous.at;
    if (call.position===previous.position && call.target===previous.target)
      return age<leadIn ? {...previous,phrase:call.phrase} : previous;
    if (previous.count>=3 || age<6000 || (call.target===previous.target && age<9500)) return previous;
  }
  return {...call,at:Math.max(1250,elapsed),count:(previous?.count ?? 0)+1};
}

export function listenerAffect(phrase:string, style:string, base:Affect):Affect {
  if (dispute.test(phrase) || accusation.test(phrase)) {
    if (/直接|积极|好胜|直率|火爆/.test(style)) return {mood:"恼火",intensity:70};
    if (/温和|耐心|温柔/.test(style)) return {mood:"紧张",intensity:50};
    return {mood:"警觉",intensity:55};
  }
  if (/信任|我信|金水|认好|相信|谢谢/.test(phrase)) return {mood:"释然",intensity:40};
  return base;
}

export function chooseShot(elapsed:number, farewell:boolean, call?:{
  target:string; phrase:string; since:number; style:string; base:Affect;
}): Shot {
  if (elapsed < 550) return {kind:"table"};
  if (farewell) return {kind:"farewell"};
  if (elapsed < 2200) return {kind:"speaker"};
  if (call && call.since>=leadIn) {
    const duel=dispute.test(call.phrase);
    if (call.since < (duel ? 4850 : 3250))
      return {kind:duel ? "duet" : "reaction", target:call.target,
        affect:listenerAffect(call.phrase,call.style,call.base)};
    return {kind:"table"};
  }
  // Hold an existing close-up through the lead-in of a late mention.
  return {kind:elapsed-(call?.since ?? 0)<6300 ? "speaker" : "table"};
}

export function replayScript(text:string) {
  const ends:number[]=[];
  let end=0;
  for (const char of text) {
    end+=letterDelay(char,1);
    ends.push(end);
  }
  const chars=Array.from(text);
  return (ms:number)=>{
    const i=ends.findIndex(t=>t>ms);
    return {text:i<0 ? text : chars.slice(0,i+1).join(""), live:i>=0};
  };
}
