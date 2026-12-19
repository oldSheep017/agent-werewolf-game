import {useSyncExternalStore} from "react";
import { replayScript } from "./camera-cuts";

// One source of elapsed script time for cuts, lips and frame advancement.
// The main UI never needs to re-render for each tick.
export class PlaybackClock {
  private elapsed=0;
  private started=0;
  private speed=0;
  private listeners=new Set<()=>void>();
  private readonly read:ReturnType<typeof replayScript>;
  private audio?:HTMLAudioElement;
  private readonly letters:string[];
  followAudio(audio?:HTMLAudioElement){this.audio=audio;}
  script(ms:number){
    const audio=this.audio;
    if(!audio || !Number.isFinite(audio.duration) || !audio.duration) return this.read(ms);
    const count=Math.ceil(this.letters.length*audio.currentTime/audio.duration);
    return {text:this.letters.slice(0,count).join(""),live:!audio.paused && !audio.ended};
  }

  constructor(text:string,private now=()=>performance.now()) {
    this.read=replayScript(text);
    this.letters=Array.from(text);
  }
  private sample=0;
  private update=()=>{
    this.sample=this.time();
    for (const listener of this.listeners) listener();
  };
  subscribe=(listener:()=>void)=>{
    this.listeners.add(listener);
    return ()=>{ this.listeners.delete(listener); };
  };
  snapshot=()=>this.sample;
  time() { return this.elapsed+(this.now()-this.started)*this.speed; }
  setRate(rate:number) {
    this.elapsed=this.time();
    this.started=this.now();
    this.speed=rate;
    this.update();
  }
  play(rate:number, duration:number, advance:()=>void) {
    this.setRate(rate);
    const timer=setTimeout(advance,Math.max(0,duration-this.elapsed)/rate);
    const tick=setInterval(this.update,60);
    return ()=>{
      clearTimeout(timer);
      clearInterval(tick);
      this.setRate(0);
    };
  }
}

const zero=()=>0;
const idle=()=>()=>{};
export function usePlayhead(clock?:PlaybackClock) {
  return useSyncExternalStore(clock?.subscribe ?? idle,clock?.snapshot ?? zero,zero);
}
