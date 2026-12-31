import { useEffect, useRef } from "react";
import { duration as sceneDuration, stageScenes, type Scene } from "../../shared/stage-scenes";
import { cues, sounds, type Cue } from "./score";
import type { View } from "./view-types";
import type { Preferences } from "./preferences";

export type StageAudio = {
  v:View; scene?:Scene; god:boolean; motion:string; replay:boolean; playing:boolean;
  wolfAction:boolean; review:boolean;
};

// Each shot owns its pending cues. Cancelling a shot cannot leave scheduled cards behind.
export function useStageAudio(stage:StageAudio|undefined,prefs:Preferences,muted:boolean,speaking:boolean){
  const volume=useRef(0);
  const soundsPlaying=useRef(new Map<HTMLAudioElement,{gain:number;release:()=>void}>());
  const v=stage?.v;
  const scene=stage?.scene;
  const rate=stage?.replay ? Number(prefs.replay) : 1;
  const previous=useRef<{game:string;cursor:number;event:number;replay:boolean}|undefined>(undefined);
  const wolf=useRef("");
  const active=soundsPlaying.current;
  const paused=stage?.replay && !stage.playing;
  const level=muted ? 0 : prefs.master*prefs.effects/10000*(speaking ? .45 : 1);
  useEffect(()=>{
    volume.current=level;
    for(const [audio,{gain}] of active)audio.volume=level*gain;
  },[level,active]);

  function play({sound,gain}:Cue){
    if(!volume.current)return;
    const audio=new Audio("/audio/"+sounds[sound]);

    audio.volume=volume.current*gain;
    audio.playbackRate=Math.min(2,Math.max(1,rate));
    // Without a visual timer, still fade extended night/dawn clips before speech.
    const fade=!scene && (sound==="night" || sound==="dawn") ? window.setInterval(()=>{
      const remaining=2.4-audio.currentTime;
      audio.volume=volume.current*gain*Math.max(0,Math.min(1,remaining/.6));
      if(remaining<=0){audio.pause();release();}
    },50) : undefined;
    const release=()=>{clearInterval(fade);active.delete(audio);};
    active.set(audio,{gain,release});
    audio.onended=audio.onerror=release;
    void audio.play().catch(release);
  }
  function stop(){
    for(const [audio,{release}] of active){
      audio.pause();
      release();
    }
    active.clear();
  }
  useEffect(()=>stop,[v?.id,stage?.replay]);
  useEffect(()=>{
    if(!v || !stage)return;
    const prev=previous.current;
    const event=v.events.at(-1)?.id??-1;
    previous.current={game:v.id,cursor:v.cursor,event,replay:stage.replay};
    if(!prev || prev.game!==v.id || prev.replay!==stage.replay)return;
    if(stage.replay && (!stage.playing || v.cursor!==prev.cursor+1)){stop();return;}
    if(stage.motion!=="off")return;
    // With visuals disabled only sound the newly published events, never a restored log.
    const scenes=stageScenes(v.events.filter(e=>e.id>prev.event),v.players.length);
    for(const item of scenes){
      const hit=cues(item,v.players.length,stage.god,true,false)[0];
      if(hit)play(hit);
    }
  },[v?.id,v?.cursor,stage?.replay,stage?.playing]);

  useEffect(()=>{
    if(!scene || !v || !stage || paused)return;
    const simple=stage.motion==="simple";
    // Without background music, use just the opening phrase as a stage effect.
    const hits:Cue[]=scene.kind==="victory" && !prefs.music
      ? [{sound:scene.winner,at:0,gain:.35}]
      : cues(scene,v.players.length,stage.god,simple,prefs.director,v.sheriff);
    const timers=hits.map(hit=>window.setTimeout(()=>play(hit),hit.at/rate));
    // Fade longer Suno clips within the corresponding visual transition.
    const duration=sceneDuration(scene,simple)/rate;
    const fade=scene.kind==="victory" || scene.kind==="night" || scene.kind==="dawn";
    const start=performance.now();
    const timer=fade?window.setInterval(()=>{
      const remaining=duration-(performance.now()-start);
      for(const [audio,{gain}] of active)audio.volume=volume.current*gain*Math.max(0,Math.min(1,remaining/500));
    },35):undefined;
    return ()=>{timers.forEach(t=>clearTimeout(t));clearInterval(timer);stop();};
  },[scene,paused,scene?.kind==="victory" && prefs.music]);

  useEffect(()=>{
    if(!stage || !v || scene || !stage.wolfAction || stage.replay && !stage.playing)return;
    const key=v.id+":"+v.round+":"+stage.replay;
    if(wolf.current===key)return;
    wolf.current=key;
    play({sound:"wolf",gain:.32,at:0});
  },[stage?.wolfAction,stage?.replay,stage?.playing,v?.id,v?.round,scene]);
}
