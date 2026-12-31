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
