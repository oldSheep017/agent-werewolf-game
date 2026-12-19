import {PcmFeed} from "./pcm";
import type { VoiceEvent } from "../shared/observatory";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bailian } from "./bailian";
import { spokenText, type VoiceCatalog } from "../shared/voices";
import type { CastBook } from "../shared/characters";

export type VoiceProvider = {
  id:string; label:string; model:string; options:VoiceCatalog["options"];
  defaults:Record<string,string>; key:()=>string|undefined;
  synthesize:(text:string,voice:string,key:string,request:typeof fetch,publish?:(pcm:Buffer)=>void)=>Promise<Buffer>;
};
const limit=24*1024*1024;

export function voiceCatalog(book:CastBook, provider:VoiceProvider=bailian):VoiceCatalog {
  const bindings:Record<string,string>={};
  for(const id of [...book.people.map(p=>p.id),"narrator"]) {
    const selected=book.voiceBindings?.[id]?.[provider.id] ?? provider.defaults[id];
    if(provider.options.some(o=>o.value===selected)) bindings[id]=selected;
  }
  return {provider:provider.id,label:provider.label,configured:!!provider.key(),revision:book.revision,
    options:provider.options,bindings};
}

// DashScope sometimes returns streaming WAV lengths (0x7fffffff) in finished files.
// Measure the actual PCM payload so the browser and encoder agree about duration.
export function normalizeSpeech(bytes: Buffer) {
  if (bytes.length <= 44 || bytes.length > limit || bytes.toString("ascii",0,4) !== "RIFF" ||
      bytes.toString("ascii",8,16) !== "WAVEfmt " || bytes.readUInt32LE(16) !== 16 ||
      bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 ||
      bytes.readUInt32LE(24) !== 24000 || bytes.readUInt16LE(34) !== 16 ||
      bytes.toString("ascii",36,40) !== "data" || bytes.length % 2)
    throw new Error("百炼返回的音频格式不正确。");
  bytes.writeUInt32LE(bytes.length-8,4);
  bytes.writeUInt32LE(bytes.length-44,40);
  return (bytes.length-44)/48000;
}

export function createSpeechStore(dataDir:string, provider:VoiceProvider=bailian, request:typeof fetch=fetch, observe?:(event:VoiceEvent)=>void) {
  const key=provider.key();
  const dir = join(dataDir,"tts");
  const feeds=new Map<string,PcmFeed>();
  const pending = new Map<string, Promise<{id:string; seconds:number; cached:boolean}|null>>();
  const read = async (id:string) => {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error("配音编号无效。");
    return readFile(join(dir,id+".wav"));
  };
  async function make(id:string,text:string,voice:string,cacheOnly:boolean,publish?: (pcm:Buffer)=>void) {
    try {
      const bytes = await read(id);
      return {id, seconds:normalizeSpeech(bytes), cached:true};
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    if (cacheOnly) return null;
    if (!key) throw new Error("请在服务端 .env 中配置 DASHSCOPE_API_KEY 后重启。");
    await mkdir(dir,{recursive:true});
    let bytes:Buffer;
    try { bytes=await provider.synthesize(text,voice,key,request,publish); }
    catch(e) {
      if (e instanceof TypeError || e instanceof SyntaxError || e instanceof DOMException)
        throw new Error(provider.label+"连接异常或超时，请检查网络。");
      throw e;
    }
    const seconds=normalizeSpeech(bytes);
    const temp=join(dir,randomUUID()+".part");
    try {
      await writeFile(temp,bytes,{mode:0o600,flag:"wx"});
      await rename(temp,join(dir,id+".wav"));
    } finally { await unlink(temp).catch(()=>{}); }
    return {id,seconds,cached:false};
  }
  async function generate(book:CastBook, personaId:unknown, raw:unknown, cacheOnly=false, revision?:unknown, source:VoiceEvent["source"]="试听", onStart?:(id:string)=>void) {
    if (typeof personaId!=="string" || (personaId!=="narrator" && !book.people.some(p=>p.id===personaId)))
      throw new Error("缺少人物编号，无法匹配声音。");
    if (revision!==undefined && revision!==book.revision) throw new Error("人物声音已更新，请重新打开制作室。");
    const voice=voiceCatalog(book,provider).bindings[personaId];
    if(!voice) throw new Error("请先在人物志为该人物选择音色。");
    const text=typeof raw==="string"?spokenText(raw):"";
    if (typeof text!=="string" || !text.trim() || Array.from(text).length>600)
      throw new Error("请选择有效音色，台词长度须为 1 至 600 字符。");
    const id=createHash("sha256").update(JSON.stringify([provider.id,provider.model,personaId,voice,text])).digest("hex");
    const started=Date.now();
    async function measured(){
      let outcome:VoiceEvent["outcome"]="失败",seconds=0;
      let feed:PcmFeed|undefined;
      const publish=(part:Buffer)=>{
        if(!feed){
          feed=new PcmFeed();
          feeds.set(id,feed);
          feed.push(part);
          onStart?.(id);
        }else feed.push(part);
      };
      try {
        const result=await make(id,text,voice,cacheOnly,onStart?publish:undefined);
        outcome=!result?"未命中":result.cached?"命中":"合成";
        seconds=result?.seconds??0;
        return result;
      } finally {
        if(feed){feeds.delete(id);feed.close(outcome==="合成");}
        observe?.({persona:personaId as string,voice,source,provider:provider.id,model:provider.model,
          outcome,chars:Array.from(text).length,seconds,elapsed:Date.now()-started});
      }
    }
    if(cacheOnly) return measured();
    const active=pending.get(id);
    if(active) return active;
    const job=measured().finally(()=>pending.delete(id));
    pending.set(id,job);
    return job;
  }
  return {read,generate,feed:(id:string)=>feeds.get(id),catalog:(book:CastBook)=>voiceCatalog(book,provider)};
}
