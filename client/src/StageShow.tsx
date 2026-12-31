import { ballotTime } from "./score";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { closeBallot, shotDuration, stageScenes, type Scene } from "../../shared/stage-scenes";
import { ROLE_NAMES } from "../../shared/boards";
import { cardImage } from "./IdentityCards";
import { portraitUrl } from "./portraits";
import { api } from "./api";
import type { View } from "./view-types";

type Player = View["players"][number];
type Show = { index:number; game: string; cue?: number; scenes: Scene[]; cursor: number; replay: boolean };
const vars = (values: Record<string,string | number>) => values as CSSProperties;
const seat = (p: Player) => String(p.seat ?? Number(p.id.slice(1))).padStart(2,"0");

function release(game: string, cue: number) {
  // The server also has a finite timeout for a disconnected viewer.
  void api("stage-complete", { id:game, cue }).catch(() => {});
}

export function useStageShow(v: View | null, replay: boolean, playing: boolean, motion: string, entered: boolean) {
  const [show, setShow] = useState<Show>();
  const seen = useRef("");
  const last = useRef<{ game:string; frame:number; event:number; replay:boolean } | undefined>(undefined);
  const done = useCallback(() => {
    if (show?.cue !== undefined) release(show.game,show.cue);
    setShow(undefined);
  }, [show]);

  useLayoutEffect(() => {
    const prev = last.current;
    if (!entered || !v) {
      last.current = undefined;
      setShow(undefined);
      return;
    }
    const game = v.id;
    const frame = v.cursor;
    last.current = {game,frame,event:v.events.at(-1)?.id ?? -1,replay};
    // A terminal shot can finish locally even if the server releases its wait early.
    const finishing = show?.scenes[show.index].kind==="victory" && v.stageCue===undefined;
    if (show && (game !== show.game || replay !== show.replay || frame !== show.cursor ||
      motion === "off" || (!replay && !finishing && v.stageCue !== show.cue))) done();
    if (replay) {
      if (motion === "off" || !playing || !prev?.replay || prev.game !== game || frame !== prev.frame + 1) return;
      const scenes = stageScenes(v.events.filter(e => e.id > prev.event), v.players.length, v.result)
        .filter(scene => scene.kind !== "burst");
      if (scenes.length) setShow({index:0,game, scenes, cursor:frame, replay});
    } else if (v.stageCue !== undefined) {
      const cue = v.stageCue;
      const key = game + ":" + cue;
      if (seen.current === key) return;
      seen.current = key;
      const scenes = stageScenes(v.events.filter(e => e.id >= cue), v.players.length, v.result);
      if (!scenes.length || motion === "off") release(game,cue);
      else setShow({index:0,game, cue, scenes, cursor:frame, replay});
    }
  }, [v?.id, v?.cursor, v?.stageCue, replay, playing, motion, entered]);
  const next = useCallback((index?:number)=>setShow(s=>s && {...s,index:index ?? s.index+1}),[]);
  return { show, done, next };
}

function MoonSeal({sun=false}:{sun?:boolean}) {
  return <svg className="show-seal" viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor">
    <circle cx="60" cy="60" r="47" strokeDasharray="1 4"/>
    <circle cx="60" cy="60" r="41"/>
    {Array.from({length:8},(_,i)=><path key={i} transform={`rotate(${45*i} 60 60)`}
      d="M60 2 63 12 60 21 57 12Z" fill="currentColor"/>)}
    {sun ? <><circle cx="60" cy="60" r="18" fill="currentColor"/>
      {Array.from({length:16},(_,i)=><path key={i} transform={`rotate(${22.5*i} 60 60)`} d="M60 27V37" strokeWidth="2"/>)}</>
      : <path fill="currentColor" d="M67 31a29 29 0 1 0 21 38A26 26 0 0 1 67 31ZM74 42l3 9 8 3-8 3-3 9-3-9-8-3 8-3Z"/>}
  </svg>;
}

function Portrait({p,large=false}:{p:Player; large?:boolean}) {
  const url=portraitUrl(p.portrait ?? p.name,large ? "idle-bust" : "idle");
  const [failed,setFailed]=useState(false);
  return url && !failed ? <img src={url} alt="" onError={()=>setFailed(true)} /> : <b>{p.name.slice(0,1)}</b>;
}

