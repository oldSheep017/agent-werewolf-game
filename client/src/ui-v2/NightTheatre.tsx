import { useLayoutEffect, useRef } from "react";
import { Avatar } from "../Avatar";
import { Emphasized, type SeatMention } from "../speech-mark";
import { naturalSeats } from "../viewpoint";
import { ROLE_NAMES } from "../../../shared/boards";
import type { View } from "../view-types";
import type { TheatreEvent } from "./DayTheatre";

const actions: Record<string, string> = {
  wolfDiscuss: "狼队密谈", wolfVote: "狼人投票", wolfChoice: "狼人共同目标",
  potion: "女巫行动", inspect: "预言家查验", guard: "守卫行动",
};
export function nightTheatreEnabled(uiV2: boolean, stage: View["stage"], immersive: boolean) {
  return uiV2 && !immersive && stage === "night";
}
export function nightActionTitle(kind?: string | null) {
  return actions[kind ?? ""] ?? "夜间行动";
}
export function nightRoundRecords(v: Pick<View, "events"|"round">, god: boolean) {
  return v.events.filter(e=>e.round===v.round && e.stage==="night" && (god || e.audience==="public"));
}
export function latestNightAction(v: Pick<View, "events"|"round"|"stage">, god: boolean) {
  return v.stage==="night" && god ? nightRoundRecords(v,true).reverse().find(e=>e.audience==="private" && Object.hasOwn(actions,e.type)) : undefined;
}
export function replaySpeechAllowed(event: TheatreEvent | undefined, god: boolean, privateNight: boolean) {
  return !!event && (god || event.audience==="public") &&
    (["speech","lastWords"].includes(event.type) || (god && privateNight && event.stage==="night" && event.type==="wolfDiscuss"));
}
export function draftSpeechAllowed(kind:string|undefined, god:boolean) {
  return god || kind==="speak" || kind==="lastWords";
}
export type NightFocus = {ids:string[]; actorId?:string; title:string; group:boolean};
export function nightCamera(v: Pick<View,"stage"|"taskKind"|"activeId"|"players">, god:boolean, event?:TheatreEvent): NightFocus | undefined {
  if (!god || v.stage!=="night") return;
  const kind=event?.type ?? v.taskKind;
  const actor=v.players.find(p=>p.id===(event ? event.playerId : v.activeId) && p.alive);
  if (kind==="wolfDiscuss" || kind==="wolfVote" || kind==="wolfChoice") {
    const wolves=v.players.filter(p=>p.alive && (p.role==="wolf" || p.role==="wolfKing"));
    if (!wolves.length) return;
    const actorId=wolves.find(p=>p.id===actor?.id)?.id;
    return {ids:wolves.map(p=>p.id),actorId,title:nightActionTitle(kind),group:true};
  }
  if (actor && (kind==="potion" || kind==="inspect" || kind==="guard")) {
    return {ids:[actor.id],actorId:actor.id,title:nightActionTitle(kind),group:false};
  }
}
export function publicNightView(v: View): View {
  return {...v, players:v.players.map(({role,...p})=>p), events:v.events.filter(e=>e.audience==="public"),
    privateState:null, activeId:null, taskKind:null, assessments:[]};
}
export function PrivateNightLabel() {
  return <span className="moon-night-private"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="6" y="10" width="12" height="10" rx="2"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>私密 · 仅上帝可见</span>;
}
export function NightActionPanel({v,god,event,seeking,replay,seats,onSelect}:{
  v:View; god:boolean; event?:TheatreEvent; seeking:boolean; replay:boolean; seats:SeatMention[]; onSelect:(id:string)=>void;
}) {
  const action=god && !seeking && event?.stage==="night" && event.round===v.round && event.audience==="private" ? event : undefined;
  const recorded = replay && action?.id===v.events.at(-1)?.id ? action : undefined;
  const actor=god && !seeking ? v.players.find(p=>p.id===(recorded ? recorded.playerId : v.activeId)) : undefined;
  const completedActor=v.players.find(p=>p.id===action?.playerId);
  const title=god && !seeking ? nightActionTitle(recorded?.type ?? v.taskKind) : "暗夜降临";
  const reader=useRef<HTMLDivElement>(null);
  // A new completed action is a new reading unit. Polling the same action
  // leaves the user's scroll alone; changing viewer never retains its offset.
  useLayoutEffect(()=>{if(reader.current)reader.current.scrollTop=0;},[v.id,v.round,god,action?.id,seeking]);
  const status=seeking?"正在载入回放":replay?"回放记录":v.error?"异常暂停":v.retryingRequest?"正在自动重试":v.inFlight?"等待回应":v.pending?"响应待提交":v.running?"进行中":"已暂停";
  return <section className="moon-day-reader moon-night-action-reader" aria-label="当前行动">
    <header className="moon-night-action-heading"><span>当前行动</span>{god && <PrivateNightLabel/>}</header>
    <div className="moon-reader-scroll" tabIndex={0} ref={reader} aria-label="夜间行动正文">
      {god && !seeking ? <>
        <div className="moon-night-action-current">
          {actor && <button type="button" className="moon-reader-portrait" onClick={()=>onSelect(actor.id)} aria-label={actor.name+"的身份卡与记录"}><Avatar name={actor.portrait??actor.name} agent={actor.agent} color={actor.color} index={v.players.indexOf(actor)}/></button>}
          <div><h3>{title}</h3><p>{actor ? `${String(actor.seat).padStart(2,"0")} ${actor.name}${actor.role ? " · "+ROLE_NAMES[actor.role] : ""}` : "法官主持"} · {status}</p></div>
        </div>
        {action ? <div className="moon-night-completed">
          <div className="moon-night-record-caption">{replay?"已记录行动":"上一项已完成行动"} · {nightActionTitle(action.type)}{completedActor ? " · "+completedActor.name : ""}</div>
          <div className="moon-reader-text"><Emphasized text={naturalSeats(action.text)} mentions={{seats,onSelect}}/></div>
        </div> : <p className="moon-night-waiting">本夜私密行动完成后将在这里显示。</p>}
      </> : <div className="moon-reader-empty" role="status"><strong>{title}</strong><p>{seeking?"正在载入对应时间点。":"夜间行动仅向上帝视角公开，天亮后将公布离席情况。"}</p></div>}
    </div>
  </section>;
}
