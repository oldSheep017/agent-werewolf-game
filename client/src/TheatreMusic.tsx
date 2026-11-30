import React, { useEffect, useRef, useState } from "react";
import IconButton from "@mui/material/IconButton";
import Slider from "@mui/material/Slider";
import Tooltip from "@mui/material/Tooltip";
export function TheatreMusic({ night }: { night: boolean; active: boolean }) {
  const [enabled,setEnabled]=useState(false), [volume,setVolume]=useState(.35), [hidden,setHidden]=useState(document.hidden), [error,setError]=useState("");
  const audio=useRef<HTMLAudioElement[]>([]), fade=useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(()=>{const listener=()=>setHidden(document.hidden);document.addEventListener("visibilitychange",listener);return()=>document.removeEventListener("visibilitychange",listener);},[]);
  useEffect(()=>{
    if(fade.current)clearInterval(fade.current);
    const tracks=audio.current, start=tracks.map(a=>a.volume), target=tracks.map((_,i)=>enabled&&!hidden&&(i===1)===night?volume:0), began=performance.now();
    fade.current=setInterval(()=>{const mix=Math.min(1,(performance.now()-began)/1500);tracks.forEach((a,i)=>a.volume=Math.max(0,Math.min(1,start[i]+(target[i]-start[i])*mix)));if(mix===1){if(fade.current)clearInterval(fade.current);if(!enabled)tracks.forEach(a=>a.pause());}},50);
    return()=>{if(fade.current)clearInterval(fade.current);};
  },[enabled,night,hidden,volume]);
  useEffect(()=>()=>{audio.current.forEach(a=>{a.pause();a.removeAttribute("src");a.load();});},[]);
  async function toggle() {
    if(enabled){setEnabled(false);return;}
    if(!audio.current.length)audio.current=["day-discussion-sampled-v2","night-moonlight-v1"].map(name=>{const a=new Audio(`/audio/${name}.flac`);a.loop=true;a.volume=0;return a;});
    try {await Promise.all(audio.current.map(a=>a.play()));setError("");setEnabled(true);}
    catch {audio.current.forEach(a=>a.pause());setError("音乐未能播放，请再次点击开启");setEnabled(false);}
  }
  return <div className="music-controls" role="group" aria-label="背景音乐">
    <Tooltip title="本地循环音乐，昼夜自动切换；页面隐藏时渐弱">
      <IconButton
        size="small"
        className={"music-toggle" + (enabled ? " is-on" : "")}
        onClick={() => void toggle()}
        aria-pressed={enabled}
        aria-label={enabled ? "关闭音乐" : "开启音乐"}
      >
        <span aria-hidden="true">{enabled ? "♫" : "♪"}</span>
        <span>{enabled ? "关闭音乐" : "开启音乐"}</span>
      </IconButton>
    </Tooltip>
    <span>{night?"月下低语":"白昼推理"} · {enabled?(!hidden?"播放中":"已渐弱"):"静音"}</span>
    <label>音量 <Slider size="small" min={0} max={50} value={Math.round(volume*100)} aria-label="背景音乐音量" onChange={(_, value)=>setVolume(Number(value)/100)} sx={{width:72, color:"var(--accent)"}}/></label>
    {error&&<small role="status">{error}</small>}
  </div>;
}
