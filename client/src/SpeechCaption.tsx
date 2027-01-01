import { usePlayhead, type PlaybackClock } from "./playback-clock";
import { useLayoutEffect, useRef, useState } from "react";
import { Emphasized, type SeatMention } from "./speech-mark";
import { naturalSeats } from "./viewpoint";
import type { Monologue } from "../../server/engine";
import { AsideLine } from "./Monologues";
import { Avatar, agentLabel } from "./Avatar";
import type { Mouth } from "./face-sprites";
import { AnimatedBust } from "./AnimatedBust";
import { layouts } from "./face-layout";
import type { Affect } from "./performance";
import { bustFor, speechExpression, portraits, portraitUrl } from "./portraits";
import type { View } from "./view-types";
import { PrivateNightLabel } from "./ui-v2/NightTheatre";

type Props = {
  player: View["players"][number];
  index: number;
  line?: Monologue;
  speech: { mouth?:Mouth; kind: string; text: string; live: boolean; previous: boolean };
  prior?:string;
  replay: boolean;
  showArt?: boolean;
  motion?: "full" | "simple" | "off";
  affect?: Affect;
  clock?: PlaybackClock;
  playing?: boolean;
  seats: SeatMention[];
  onSelect: (id: string) => void;
};

export function SpeechCaption({ prior, player, index, line, speech, replay, seats, onSelect, showArt = true, motion = "off", affect, clock, playing }: Props) {
  const elapsed = usePlayhead(clock);
  const spoken = clock && (playing || elapsed > 0) ? clock.script(elapsed) : speech;
  const progress = clock && playing && motion === "full" && speech.text.length
    ? spoken.text.length / speech.text.length : undefined;
  const [failedUrl, setFailedUrl] = useState<string>();
  const face = player.portrait ?? player.name;
  const waiting=["thinking","human","preparing"].includes(speech.kind);
  const expression = speechExpression(waiting||speech.previous);
  const layout = motion !== "off" && layouts[portraits.get(face) ?? ""];
  const { url: bust, flip } = bustFor(face, layout ? "idle" : expression);
  const showBust = showArt && bust && bust !== failedUrl;
  const farewell = speech.kind === "lastWords";
  const action = farewell ? "遗言" : speech.kind === "wolfDiscuss" ? "狼人私聊" : "发言";
  const status = speech.previous ? "刚才" : replay ? "回放" : "正在";
  return (
    <section className={"speech-caption" + (showBust ? " has-bust" : "") + (farewell ? " is-farewell" : "")} aria-label="发言字幕">
      <button type="button" onClick={() => onSelect(player.id)} aria-label={player.name + "的身份卡与记录"}>
        {showBust && layout ? (
          <AnimatedBust key={replay ? bust + speech.text : bust} src={bust} face={layout} flip={flip} emotion={line?.emotion ?? affect}
            text={spoken.text} mouth={speech.mouth} live={spoken.live && (!replay || !!playing)} animate={motion === "full"}
            onError={() => setFailedUrl(bust)} />
        ) : showBust ? (
          <img key={bust} src={bust} alt="" draggable={false} onError={() => setFailedUrl(bust)}
            className={flip ? "face-right" : undefined} />
        ) : (
          <Avatar name={face} expression={expression} agent={player.agent} index={index} color={player.color} />
        )}
        {showBust && <img className="caption-medallion" src={portraitUrl(face)} alt="" draggable={false} />}
      </button>
      <div>
        <header>
          <strong>{String(player.seat ?? index + 1).padStart(2, "0")} · {player.name}</strong>
          <span>{waiting?(speech.kind==="human"?"等待真人发言":speech.kind==="preparing"?"准备发言":"思考中"):status+action}</span>
          <small>{agentLabel(player, index)}</small>
        </header>
        {waiting ? <Thought key={speech.kind} prior={prior} kind={speech.kind} style={player.style} motion={motion}/> :
        <RevealedSpeech progress={progress} key={replay ? speech.text : "live"} text={speech.text} live={speech.live} seats={seats} onSelect={onSelect} />}
        {!waiting && line && <AsideLine line={line} />}
      </div>
    </section>
  );
}

