import type { Take } from "./voice";
import { latestCall } from "../camera-cuts";
import type { View } from "../view-types";

import { songs, type Song } from "../score";
export { songs, songUrl } from "../score";
export type Music = Song | "none";
export type Shot = "auto" | "solo" | "duet" | "scene";
export type Edit = { skip?: boolean; text?: string; seconds?: number; shot?: Shot; star?: boolean };
export type Draft = {
  title: string; portrait: boolean; resolution: number; music: Music; volume: number;
  edits: Record<number, Edit>;
};
export type Person = Pick<View["players"][number], "id"|"name"|"seat"|"portrait"|"personaId">;
export type Clip = {
  id:number; round:number; type:string; label:string; text:string; night:boolean;
  exiled?:string; speaker?:Person; listener?:Person; take?:Take; highlight:string; seconds:number; shot:Shot;
};
export type Cue = Clip & { start:number; end:number };
export type Sheet = { cues:Cue[]; duration:number };
const names:Record<string,string> = {
  night:"天黑", dawn:"天亮", sheriff:"警长竞选", badge:"警徽移交", tie:"平票", exile:"放逐",
  hunterShoot:"猎人行动", wolfBomb:"白狼王自爆", sheriffDirection:"发言顺序",
  voting:"投票开始", votes:"投票揭晓", lastWords:"遗言", speech:"发言", result:"终局", reveal:"身份揭晓",
};
const shots:Shot[] = ["auto","solo","duet","scene"];
const clean = (s:string) => s.replace(/[*＊]/g,"").replace(/\s+/g," ").trim();
const lengthOf = (s:string) => Array.from(s).length;
export const durationFor = (s:string) => Math.max(2.5, Math.ceil(lengthOf(s)/8 + .6));
export function makeClips(v:Pick<View,"players"|"events"|"result">): Clip[] {
  const seats = v.players.map((p,i)=>({id:p.id,aliases:[p.name,(p.seat ?? i+1)+"号"]}));
  const people = new Map(v.players.map(({id,name,seat,portrait,personaId})=>[id,{id,name,seat,portrait,personaId}]));
  const intro:Clip = {id:-1,round:0,type:"intro",label:"片头",text:v.players.length+" 人局 · 狼人杀",night:true,
    seconds:3,highlight:"",shot:"scene"};
  const clips = [intro];
  for(const e of v.events) {
    if(e.audience!=="public" || e.type==="welcome" || !e.text.trim() || (e.type==="reveal" && !v.result)) continue;
    const text=clean(e.text);
    const speaker=e.playerId ? people.get(e.playerId) : undefined;
    const target=speaker && latestCall(text,seats,speaker.id)?.target;
    const highlight=["wolfBomb","hunterShoot","tie","exile","lastWords","result"].includes(e.type)
      ? names[e.type] : e.type==="speech" && /说谎|凭什么|自相矛盾|你倒是|根本没|撒谎|胡说|甩锅|别装|打脸|说不通|怎么解释/.test(text)
      ? "交锋" : e.type==="speech" && /查杀|我跳|我才是|改票|对跳|我是预言家|我是守卫/.test(text) ? "关键发言" : "";
    const exiled = e.type === "exile" ? (e.data as {exiled?:string} | undefined)?.exiled : undefined;
    clips.push({...(exiled && people.has(exiled) ? {exiled} : {}),id:e.id,round:e.round,type:e.type,label:names[e.type] ?? "法官",text,
      night:e.stage==="night" && e.type!=="dawn",speaker,listener:target ? people.get(target) : undefined,
      highlight,seconds:durationFor(text),shot:"auto"});
  }
  return clips;
}

// Keep the setup and the answer around a dispute. Never use private role or audit data.
export function highlights(clips:Clip[]) {
  const ids=new Set<number>();
  for(const [i,c] of clips.entries()) {
    if(c.type==="votes") {
      // A quiet vote still needs a setup. Stop at the previous ballot (including PK).
      const debate: Clip[] = [];
      for(let j=i-1; j>=0; j--) {
        const line=clips[j];
        if(line.round!==c.round || ["votes","tie","dawn","exile"].includes(line.type)) break;
        if(line.type==="speech") debate.push(line);
      }
      if(debate.length) {
        ids.add(c.id);
        const target=clips[i+1]?.exiled;
        const defense=target && debate.find(line=>line.speaker?.id===target);
        const challenge=target && debate.find(line=>line.listener?.id===target);
        const lead=challenge || debate.find(line=>line!==defense) || debate[0];
        const reply=defense || debate.find(line=>line!==lead && line.speaker?.id===lead.listener?.id)
          || debate.find(line=>line!==lead);
        ids.add(lead.id);
        if(reply) ids.add(reply.id);
      }
    }
    if(!c.highlight) continue;
    ids.add(c.id);
    if(c.type==="speech") {
      const prior = clips.slice(0,i).reverse().find(p=>p.speaker && p.speaker.id===c.listener?.id && p.round===c.round);
      if(prior) ids.add(prior.id);
      else if(clips[i-1]?.type==="speech") ids.add(clips[i-1].id);
      if(clips[i+1]?.type==="speech") ids.add(clips[i+1].id);
    } else if(c.type==="exile" && clips[i-1]?.type==="votes") ids.add(clips[i-1].id);
  }
  if(ids.size) ids.add(-1);
  return ids;
}