function Deal({players,god}:{players:Player[];god:boolean}) {
  return <>
    <header><small>序　幕</small><h2>身份发放</h2></header>
    <div className="deal-rows" data-count={players.length}>
      {players.map((p,i)=>{
        const role=god ? p.role : undefined;
        return <div key={p.id} className="deal-seat" style={vars({"--i":i, "--total":players.length})}>
          <div className={"deal-card"+(role ? " flip" : "")}>
            <div className="deal-back"><MoonSeal/></div>
            {role && <div className="deal-face"><img src={cardImage(role)} alt=""/><strong>{ROLE_NAMES[role]}</strong></div>}
          </div>
          <span>{seat(p)} · {p.name}</span>
        </div>;
      })}
    </div>
  </>;
}

type BallotScene = Extract<Scene,{kind:"ballot"}>;
export function countVotes(scene:BallotScene, shown:number, sheriff:string|null) {
  const totals = new Map<string,number>();
  for (const {voter,target} of scene.votes.slice(0,shown)) {
    const key=target ?? "";
    totals.set(key,(totals.get(key) ?? 0) + (target && voter===sheriff ? 1.5 : 1));
  }
  return [...totals].sort((a,b)=>b[1]-a[1]);
}

function BallotReveal({scene,v,simple,rate,directed}:{scene:BallotScene;v:View;simple:boolean;rate:number;directed:boolean}) {
  const [shown,setShown]=useState(0);
  const count=scene.votes.length;
  const slow=directed && !simple && closeBallot(scene.votes,v.sheriff);
  const [waiting,setWaiting]=useState(false);
  const suspense=slow && waiting && shown===count-1;
  useEffect(()=>{
    const timers=scene.votes.map((_,i)=>setTimeout(()=>setShown(i+1),
      ballotTime(i,simple,slow && i===count-1)/rate));
    if (slow) timers.push(setTimeout(()=>setWaiting(true),(700+(count-1)*630)/rate));
    return ()=>timers.forEach(clearTimeout);
  },[scene,simple,rate,slow]);
  const vote=scene.votes[suspense ? shown : shown-1];
  const player=(id:string|null)=>v.players.find(p=>p.id===id);
  const voter=vote && player(vote.voter);
  const target=!suspense && vote && player(vote.target);
  const weighted=!!target && voter?.id===v.sheriff;
  return <>
    <header><small>第 {scene.round} 日　·　{scene.runoff ? "平票重投" : "放逐投票"}</small>
      <h2>{shown===count ? scene.result : suspense ? "关键一票" : "逐票揭晓"}</h2></header>
    <div className={"show-vote"+(suspense ? " suspense" : "")} key={suspense ? "suspense" : shown}>
      {voter ? <>
        <div><Portrait p={voter}/><strong>{seat(voter)} · {voter.name}</strong></div>
        <span>{weighted ? "警长票 ×1.5" : "投给"}<svg viewBox="0 0 120 20" aria-hidden="true">
          <path d="M0 10 96 8 90 1 120 10 90 19 96 12Z" fill="currentColor"/></svg></span>
        <div>{suspense ? <><b>？</b><strong>待揭晓</strong></> : target ? <><Portrait p={target}/><strong>{seat(target)} · {target.name}</strong></>
          : <><b>—</b><strong>弃票</strong></>}</div>
      </> : <MoonSeal/>}
    </div>
    <div className="vote-stubs" aria-label={`已揭晓 ${shown} / ${count} 票`}>
      {scene.votes.map(({voter,target},i)=><div key={voter} className={i<shown ? "opened" : ""}>
        <small>{player(voter) ? seat(player(voter)!) : "?"}</small>
        <b>{i>=shown ? "✦" : target && player(target) ? seat(player(target)!) : "弃"}</b>
      </div>)}
    </div>
    <div className="vote-totals">{countVotes(scene,shown,v.sheriff).map(([id,n])=>
      <span key={id}>{id && player(id) ? seat(player(id)!)+"号" : "弃票"} <b>{n}</b></span>)}</div>
  </>;
}