// The session owns the display clock so a fast model cannot advance the turn early.
function RevealedSpeech({ text, live, progress, seats, onSelect }: { text: string; live: boolean; progress?: number } & Pick<Props, "seats" | "onSelect">) {
  const paragraph = useRef<HTMLParagraphElement>(null);
  const follow = useRef(true);
  const autoTop = useRef(0);
  useLayoutEffect(() => {
    const el = paragraph.current;
    if (!el || !follow.current || (!live && progress === undefined)) return;
    if (el.scrollHeight <= el.clientHeight) return;
    if (live) {
      el.scrollTop = el.scrollHeight;
    } else if (progress !== undefined) {
      // Keep the full replay transcript selectable. Move one line at a time.
      const row = parseFloat(getComputedStyle(el).lineHeight);
      const lines = Math.round(el.scrollHeight / row);
      const center = Math.floor(el.clientHeight / row / 2);
      const top = Math.max(0, Math.floor(lines * progress) - center) * row;
      if (Math.abs(top - el.scrollTop) > 1) el.scrollTop = top;
    }
    autoTop.current = el.scrollTop;
  }, [text, live, progress]);
  return (
    <p ref={paragraph} tabIndex={0} aria-live={live ? "off" : "polite"}
      onScroll={({ currentTarget: el }) => {
        if (!live && Math.abs(el.scrollTop - autoTop.current) <= 1) return;
        follow.current = live && el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}>
      <Emphasized text={naturalSeats(text)} mentions={{ seats, onSelect }} />
      {live && <i className="stream-caret" aria-hidden="true" />}
    </p>
  );
}

function Thought({prior,kind,style,motion}:{prior?:string;kind:string;style:string;motion:string}){
  const [phase,setPhase]=useState(0);
  useLayoutEffect(()=>{
    const timers=[2400,8000,25000].map((ms,i)=>setTimeout(()=>setPhase(i+1),ms));
    return ()=>timers.forEach(clearTimeout);
  },[]);
  const hint=/时间|归纳/.test(style)?"在梳理事情的先后顺序":/证据|谨慎/.test(style)?"在核对刚才的说法":/直接|直率/.test(style)?"准备回应":"在组织语言";
  const message=kind==="human"?"等待对方提交发言":phase===3?"仍在等待响应，可以暂停":kind==="preparing"?"正在准备声音":phase===2&&prior?"上位发言  ·  「"+(Array.from(prior).length>44?"…":"")+Array.from(prior).slice(-44).join("")+"」":phase?hint:"正在整理思路";
  return <p role="status" className="thinking-line" data-motion={motion}><span aria-hidden="true"><i/><i/><i/></span>{message}</p>
}

/** UI 2.0 reading surface shares the same session speech, playback clock, mention
 * handlers and waiting animation as the legacy subtitle; it never fetches text. */
export function DaySpeechReader({player,index,speech,line,prior,replay,seats,onSelect,clock,playing,motion="off",showModel=true,
  follow,onFollow,turnKey,privateNight=false}: Props & {privateNight?:boolean;showModel?:boolean;follow:boolean;onFollow:(next:boolean)=>void;turnKey:string}) {
  const elapsed=usePlayhead(clock);
  const spoken=clock && (playing || elapsed>0) ? clock.script(elapsed) : speech;
  const scroll=useRef<HTMLDivElement>(null);
  const automatic=useRef(false);
  const lastTop=useRef(0);
  const turn=useRef(turnKey);
  const previous=useRef({playerId:player.id,text:speech.text});
  const [held,setHeld]=useState(false);
  const waiting=["thinking","human","preparing"].includes(speech.kind);
  const status=waiting ? speech.kind==="human"?"等待发言":speech.kind==="preparing"?"准备发言":"思考中" :
    speech.previous?"上一段"+(speech.kind==="lastWords"?"遗言":"发言"):
      replay?"发言回放":speech.live?"发言中":speech.kind==="lastWords"?"遗言":"发言";
  const progress=clock && playing && motion!=="off" && speech.text.length ? spoken.text.length/speech.text.length : undefined;
  useLayoutEffect(()=>{
    const el=scroll.current;
    if(!el)return;
    const changed=turn.current!==turnKey;
    const sameCompletion=changed && previous.current.playerId===player.id && !waiting && speech.previous &&
      speech.text.startsWith(previous.current.text);
    previous.current={playerId:player.id,text:speech.text};
    if(changed){
      turn.current=turnKey;
      if(!sameCompletion){
        setHeld(false);
        // Resetting the pane is programmatic, not a manual scroll away
        // from the live speaker. Preserve following across long turns.
        if(el.scrollTop>0){automatic.current=true;el.scrollTop=0;lastTop.current=el.scrollTop;}
      }
    }
    if(!follow || (held&&(!changed||sameCompletion)) || waiting)return;
    const max=Math.max(0,el.scrollHeight-el.clientHeight);
    const top=progress!==undefined ? Math.max(0,Math.min(max,el.scrollHeight*progress-el.clientHeight*.62)) : speech.live ? max : el.scrollTop;
    if(Math.abs(top-el.scrollTop)>1){automatic.current=true;el.scrollTop=top;lastTop.current=el.scrollTop;}
  },[speech.text,speech.live,speech.previous,player.id,progress,follow,held,waiting,turnKey]);
  return <section className="moon-day-reader" aria-label={privateNight?"夜间私密发言":"当前发言"}>
    {privateNight && <div className="moon-night-action-heading"><span>狼队发言</span><PrivateNightLabel/></div>}
    <header className="moon-reader-speaker">
      <button type="button" className="moon-reader-portrait" aria-label={player.name+"的身份卡与记录"} onClick={()=>onSelect(player.id)}>
        <Avatar name={player.portrait??player.name} agent={player.agent} index={index} color={player.color} />
      </button>
      <div className="moon-reader-name"><strong>{String(player.seat??index+1).padStart(2,"0")} {player.name}</strong>{showModel && <small>{agentLabel(player,index)}</small>}</div>
      <span className="moon-reader-state" data-live={speech.live} role="status"><i aria-hidden="true"/>{status}</span>
    </header>
    <div className="moon-reader-scroll" tabIndex={0} ref={scroll} aria-label="发言正文"
      onScroll={e=>{
        const el=e.currentTarget;
        if(automatic.current&&Math.abs(el.scrollTop-lastTop.current)<=1){automatic.current=false;return;}
        automatic.current=false;
        if(follow)setHeld(el.scrollHeight-el.scrollTop-el.clientHeight>24);
      }}>
      {waiting?<Thought key={speech.kind} prior={prior} kind={speech.kind} style={player.style} motion={motion}/>:
        <>
          <div className="moon-reader-text" aria-live={speech.live?"off":"polite"}>
            <Emphasized text={naturalSeats(speech.text)} mentions={{seats,onSelect}}/>
            {speech.live&&<i className="stream-caret" aria-hidden="true"/>}
          </div>
          {line&&<AsideLine line={line}/>}
        </>}
    </div>
    <footer className="moon-reader-footer">
      {held&&follow&&<button type="button" className="moon-reader-resume" onClick={()=>{setHeld(false);if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;}}>回到最新发言 ↓</button>}
      <button type="button" className="moon-follow-toggle" role="switch" aria-checked={follow}
        onClick={()=>{setHeld(false);onFollow(!follow);}}>自动跟随 <span aria-hidden="true"><i/></span></button>
    </footer>
  </section>;
}
