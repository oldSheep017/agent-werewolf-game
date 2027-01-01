import { createPortal } from "react-dom";
import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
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
import type { NightFocus } from "./ui-v2/NightTheatre";
import { cameraMenuPlacement } from "./ui-v2/camera-menu";

type Player=View["players"][number];
type Speech={mouth?:Mouth;playerId:string;kind:string;text:string;live:boolean;previous:boolean};
type Props={
  v:View; seats:SeatMention[]; speech?:Speech|null; affect?:Affect;
  auto:boolean; onMode:(auto:boolean)=>void; onSelect:(id:string)=>void;
  motion:string; art:boolean; blocked:boolean; clock?:PlaybackClock; playing:boolean;
  turn:string; children:ReactNode;
  autoContent?:ReactNode; compact?:boolean; controlsHost?:HTMLElement|null; nightMode?:boolean; nightFocus?:NightFocus;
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

function Framing({v,speech,seats,affect,auto,art,motion,clock,playing,onSelect,children,pinned,compact,nightMode,nightFocus}:
  Props & {pinned?:Player}) {
  const speaker=v.players.find(p=>p.id===speech?.playerId);
  const replayMs=usePlayhead(clock);
  const [liveMs,setLiveMs]=useState(0);
  const elapsed=clock ? replayMs : liveMs;
  const running=!!speaker && !(compact && speech?.previous) && (clock ? playing : v.running);
  useEffect(()=>{
    if (clock || !running || !auto || motion==="off") return;
    const start=performance.now()-liveMs;
    const timer=setInterval(()=>setLiveMs(performance.now()-start),100);
    return ()=>clearInterval(timer);
  },[running,auto,clock,motion]);
  const line=clock && (elapsed>0 || playing) ? clock.script(elapsed) : speech;
  const call=useMemo(()=>!nightMode && auto && motion==="full" && speaker && speech?.kind!=="lastWords" && !(compact && speech?.previous) && line ? latestCall(line.text,seats,speaker.id) : undefined,
    [nightMode,auto,motion,speech?.kind,speech?.previous,compact,speaker?.id,line?.text,seats]);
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
  const originalShot:Shot=auto && speaker && speech && motion!=="off"
    ? chooseShot(elapsed,speech.kind==="lastWords",cut && target && motion==="full" ? {
      target:target.id,phrase:cut.phrase,
      since:elapsed-cut.at,style:target.style,base:publicAffect(v,target),
    } : undefined) : {kind:"table"};
  // In the day theatre, one player owns the floor. Keep their shot while
  // speaking; a named listener can share the frame but never appears to speak.
  const shot:Shot=compact && auto && speaker && speech && motion!=="off"
    ? originalShot.kind==="table" ? {kind:speech.kind==="lastWords"?"farewell":"speaker"}
      : originalShot.kind==="reaction" ? {...originalShot,kind:"duet"} : originalShot
    : originalShot;
  const lens=(p:Player,action:string,mood:Affect,talking=false)=>
    <Lens key={p.id} p={p} index={v.players.indexOf(p)} action={action} affect={mood}
      mouth={talking ? speech?.mouth : undefined} text={talking ? line?.text ?? "" : ""} live={talking && running && !!line?.live}
      art={art} motion={motion} onSelect={onSelect}/>;
  if (nightMode && auto) {
    if (!nightFocus || motion==="off") return children;
    const participants=nightFocus.ids.flatMap(id=>v.players.filter(p=>p.id===id && p.alive));
    if (!participants.length) return children;
    return <div className={"camera-shot "+(nightFocus.group?"shot-night-group":"shot-night-action")} data-count={participants.length} data-animate={motion==="full"} data-playing={running}>
      <div className="moon-night-scene-label"><span>{nightFocus.title}</span><small>私密行动</small></div>
      {participants.map(p=>{
        const actor=p.id===nightFocus.actorId;
        const talking=actor && p.id===speaker?.id && !!speech && !["thinking","human","preparing"].includes(speech.kind);
        const action=talking ? speech.previous?"上一段发言":"狼队发言" : actor ? (speech?.kind==="thinking"?"思考中":"当前行动") : "狼队同伴";
        return lens(p,action,talking && affect ? affect : publicAffect(v,p),talking);
      })}
    </div>;
  }
  const featured=auto ? speaker : pinned;
  if (!featured || (auto && shot.kind==="table")) return children;
  const speaking=featured.id===speaker?.id;
  const kind=auto ? shot.kind : "fixed";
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
  const choices=useRef<HTMLDivElement>(null);
  const choicesId=useId();
  const pinned=!auto ? v.players.find(p=>p.id===id) : undefined;
  useEffect(()=>{ if(auto) setId(""); },[auto]);
  useEffect(()=>{ setOpen(false); },[props.compact]);
  useEffect(()=>{ if(props.blocked && !props.auto) setOpen(false); },[props.blocked,props.auto]);
  useEffect(()=>{
    if(!open) return;
    const away=(e:Event)=>{ if (!panel.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown",away);
    document.addEventListener("focusin",away);
    return ()=>{document.removeEventListener("pointerdown",away); document.removeEventListener("focusin",away);};
  },[open]);
  useLayoutEffect(()=>{
    if(!props.compact || !open) return;
    const host=panel.current, menu=choices.current;
    if(!host || !menu) return;
    let frame=0;
    const measure=()=>{
      const rect=host.getBoundingClientRect();
      const zoom=host.offsetWidth>0 ? rect.width/host.offsetWidth : 1;
      const view=window.visualViewport;
      const left=view?.offsetLeft??0, top=view?.offsetTop??0;
      const viewWidth=view?.width??document.documentElement.clientWidth;
      const viewHeight=view?.height??window.innerHeight;
      if(rect.bottom<=top || rect.top>=top+viewHeight || rect.right<=left || rect.left>=left+viewWidth){
        setOpen(false);return;
      }
      // Cap by the visual viewport as well as the layout viewport (e.g.
      // pinch zoom), then read the unanimated box dimensions.
      menu.style.setProperty("--moon-menu-width",Math.max(0,viewWidth/zoom-16)+"px");
      const placement=cameraMenuPlacement({
        viewport:{left,top,right:left+viewWidth,bottom:top+viewHeight},
        anchor:{left:rect.left+host.clientLeft*zoom,top:rect.top,right:rect.right,bottom:rect.bottom},
        panelWidth:menu.offsetWidth*zoom,panelHeight:(menu.scrollHeight+menu.offsetHeight-menu.clientHeight)*zoom,zoom,
      });
      menu.dataset.side=placement.side;
      menu.style.setProperty("--moon-menu-x",placement.offset+"px");
      menu.style.setProperty("--moon-menu-height",placement.maxHeight+"px");
    };
    const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure);};
    measure();
    const observer=typeof ResizeObserver==="undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(host);
    const bar=host.closest(".control-bar");
    if(bar) observer?.observe(bar);
    window.addEventListener("resize",schedule);
    window.addEventListener("scroll",schedule,true);
    window.visualViewport?.addEventListener("resize",schedule);
    window.visualViewport?.addEventListener("scroll",schedule);
    return ()=>{
      cancelAnimationFrame(frame);observer?.disconnect();
      window.removeEventListener("resize",schedule);window.removeEventListener("scroll",schedule,true);
      window.visualViewport?.removeEventListener("resize",schedule);
      window.visualViewport?.removeEventListener("scroll",schedule);
    };
  },[open,props.compact,props.controlsHost,v.players.length]);
  function select(mode:boolean,player="") {
    onMode(mode); setId(player); setOpen(false);
    if (props.compact || player) toggle.current?.focus();
  }
  const cameraControls=<div className={"camera-tools"+(props.compact?" moon-camera-menu":"")} ref={panel} role="group" aria-label="镜头控制" onKeyDown={e=>{
      if(open && e.key==="Escape"){e.stopPropagation();setOpen(false);toggle.current?.focus();}
    }}>
      {props.compact ? <>
        <button className="moon-camera-trigger" type="button" ref={toggle} aria-expanded={open} aria-controls={choicesId} onClick={()=>setOpen(!open)}>
          <span aria-hidden="true">◉</span> {auto?"自动导演":pinned?"特写 "+pinned.seat:"全桌"} <span aria-hidden="true">▾</span>
        </button>
        <div ref={choices} id={choicesId} hidden={!open} inert={!open} className="camera-choices moon-camera-choices" role="group" aria-label="镜头选择">
          <button type="button" aria-pressed={auto} disabled={props.motion==="off"&&!props.autoContent} onClick={()=>select(true)}>自动导演</button>
          <button type="button" aria-pressed={!auto&&!pinned} onClick={()=>select(false)}>全桌</button>
          {v.players.map(p=><button type="button" key={p.id} aria-pressed={p.id===pinned?.id}
            onClick={()=>select(false,p.id)} title={label(p)}>{label(p)}</button>)}
        </div>
      </> : <>
        <button type="button" aria-pressed={auto} disabled={props.motion==="off"}
          title={props.motion==="off" ? "在设置中开启演出动画后可用" : undefined} onClick={()=>select(true)}>自动导演</button>
        <button type="button" aria-pressed={!auto && !pinned} onClick={()=>select(false)}>全桌</button>
        <button type="button" aria-expanded={open} aria-pressed={!!pinned} ref={toggle}
          onClick={()=>setOpen(!open)}>特写{pinned?" "+pinned.seat:""} ▾</button>
        <div hidden={!open} inert={!open} className="camera-choices" role="group" aria-label="自由观战">
          {v.players.map(p=><button type="button" key={p.id} aria-pressed={p.id===pinned?.id}
            onClick={()=>select(false,p.id)}>{label(p)}</button>)}
        </div>
      </>}
    </div>;
  return <>
    {props.blocked || (!auto && !pinned) ? props.children : auto && props.autoContent ? props.autoContent :
      <Framing {...props} key={auto ? props.turn : "fixed"} pinned={pinned}/>}
    {props.compact&&props.controlsHost?createPortal(cameraControls,props.controlsHost):cameraControls}
  </>;
}