function Victory({scene,players}:{scene:Extract<Scene,{kind:"victory"}>;players:Player[]}) {
  const good=scene.winner==="good";
  const winners=players.filter(p=>p.role && (p.role==="wolf" || p.role==="wolfKing")!==good);
  return <>
    <div className="victory-title" aria-live="polite">
      <MoonSeal sun={good}/>
      <small>终局　·　第 {scene.round} 日</small>
      <h2>{good ? "好人阵营胜利" : "狼人阵营胜利"}</h2>
    </div>
    <div className="victory-cast" aria-label="获胜成员" style={vars({"--count":winners.length})}>
      {winners.map((p,i)=><div key={p.id} className="victory-member" style={vars({"--i":i})}>
        <Portrait p={p} large/>
        <strong>{p.name}</strong>
        <small>{seat(p)} · {ROLE_NAMES[p.role!]}</small>
      </div>)}
    </div>
  </>;
}

export function SceneContent({scene,v,god,simple,rate,directed=false,hosted=false}:{hosted?:boolean;directed?:boolean;scene:Scene;v:View;god:boolean;simple:boolean;rate:number}) {
  if (scene.kind==="victory") return <Victory players={v.players} scene={scene}/>;
  if (scene.kind==="deal") return <Deal players={v.players} god={god}/>;
  if (scene.kind==="ballot") return <BallotReveal directed={directed} scene={scene} v={v} simple={simple} rate={rate}/>;
  if (scene.kind==="departure") return <>
    <div className="departures">{scene.ids.map(id=>{
      const p=v.players.find(p=>p.id===id);
      return p && <figure key={id}><Portrait p={p} large/><figcaption>{seat(p)} · {p.name}</figcaption></figure>;
    })}</div>
    <header><small>第 {scene.round} 日</small><h2>{scene.title}</h2></header>
  </>;
  const dawn=scene.kind==="dawn";
  return <header><span className="show-seal night-medallion" data-icon={dawn?"sun":"moon"} aria-hidden="true"/><small>第 {scene.round} {dawn ? "日" : "夜"}</small>
    <h2>{hosted ? (dawn ? "晨光初现" : "夜幕降临") : (dawn ? "天亮了，请睁眼" : "天黑请闭眼")}</h2></header>;
}

export function StageShow({show,next,v,god,simple,rate,done,directed=false,hosted=false}:{
  hosted?:boolean;
  directed?:boolean;
  show:Show;next:(index?:number)=>void;v:View;god:boolean;simple:boolean;rate:number;done:()=>void;
}) {
  const index=show.index;
  const scene=show.scenes[index];
  const dialog=useRef<HTMLDialogElement>(null);
  const burst=scene.kind==="burst";
  useLayoutEffect(()=>{
    const el=dialog.current;
    if (!el || burst) return;
    el.showModal();
    return ()=>el.close();
  },[burst]);
  useEffect(()=>{
    const timer=setTimeout(()=>{
      if (index+1===show.scenes.length) done();
      else next();
    },scene.kind==="burst" && simple ? 0 : shotDuration(scene,simple,directed,v.sheriff)/rate);
    return ()=>clearTimeout(timer);
  },[scene,show,index,done,next,rate,simple,directed,v.sheriff]);
  if (scene.kind==="burst") return null;
  const finale=show.scenes.findIndex(s=>s.kind==="victory");
  const skip=finale>index ? ()=>next(finale) : done;
  return <dialog ref={dialog} className={"stage-show"+(simple ? " simple" : "")}
    aria-label="对局演出" onCancel={e=>{e.preventDefault();skip();}} style={vars({"--rate":rate})}>
    <section className={"show-scene show-"+scene.kind+(scene.kind==="victory" ? " "+scene.winner : "")+(directed && !simple ? " directed" : "")} key={index}>
      <div className="show-dust" aria-hidden="true">{Array.from({length:24},(_,i)=>
        <i key={i} style={vars({"--x":(i*37)%100+"%","--y":(i*61)%100+"%","--lag":-(i%7)*.35+"s"})}/>)}</div>
      <SceneContent hosted={hosted} directed={directed} scene={scene} v={v} god={god} simple={simple} rate={rate}/>
    </section>
    <button type="button" onClick={skip}>{scene.kind==="victory" ? "继续" : finale>index ? "查看胜方" : "跳过演出"} <span aria-hidden="true">»</span></button>
  </dialog>;
}
