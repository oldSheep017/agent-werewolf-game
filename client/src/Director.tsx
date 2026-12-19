import {useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import { usePlayhead, type PlaybackClock } from "./playback-clock";
import { Avatar } from "./Avatar";
import type { Mouth } from "./face-sprites";
import { AnimatedBust } from "./AnimatedBust";
import { layouts } from "./face-layout";
import { bustFor, portraits } from "./portraits";
import { publicAffect, type Affect } from "./performance";
import { chooseShot, latestCall, trackCall, type CallCut, type Shot } from "./camera-cuts";
import type { SeatMention } from "./speech-mark";
import type { View } from "./view-types";

type Player=View["players"][number];
type Speech={mouth?:Mouth;playerId:string;kind:string;text:string;live:boolean;previous:boolean};
type Props={
  v:View; seats:SeatMention[]; speech?:Speech|null; affect?:Affect;
  auto:boolean; onMode:(auto:boolean)=>void; onSelect:(id:string)=>void;
  motion:string; art:boolean; blocked:boolean; clock?:PlaybackClock; playing:boolean;
  turn:string; children:ReactNode;
};
const label=(p:Player)=>String(p.seat ?? p.id.slice(1)).padStart(2,"0")+" · "+p.name;

function Lens({p,index,action,affect,text,live,mouth,art,motion,onSelect}:{
  p:Player; index:number; action:string; affect:Affect; text:string; live:boolean; mouth?:Mouth;
  art:boolean; motion:string; onSelect:(id:string)=>void;
}) {
  const name=p.portrait ?? p.name;
  const {url,flip}=bustFor(name);
  const face=layouts[portraits.get(name) ?? ""];
  const [failed,setFailed]=useState("");
  return <button type="button" className={"lens"+(action.endsWith("发言")?" is-talking":"")} onClick={()=>onSelect(p.id)}
    aria-label={label(p)+"，"+action+"，查看身份卡与记录"}>
    <span className="lens-art">
      {art && url && failed!==url ? face && motion!=="off" ?
        <AnimatedBust src={url} face={face} flip={flip} text={text} live={live} mouth={mouth} emotion={affect}
          animate={motion==="full"} onError={()=>setFailed(url)}/> :
        <img src={url} alt="" draggable={false} onError={()=>setFailed(url)} style={{transform:flip?"scaleX(-1)":undefined}}/> :
        <Avatar name={name} index={index} agent={p.agent} color={p.color}/>}
    </span>
    <span className="lens-label"><small>{action}</small>{label(p)}</span>
  </button>;
}

function Framing({v,speech,seats,affect,auto,art,motion,clock,playing,onSelect,children,pinned}:
  Props & {pinned?:Player}) {
  const speaker=v.players.find(p=>p.id===speech?.playerId);
  const replayMs=usePlayhead(clock);
  const [liveMs,setLiveMs]=useState(0);
  const elapsed=clock ? replayMs : liveMs;
  const running=!!speaker && (clock ? playing : v.running);
  useEffect(()=>{
    if (clock || !running || !auto || motion==="off") return;
    const start=performance.now()-liveMs;
    const timer=setInterval(()=>setLiveMs(performance.now()-start),100);
    return ()=>clearInterval(timer);
  },[running,auto,clock,motion]);
  const line=clock && (elapsed>0 || playing) ? clock.script(elapsed) : speech;
  const call=useMemo(()=>auto && motion==="full" && speaker && speech?.kind!=="lastWords" && line ? latestCall(line.text,seats,speaker.id) : undefined,
    [auto,motion,speech?.kind,speaker?.id,line?.text,seats]);
  const listener=call && v.players.find(p=>p.id===call.target && p.alive);
  const [cut,setCut]=useState<CallCut>();
  const lastMention=useRef("");
  useEffect(()=>{
    if (!listener || !call || !running) return;
    const key=call.position+":"+call.target;
    const fresh=key!==lastMention.current;
    lastMention.current=key;
    // A mention skipped during cooldown must not trigger a late cut as the phrase grows.
    setCut(previous=>fresh || (previous?.position===call.position && previous.target===call.target)
      ? trackCall(previous,call,elapsed) : previous);
  },[listener?.id,call?.position,call?.phrase,running]);
  const target=cut && v.players.find(p=>p.id===cut.target && p.alive);
  const shot:Shot=auto && speaker && speech && motion!=="off"
    ? chooseShot(elapsed,speech.kind==="lastWords",cut && target && motion==="full" ? {
      target:target.id,phrase:cut.phrase,
      since:elapsed-cut.at,style:target.style,base:publicAffect(v,target),
    } : undefined) : {kind:"table"};
  const featured=auto ? speaker : pinned;
  if (!featured || (auto && shot.kind==="table")) return children;
  const speaking=featured.id===speaker?.id;
  const kind=auto ? shot.kind : "fixed";
  const lens=(p:Player,action:string,mood:Affect,talking=false)=>
    <Lens key={p.id} p={p} index={v.players.indexOf(p)} action={action} affect={mood}
      mouth={talking ? speech?.mouth : undefined} text={talking ? line?.text ?? "" : ""} live={talking && running && !!line?.live}
      art={art} motion={motion} onSelect={onSelect}/>;
  return <div className={"camera-shot shot-"+kind} data-animate={motion==="full"} data-playing={running} key={kind}>
    {kind!=="reaction" && lens(featured,kind==="farewell"?"遗言":speaking ? (speech?.kind==="thinking"?"思考中":speech?.kind==="preparing"?"准备发言":speech?.kind==="human"?"等待发言":speech?.previous ? "刚才发言" : "发言") : featured.alive?"特写":"已离席",
      speaking && affect ? affect : publicAffect(v,featured),speaking)}
    {target && "target" in shot && lens(target,"被点名",shot.affect)}
  </div>;
}

export function Director(props:Props) {
  const {v,auto,onMode}=props;
  const [id,setId]=useState("");
  const [open,setOpen]=useState(false);
  const panel=useRef<HTMLDivElement>(null);
  const toggle=useRef<HTMLButtonElement>(null);
  const pinned=!auto ? v.players.find(p=>p.id===id) : undefined;
  useEffect(()=>{ if(auto) setId(""); },[auto]);
  useEffect(()=>{ if(props.blocked && !props.auto) setOpen(false); },[props.blocked,props.auto]);
  useEffect(()=>{
    if(!open) return;
    const away=(e:Event)=>{ if (!panel.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown",away);
    document.addEventListener("focusin",away);
    return ()=>{document.removeEventListener("pointerdown",away); document.removeEventListener("focusin",away);};
  },[open]);
  function select(mode:boolean,player="") {
    onMode(mode); setId(player); setOpen(false);
    if (player) toggle.current?.focus();
  }
  return <>
    {props.blocked || (!auto && !pinned) ? props.children :
      <Framing {...props} key={auto ? props.turn : "fixed"} pinned={pinned}/>}
    <div className="camera-tools" ref={panel} role="group" aria-label="镜头控制" onKeyDown={e=>{
      if(open && e.key==="Escape"){e.stopPropagation();setOpen(false);toggle.current?.focus();}
    }}>
      <button type="button" aria-pressed={auto} disabled={props.motion==="off"}
        title={props.motion==="off" ? "在设置中开启演出动画后可用" : undefined} onClick={()=>select(true)}>自动导演</button>
      <button type="button" aria-pressed={!auto && !pinned} onClick={()=>select(false)}>全桌</button>
      <button type="button" aria-expanded={open} aria-pressed={!!pinned} ref={toggle}
        onClick={()=>setOpen(!open)}>特写{pinned?" "+pinned.seat:""} ▾</button>
      <div hidden={!open} inert={!open} className="camera-choices" role="group" aria-label="自由观战">
        {v.players.map(p=><button type="button" key={p.id} aria-pressed={p.id===pinned?.id}
          onClick={()=>select(false,p.id)}>{label(p)}</button>)}
      </div>
    </div>
  </>;
}
