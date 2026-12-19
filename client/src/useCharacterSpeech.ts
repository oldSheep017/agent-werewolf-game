import {speakingFrame} from "./face-sprites";
import {livePcm} from "./live-pcm";
import { useEffect, useRef, useState } from "react";
import { speechUrl, type SpeechFile } from "../../shared/voices";
import type { SpeechDraft } from "../../server/session";
import type { Preferences } from "./preferences";
import { api } from "./api";

export async function cachedSpeech(personaId:string,text:string,signal:AbortSignal):Promise<SpeechFile|null> {
  const r=await fetch("/api/studio-tts",{
    method:"POST",headers:{"Content-Type":"application/json","X-Theatre-TTS":"1"},
    body:JSON.stringify({personaId,text,cacheOnly:true}),signal,
  });
  return r.ok?r.json():null;
}

export function useCharacterSpeech(game:string|undefined,draft:SpeechDraft|null,prefs:Preferences,
  notice:(message:string)=>void, rate=1) {
  const player=useRef<HTMLAudioElement|null>(null);
  const previous=useRef("");
  const position=useRef({key:"",seconds:0});
  const stream=useRef<ReturnType<typeof livePcm>|null>(null);
  const [fallback,setFallback]=useState("");
  const [progress,setProgress]=useState<{key:string;fraction:number;level?:number}>({key:"",fraction:0});
  const [speaking,setSpeaking]=useState(false);
  const audio=draft?.audio;
  const cue=audio?.cue;
  const id=audio?.id;
  const key=game+":"+id;
  const streaming=!!audio?.streaming && fallback!==key;
  const ready=streaming||!!audio?.seconds;
  const active=ready&&!!(prefs.voice && game && id && !draft?.eventId && !audio?.paused);
  useEffect(()=>{
    if(!active || !id || !game) return;
    if(streaming){
      const fail=()=>setFallback(key);
      let last=0;
      position.current={key,seconds:0};
      setProgress({key,fraction:0});
      const complete=()=>{
        setSpeaking(false);setProgress({key,fraction:1});
        position.current.key="";
        void api("voice-complete",{id:game,cue}).catch(()=>{});
      };
      try{
        stream.current=livePcm(id,Math.max(.6,Array.from(draft?.text??"").length/4.6),(fraction,seconds,level)=>{
          position.current={key,seconds};
          last=Math.max(last,fraction);
          setSpeaking(true);
          setProgress({key,fraction:last,level});
        },complete,fail,rate);
      }catch{fail();}
      return ()=>{stream.current?.stop();stream.current=null;setSpeaking(false);};
    }
    const sound=player.current??=new Audio();
    if(previous.current!==key || sound.ended) {
      setProgress({key,fraction:0});
      sound.src=speechUrl(id);
      if(position.current.key===key && position.current.seconds>0)
        sound.currentTime=position.current.seconds;
      position.current.key="";
      previous.current=key;
    }
    let disposed=false;
    const finish=()=>{
      if(disposed) return;
      clearInterval(timer);
      previous.current="";
      setSpeaking(false);
      setProgress({key,fraction:1});
      void api("voice-complete",{id:game,cue}).catch(()=>{ /* Session timeout also releases the line. */ });
    };
    const tick=()=>{
      if(sound.duration) setProgress({key,fraction:Math.min(1,sound.currentTime/sound.duration)});
    };
    const timer=setInterval(tick,80);
    sound.onended=finish;
    sound.preservesPitch=true;
    sound.playbackRate=rate;
    void sound.play().then(()=>{if(!disposed)setSpeaking(true);}).catch(()=>{
      if(disposed) return;
      notice("无法播放人物配音，请允许页面播放声音或检查本地缓存。");
      finish();
    });
    return ()=>{
      disposed=true;clearInterval(timer);sound.onended=null;sound.pause();setSpeaking(false);
    };
  },[active,key,id,game,cue,notice,streaming,rate]);
  useEffect(()=>{
    const output=stream.current;
    if(active&&output){
      const sync=()=>output.volume(prefs.muteAway&&(document.hidden||!document.hasFocus())?0:prefs.master*prefs.voiceVolume/10000);
      sync();
      window.addEventListener("focus",sync);window.addEventListener("blur",sync);document.addEventListener("visibilitychange",sync);
      return ()=>{window.removeEventListener("focus",sync);window.removeEventListener("blur",sync);document.removeEventListener("visibilitychange",sync);};
    }
    const sound=player.current;
    if(!sound) return;
    sound.volume=prefs.master*prefs.voiceVolume/10000;
    return observeMute(sound,prefs.muteAway);
  },[active,key,cue,streaming,id,prefs.master,prefs.voiceVolume,prefs.muteAway]);
  const line=draft?.text??"";
  const fraction=progress.key===key?progress.fraction:0;
  const chars=Array.from(line);
  const text=audio && prefs.voice && prefs.stream && prefs.motion!=="off" && !draft?.eventId
    ?chars.slice(0,Math.ceil(chars.length*Math.min(1,fraction*1.06))+1).join(""):line;
  const mouth=audio && prefs.voice ? (active && speaking && progress.key===key && fraction<1
    ? speakingFrame(chars[Math.floor(fraction*chars.length)]??"",progress.level) : 0) : undefined;
  return {text,speaking,mouth};
}

export function observeMute(sound:HTMLAudioElement,enabled:boolean){
  const sync=()=>{sound.muted=enabled && (document.hidden || !document.hasFocus());};
  sync();
  window.addEventListener("blur",sync);window.addEventListener("focus",sync);
  document.addEventListener("visibilitychange",sync);
  return ()=>{
    window.removeEventListener("blur",sync);window.removeEventListener("focus",sync);
    document.removeEventListener("visibilitychange",sync);
  };
}
