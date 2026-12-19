import {speechTempo} from "../voice-tempo";
import type { Sheet } from "./timeline";
import { takeRate,speechUrl } from "./voice";

export const sampleRate=48000;
export const duck=0.32;

// Keep only the speech overlapping this second. A long episode never needs all voices decoded at once.
export function createMixer(sheet:Sheet, music:AudioBuffer|undefined, volume:number, signal:AbortSignal) {
  const decoded=new Map<string,Float32Array>();
  const decoder=new OfflineAudioContext(1,1,sampleRate);
  const voices=sheet.cues.filter(c=>c.take);
  let cursor=0;
  return async (start:number) => {
    const length=Math.min(sampleRate,Math.round((sheet.duration-start)*sampleRate));
    const buffer=new AudioBuffer({length,numberOfChannels:2,sampleRate});
    const gain=new Float32Array(length).fill(1);
    const spoken=new Float32Array(length);
    while(cursor<voices.length && voices[cursor].end<=start) cursor++;
    const active=new Set<string>();
    for(let n=cursor;n<voices.length && voices[n].start<start+1;n++){
      const cue=voices[n],id=cue.take!.id;
      active.add(id);
      let voice=decoded.get(id);
      if(!voice) {
        const r=await fetch(speechUrl(id),{signal});
        if(!r.ok) throw new Error("缺少本地配音，请重新生成本段或移除配音。");
        const raw=await decoder.decodeAudioData(await r.arrayBuffer());
        voice=speechTempo(sampleRate,takeRate(cue,cue.take!))(raw.getChannelData(0),true);
        decoded.set(id,voice);
      }
      const from=voice;
      const offset=Math.round((cue.start-start)*sampleRate);
      for(let i=Math.max(0,offset);i<Math.min(length,offset+from.length+sampleRate*.25);i++){
        const j=i-offset;
        spoken[i]=from[j]??0;
        const ramp=Math.min(1,j/(sampleRate*.06),(from.length+sampleRate*.25-j)/(sampleRate*.25));
        gain[i]=1-(1-duck)*ramp;
      }
    }
    for(const id of decoded.keys()) if(!active.has(id)) decoded.delete(id);
    for(let channel=0;channel<2;channel++) {
      const out=buffer.getChannelData(channel),track=music?.getChannelData(channel%music.numberOfChannels);
      for(let i=0;i<length;i++){
        const t=start+i/sampleRate;
        const bg=track?track[(start*sampleRate+i)%track.length]*(volume/100)*Math.min(1,t/.35,(sheet.duration-t)/.75):0;
        out[i]=Math.max(-1,Math.min(1,spoken[i]+gain[i]*bg));
      }
    }
    return buffer;
  };
}
