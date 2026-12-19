import {sampleLevel} from "./live-pcm";
import {speakingFrame} from "./face-sprites";
import {expressionAt, type Look} from "./performance";

export function auditionLook(text:string):Look {
  const look=expressionAt(text);
  if(look!=="常态") return look;
  if(/[？?]|不同意|可不是|颠倒/.test(text)) return "怀疑";
  return /我认|不可能|马上/.test(text) ? "得意" : "微笑";
}

// The audio clock drives both the recorded waveform and the approximate syllable.
export function auditionFrame(text:string, seconds:number, duration:number, samples?:Float32Array) {
  if(!Number.isFinite(duration) || duration<=0 || seconds<0 || seconds>=duration)
    return {mouth:0 as const, narrow:false};
  const chars=Array.from(text);
  const position=seconds/duration;
  const char=chars[Math.floor(position*chars.length)]??"";
  const level=samples ? sampleLevel(samples,seconds) : undefined;
  const mouth=speakingFrame(char,level);
  const narrow=position>.48 && position<.72 && (level===undefined || level>.03);
  return {mouth,narrow};
}