export function restoreDraft(clips:Clip[], saved?:string|null):Draft {
  const defaults:Draft={title:"月下疑局",portrait:false,resolution:1080,music:"lobby",volume:24,edits:{}};
  if(!saved) return defaults;
  try {
    const d=JSON.parse(saved) as Draft;
    if(typeof d.title!=="string" || !Object.hasOwn(songs,d.music) && d.music!=="none") return defaults;
    const edits:Draft["edits"]={};
    for(const c of clips){
      const e=d.edits?.[c.id];
      if(!e) continue;
      edits[c.id]={skip:e.skip===true,star:e.star===true,
        text:typeof e.text==="string" && e.text.trim()?e.text:undefined,
        seconds:Number.isFinite(e.seconds) && e.seconds!>=1 && e.seconds!<=600 ? e.seconds:undefined,
        shot:e.shot && shots.includes(e.shot)?e.shot:"auto"};
    }
    return {title:d.title.slice(0,40),portrait:d.portrait===true,
      resolution:[720,1080,1440,2160].includes(d.resolution)?d.resolution:1080,
      music:d.music,volume:Number.isFinite(d.volume)?Math.max(0,Math.min(100,d.volume)):24,edits};
  } catch {return defaults;}
}

export function editClip(c:Clip,e:Edit={}):Clip {
  const text=clean(e.text || "") || c.text;
  return {...c,text,shot:e.shot ?? c.shot,seconds:e.seconds ?? (text===c.text?c.seconds:durationFor(text))};
}
export function timeline(clips:Clip[]):Sheet {
  let ms=0;
  const cues=clips.map(c=>{
    const start=ms/1000;
    ms+=Math.round(c.seconds*1000);
    return {...c,start,end:ms/1000};
  });
  return {cues,duration:ms/1000};
}
export function cueAt(sheet:Sheet,seconds:number) {
  return sheet.cues.find(c=>seconds<c.end) ?? sheet.cues.at(-1);
}
export function clock(seconds:number) {
  const s=Math.floor(seconds);
  return [Math.floor(s/60),s%60].map(x=>String(x).padStart(2,"0")).join(":");
}
function stamp(seconds:number) {
  const n=Math.round(seconds*1000);
  return [Math.floor(n/3600000),Math.floor(n/60000)%60,Math.floor(n/1000)%60].map(x=>String(x).padStart(2,"0")).join(":")
    +","+String(n%1000).padStart(3,"0");
}

const closing = /^[。！？；，、：…,.!?）】》”’」』]/;
function awkwardBreak(chars:string[], at:number) {
  return closing.test(chars[at]) || /[（【《“‘「『]/.test(chars[at-1])
    || (/\d/.test(chars[at-1]) && /[\d号]/.test(chars[at]));
}

// Prefer natural phrases near the middle and keep a seat number with its suffix.
export function captionRows(text:string,portrait:boolean) {
  const chars=Array.from(text.trim());
  const wrap=portrait?13:18;
  if(chars.length<=wrap) return [chars.join("")];
  const mid=chars.length/2;
  let split=Math.ceil(mid),best=Infinity;
  for(let i=Math.max(1,chars.length-wrap-1);i<=Math.min(wrap+1,chars.length-1);i++){
    const score=Math.abs(mid-i)+(awkwardBreak(chars,i)?10:0)-(closing.test(chars[i-1])?3:0);
    if(score<best){split=i;best=score;}
  }
  return [chars.slice(0,split).join("").trimEnd(),chars.slice(split).join("").trimStart()];
}

// Break on punctuation where possible, then give each page an equal share of the shot.
export function pages(text:string,portrait:boolean) {
  const limit=portrait?25:36;
  const chars=Array.from(text);
  const parts:string[]=[];
  let i=0;
  while(i<chars.length){
    let end=Math.min(i+limit,chars.length);
    if(end<chars.length) {
      for(let j=end;j>i+limit*.55;j--) {
        if(closing.test(chars[j-1]) && !awkwardBreak(chars,j)) {end=j;break;}
      }
      while(end>i+limit*.55 && awkwardBreak(chars,end)) end--;
    }
    parts.push(chars.slice(i,end).join("")); i=end;
  }
  return parts;
}
export function srt(sheet:Sheet,draft:Draft) {
  let index=0;
  return sheet.cues.flatMap(c=>{
    const lines=pages(c.type==="intro"?draft.title+" · "+c.text:c.text,draft.portrait);
    return lines.map((line,i)=>{
      const time=(n:number)=>stamp(c.start+(c.end-c.start)*n/lines.length);
      return ++index+"\n"+time(i)+" --> "+time(i+1)+"\n"+(c.speaker?c.speaker.name+"：":"")+line+"\n";
    });
  }).join("\n");
}
