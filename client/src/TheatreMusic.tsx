import { useEffect, useRef, useState } from "react";
import Slider from "@mui/material/Slider";
import type { SettingProps } from "./SettingsCenter";

import { score, songUrl, titles, type Song } from "./score";
import { useStageAudio, type StageAudio } from "./useStageAudio";

type Props = Pick<SettingProps, "prefs" | "update"> & { stage?:StageAudio; speaking?:boolean; preparing?:boolean };

export function TheatreMusic({ stage, prefs, update, speaking, preparing }: Props) {
  const [away, setAway] = useState(() => document.hidden || !document.hasFocus());
  const [blocked, setBlocked] = useState(false);
  const [finished, setFinished] = useState("");
  const tracks = useRef(new Set<HTMLAudioElement>());
  const current = useRef<HTMLAudioElement | null>(null);
  const game=stage?.v.id;
  const scene=stage ? score(stage.v.stage,stage.v.taskKind,stage.v.result,stage.scene) : "lobby";
  const victory=scene==="good" || scene==="wolves";
  const victoryKey=game+":"+scene;
  const review=stage?.review && (!victory || !prefs.review) || (victory && finished===victoryKey);
  const song:Song = !stage ? "lobby" : prefs.track==="day" || prefs.track==="night" ? prefs.track
    : review ? "review" : scene;
  useEffect(()=>{
    if(!victory){setFinished("");return;}
    if(!stage?.review)return;
    // Let an automatic review open over the victory fanfare. A manual review switches immediately.
    if(!prefs.review){setFinished(victoryKey);return;}
    const timer=setTimeout(()=>setFinished(victoryKey),6000);
    return ()=>clearTimeout(timer);
  },[victory,victoryKey,stage?.review,prefs.review]);
  const [studio, setStudio] = useState(false);
  useEffect(() => {
    const onStudio = (e:Event) => setStudio((e as CustomEvent<boolean>).detail);
    window.addEventListener("theatre-studio",onStudio);
    return () => window.removeEventListener("theatre-studio",onStudio);
  }, []);
  const muted = studio || (prefs.muteAway && away);
  const level = prefs.master * prefs.volume / 10000 * (speaking ? .32 : 1);
  useEffect(() => {
    const sync = () => setAway(document.hidden || !document.hasFocus());
    window.addEventListener("blur", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("blur", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  useStageAudio(stage,prefs,muted,!!speaking);

  // Keep only the current track and the tail of the outgoing one, so a new
  // victory or ballot always begins on the first beat.
  useEffect(()=>{
    const audio=tracks.current;
    return ()=>{for(const track of audio)track.pause();audio.clear();};
  },[]);
  useEffect(()=>{
    setBlocked(false);
    if(!prefs.music){
      for(const track of tracks.current)track.pause();
      tracks.current.clear();
      current.current=null;
      return;
    }
    const track=new Audio(songUrl(song));
    track.loop=song!=="good" && song!=="wolves";
    track.volume=0;
    if(!track.loop)track.onended=()=>setFinished(game+":"+song);
    tracks.current.add(track);
    current.current=track;
    let disposed=false;
    function play(){
      void track.play().then(()=>{if(!disposed)setBlocked(false);}).catch(()=>{
        if(disposed)return;
        setBlocked(true);
        window.addEventListener("pointerdown",play,{once:true});
      });
    }
    play();
    return ()=>{
      disposed=true;
      track.onended=null;
      window.removeEventListener("pointerdown",play);
    };
  },[song,prefs.music,game]);

  useEffect(()=>{
    const start=Array.from(tracks.current,a=>({a,volume:a.volume}));
    if(!start.length)return;
    for(const {a} of start)a.muted=muted || !level;
    const began=performance.now();
    const timer=setInterval(()=>{
      const mix=Math.min(1,(performance.now()-began)/600);
      for(const {a,volume} of start){
        const target=a===current.current ? level : 0;
        a.volume=Math.max(0,Math.min(1,volume+(target-volume)*mix));
        if(mix===1 && a!==current.current){a.pause();tracks.current.delete(a);}
      }
      if(mix===1)clearInterval(timer);
    },40);
    return ()=>clearInterval(timer);
  },[level,song,muted,prefs.music,game]);
  if (!stage) return null;
  return <div className="music-controls" role="group" aria-label="背景音乐">
    <button type="button" className="music-toggle" title="公开发言和遗言按量计费，回放只使用本地缓存"
      aria-pressed={prefs.voice} onClick={()=>update({voice:!prefs.voice})}>
      {prefs.voice ? (preparing?"配音中…":"关闭配音") : "开启配音"}
    </button>
    <button className="music-toggle" aria-pressed={prefs.music} onClick={() => update({ music: !prefs.music })}>
      {prefs.music ? "关闭音乐" : "开启音乐"}
    </button>
    <span>{titles[song]} · {blocked ? "点击页面恢复播放" : prefs.music && !muted && level ? "播放中" : "静音"}</span>
    <label>音量 <Slider size="small" min={0} max={100} value={prefs.volume} aria-label="背景音乐音量"
      onChange={(_, value) => update({ volume: Number(value) })} sx={{width:72, color:"var(--accent)"}}/></label>
  </div>;
}
