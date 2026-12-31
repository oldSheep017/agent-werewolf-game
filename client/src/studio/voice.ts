import { voiceRate, spokenText, type VoiceCatalog } from "../../../shared/voices";
import type { Clip } from "./timeline";
export { speechUrl } from "../../../shared/voices";
export type Take = { id:string; seconds:number; binding:string; text:string };
export type Takes = Record<number,Take>;
export type Casting = VoiceCatalog;
export function voiceKey(clip:Clip) {
  return clip.speaker ? clip.speaker.personaId ?? "" : "narrator";
}
export function voiceFor(clip:Clip,cast:Casting) {
  return cast.bindings[voiceKey(clip)] ?? "";
}
function binding(clip:Clip,cast:Casting){
  return JSON.stringify([voiceKey(clip),cast.provider,voiceFor(clip,cast)]);
}
export const speechText=(clip:Clip)=>spokenText(clip.text);

export function takeRate(clip:Clip,take:Take) {
  return voiceRate(voiceKey(clip),take.text,take.seconds);
}

export function voicedClip(clip:Clip,take:Take|undefined,cast:Casting,manual?:number):Clip {
  if(!take || take.text!==speechText(clip) || take.binding!==binding(clip,cast)
    || !/^[a-f0-9]{64}$/.test(take.id) || !Number.isFinite(take.seconds) || take.seconds<=0 || take.seconds>600)
    return clip;
  const seconds=Math.max(manual??0,Math.ceil((take.seconds/takeRate(clip,take)+.32)*10)/10);
  return {...clip,take,seconds};
}
export async function generateTake(clip:Clip,cast:Casting,signal:AbortSignal):Promise<Take> {
  const text=speechText(clip);
  const response=await fetch("/api/studio-tts",{
    method:"POST",headers:{"Content-Type":"application/json","X-Theatre-TTS":"1"},
    body:JSON.stringify({source:"studio",text,personaId:voiceKey(clip),revision:cast.revision}),signal,
  });
  const result=await response.json();
  if(!response.ok) throw new Error(result.error||"配音失败，请重试。");
  return {text,binding:binding(clip,cast),id:result.id,seconds:result.seconds};
}

export async function bindVoice(clip:Clip,cast:Casting,voice:string):Promise<Casting>{
  const response=await fetch("/api/studio-tts",{method:"POST",headers:{"Content-Type":"application/json","X-Theatre-TTS":"1"},
    body:JSON.stringify({action:"bind",personaId:voiceKey(clip),voice,provider:cast.provider,revision:cast.revision})});
  const result=await response.json();
  if(!response.ok) throw new Error(result.error||"音色保存失败。");
  return result;
}
