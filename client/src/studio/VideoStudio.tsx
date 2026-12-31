import { titles, type Song } from "../score";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "@mui/material/styles";
import { TheatreDialog } from "../TheatreDialog";
import { StageSelect } from "../StageSelect";
import { api } from "../api";
import type { View } from "../view-types";
import { dimensions, loadArt, paint } from "./film";
import { clock, cueAt, editClip, highlights, makeClips, restoreDraft, songUrl, srt, timeline,
  type Clip, type Draft, type Edit, type Music, type Shot } from "./timeline";
import { duck } from "./mix";
import { takeRate, bindVoice, generateTake, speechUrl, voicedClip, voiceFor, voiceKey, type Casting, type Takes } from "./voice";
import "./studio.css";


function readMap<T extends object>(key:string):T {
  try {
    const value=JSON.parse(localStorage.getItem(key) || "{}");
    if(value && typeof value==="object" && !Array.isArray(value)) return value;
  }catch { /* Private browsing may disable storage. */ }
  return {} as T;
}

type Source={catalog:Casting; clips:Clip[]; art:Awaited<ReturnType<typeof loadArt>>};
const message=(e:unknown)=>e instanceof Error ? e.message : "制作失败，请重试。";
export default function VideoStudio({id,close}:{id:string; close:()=>void}){
  const night=useTheme().palette.mode==="dark";
  const [source,setSource]=useState<Source>();
  const [error,setError]=useState("");
  const [open,setOpen]=useState(true);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let disposed=false;
    const mute=(detail:boolean)=>window.dispatchEvent(new CustomEvent("theatre-studio",{detail}));
    mute(true);
    void api<View>("state?god=false&id="+encodeURIComponent(id)).then(async v=>{
      if(v.id!==id) throw new Error("无法找到这份档案。");
      const clips=makeClips(v);
      const [art,catalog]=await Promise.all([loadArt(v.players),api<Casting>("studio-tts")]);
      if(!disposed) setSource({clips,art,catalog});
    }).catch(e=>{if(!disposed) setError(message(e));});
    return ()=>{disposed=true;mute(false);};
  },[id]);
  return <TheatreDialog open={open} maxWidth={false} aria-label="视频制作室"
    night={night} busy={busy} onDismiss={()=>setOpen(false)} onExited={close}
    panelClass="studio" closeLabel="关闭视频制作室并返回档案">
    <header className="studio-head">
      <h2>视频制作室</h2><span>局 {id.slice(0,6).toUpperCase()} · 公开视角</span>
      <button disabled={busy} onClick={()=>setOpen(false)}>返回档案</button>
    </header>
    {source?<Editor id={id} {...source} setBusy={setBusy}/>:
      <p className="studio-wait" role="status">{error||"正在整理发言、投票和立绘…"}</p>}
  </TheatreDialog>;
}

function Editor({id,clips,art,catalog,setBusy}: Source & {id:string;setBusy:(b:boolean)=>void}) {
  const storageKey="moon.studio.1."+id;
  const [draft,setDraft]=useState(()=>{
    try{return restoreDraft(clips,localStorage.getItem(storageKey));}catch{return restoreDraft(clips);}
  });
  const takeKey=storageKey+".takes";
  const [cast,setCast]=useState(catalog);
  const [takes,setTakes]=useState(()=>readMap<Takes>(takeKey));
  const [dubbing,setDubbing]=useState("");

  const [muted,setMuted]=useState(()=>readMap<{muted?:boolean}>(storageKey).muted===true);
  const [listening,setListening]=useState(false);
  const speech=useRef<HTMLAudioElement>(null);

  const [saved,setSaved]=useState(true);
  const [query,setQuery]=useState("");
  const [playing,setPlaying]=useState(false);
  const [time,setTime]=useState(0);
  const [progress,setProgress]=useState<number>();
  const [error,setError]=useState("");
  const [file,setFile]=useState<{url:string;name:string;blob:Blob}>();
  const [saving,setSaving]=useState(false);
  const [savedPath,setSavedPath]=useState("");
  const controller=useRef<AbortController|null>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const audio=useRef<HTMLAudioElement>(null);
  const sourceList=useRef<HTMLDivElement>(null);
  const currentTime=useRef(0);
  const busy=!!dubbing || saving || progress!==undefined;
  const picks=useMemo(()=>highlights(clips),[clips]);
  function withVoice(c:Clip,edits:Draft["edits"],tracks=takes,voices=cast,off=muted) {
    const edit=edits[c.id];
    return voicedClip(editClip(c,edit),off?undefined:tracks[c.id],voices,edit?.seconds);
  }
  const rows=useMemo(()=>clips.map(c=>withVoice(c,draft.edits)),[clips,draft.edits,takes,cast,muted]);
  const sheet=useMemo(()=>timeline(rows.filter(c=>!draft.edits[c.id]?.skip)),[rows,draft.edits]);
  const {cues,duration}=sheet;
  const current=cueAt(sheet,time);
  const index=current?cues.indexOf(current):-1;
  const lines=cues.filter(c=>c.type!=="intro");
  const count=lines.filter(c=>voicedClip(c,takes[c.id],cast).take).length;
  const missing=lines.filter(c=>!c.take);
  const selected=current && draft.edits[current.id];
  const [width,height]=dimensions(draft,true);
  const filename=(draft.title.trim()||"月下疑局").replace(/[\\/:*?"<>|]/g,"-")+"-"+id.slice(0,6);
  const filtered=useMemo(()=>rows.filter(c=>(c.label+c.text+(c.speaker?.name||"")+c.highlight).includes(query.trim())),[rows,query]);
  const starred=rows.filter(c=>draft.edits[c.id]?.star).length;
  useEffect(()=>{
    try{
      localStorage.setItem(storageKey,JSON.stringify({...draft,muted}));
      localStorage.setItem(takeKey,JSON.stringify(takes));

      setSaved(true);
    }catch{setSaved(false);}
  },[draft,storageKey,takes,muted,takeKey]);
  useEffect(()=>()=>{if(file) URL.revokeObjectURL(file.url);},[file]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  useEffect(()=>{
    if(!canvas.current) return;
    // Show a composed opening still instead of the black first frame while scrubbing.
    const at=playing ? time : Math.min(Math.max(.55,time),Math.max(.5,duration-.4));
    paint(canvas.current,art,sheet,draft,at);
  },[time,playing,sheet,draft,art,duration,file]);
  useEffect(()=>{
    if(!playing) return;
    const start=performance.now()-currentTime.current*1000;
    let frame=0;
    function tick(now:number){
      currentTime.current=Math.min(duration,(now-start)/1000);
      setTime(currentTime.current);
      if(currentTime.current>=duration) setPlaying(false);
      else frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[playing,duration]);
  useEffect(()=>{
    if(!playing || !audio.current || draft.music==="none") return;
    const track=audio.current;
    const align=()=>{if(track.duration) track.currentTime=currentTime.current%track.duration;};
    align();
    track.addEventListener("loadedmetadata",align);
    void track.play().catch(e=>{if(e.name!=="AbortError")setError("无法播放配乐，请切换曲目。");});
    return ()=>{track.pause();track.removeEventListener("loadedmetadata",align);};
  },[playing,draft.music]);
  useEffect(()=>{if(audio.current) audio.current.volume=draft.volume/100*(current?.take?duck:1);},[draft.volume,current?.take]);
  useEffect(()=>{
    const player=speech.current;
    if(!player || !current?.take || (!playing && !listening)) return;
    const offset=listening?0:Math.max(0,currentTime.current-current.start);
    const tempo=takeRate(current,current.take);
    if(offset*tempo>=current.take.seconds) return;
    player.src=speechUrl(current.take.id);
    player.currentTime=offset*tempo;
    player.preservesPitch=true;
    player.playbackRate=tempo;
    void player.play().catch(e=>{
      if(e.name!=="AbortError"){setListening(false);setError("无法播放配音，请移除后重新生成。");}
    });
    return ()=>player.pause();
  },[playing,listening,current?.id,current?.take]);
  useEffect(()=>{
    if(playing) sourceList.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:"nearest"});
  },[playing,current?.id]);

  function seek(at:number) {
    setListening(false);setPlaying(false);setFile(undefined);setSavedPath("");
    currentTime.current=at;
    setTime(at);
  }
  function change(update:Partial<Draft>){
    setError("");
    let at=time;
    if(update.edits){
      const next=timeline(clips.filter(c=>!update.edits![c.id]?.skip).map(c=>withVoice(c,update.edits!)));
      at=next.cues.find(c=>c.id>=(current?.id??-1))?.start ?? next.cues.at(-1)?.start ?? 0;
    }
    seek(at);setDraft({...draft,...update});
  }
  function edit(key:number,patch:Edit){
    change({edits:{...draft.edits,[key]:{...draft.edits[key],...patch}}});
  }
  function choose(keep:(clip:Clip)=>boolean) {
    change({edits:Object.fromEntries(rows.map(c=>[c.id,{...draft.edits[c.id],skip:!keep(c)}]))});
    seek(0);
  }
  function align(tracks:Takes,voices:Casting,off:boolean,focus=current?.id) {
    const next=timeline(clips.filter(c=>!draft.edits[c.id]?.skip).map(c=>withVoice(c,draft.edits,tracks,voices,off)));
    seek(next.cues.find(c=>c.id===focus)?.start??0);
    setTakes(tracks);setCast(voices);setMuted(off);
  }
  async function assign(clip:Clip,voice:string) {
    setBusy(true);setDubbing("正在保存人物音色");setError("");
    try { align(takes,await bindVoice(clip,cast,voice),false); }
    catch(e){setError(message(e));}
    finally {setBusy(false);setDubbing("");}
  }
  async function dub(batch:boolean) {
    if(controller.current || !current) return;
    const todo=batch?missing:[current];
    if(!todo.length) return;
    const unbound=todo.find(c=>!voiceFor(c,cast));
    if(unbound) {setError("请先为"+(unbound.speaker?.name??"法官")+"选择音色。");seek(unbound.start);return;}
    const job=new AbortController();
    controller.current=job;
    setError("");setBusy(true);seek(current.start);
    let tracks=takes;
    try{
      for(const [i,clip] of todo.entries()){
        job.signal.throwIfAborted();
        setDubbing("正在配音 · "+(clip.speaker?.name??"法官")+" · "+(i+1)+" / "+todo.length);
        const take=await generateTake(clip,cast,job.signal);
        tracks={...tracks,[clip.id]:take};
        setTakes(tracks);
      }
    }catch(e){if(!job.signal.aborted)setError(message(e));}
    finally {
      align(tracks,cast,false);
      if(!batch && !job.signal.aborted && tracks[current.id]!==takes[current.id]) setListening(true);
      setDubbing("");setBusy(false);controller.current=null;
    }
  }
  async function render(single:boolean) {
    if(!current || controller.current) return;
    const job=new AbortController();
    controller.current=job;
    setListening(false);setPlaying(false);setProgress(0);setBusy(true);setError("");setFile(undefined);setSavedPath("");
    try{
      const {encode}=await import("./encode");
      const {blob,ext}=await encode(art,single?timeline([current]):sheet,draft,job.signal,setProgress);
      if(!job.signal.aborted) setFile({url:URL.createObjectURL(blob),blob,name:filename+(single?"-片段"+(index+1):"")+"."+ext});
    } catch(e){if(!job.signal.aborted)setError(message(e));}
    finally {controller.current=null;setProgress(undefined);setBusy(false);}
  }
  async function saveLocal(){
    if(!file || busy) return;
    setBusy(true);setSaving(true);setError("");
    try{
      const response=await fetch("/api/studio-export?name="+encodeURIComponent(file.name),{
        method:"POST",headers:{"X-Theatre-Export":"1"},body:file.blob,
      });
      const data=await response.json();
      if(!response.ok || data.size!==file.blob.size || !data.path)
        throw new Error(data.error || "未能确认文件写入，请重试。");
      setSavedPath(data.path);
    }catch(e){setError(message(e));}
    finally{setSaving(false);setBusy(false);}
  }
  function subtitles(){
    const a=document.createElement("a");
    const url=URL.createObjectURL(new Blob(["\uFEFF",srt(sheet,draft)],{type:"text/plain;charset=utf-8"}));
    a.download=filename+".srt";a.href=url;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  return <>
    <audio ref={speech} onEnded={()=>setListening(false)}/>
    <audio ref={audio} loop preload="metadata" src={songUrl(draft.music)||undefined}/>
    <div className="studio-grid" inert={busy}>
      <aside>
        <div className="studio-tools">
          <div><b>剪辑时间线</b><small>已选 {cues.length} / {clips.length}</small></div>
          <input type="search" aria-label="搜索片段" placeholder="搜索人物、台词、投票…" value={query} onChange={e=>setQuery(e.target.value)}/>
          <div>
            <button onClick={()=>choose(()=>true)}>全选</button>
            <button disabled={!picks.size} title="按交锋、关键发言和结局筛选，保留相邻回应" onClick={()=>choose(c=>picks.has(c.id))}>自动高光</button>
            <button disabled={!starred} onClick={()=>choose(c=>!!draft.edits[c.id]?.star)}>仅星标 {starred}</button>
          </div>
        </div>
        <div className="studio-list" ref={sourceList}>
          {!filtered.length && <p>没有匹配的片段</p>}
          {filtered.map(c=>{
            const e=draft.edits[c.id];
            const name=c.speaker?.name ?? c.label;
            return <div key={c.id} aria-current={current?.id===c.id} className={e?.skip?"omitted":""}>
              <input type="checkbox" checked={!e?.skip} aria-label={"保留"+name+"片段"+c.id} onChange={()=>edit(c.id,{skip:!e?.skip})}/>
              <button className="studio-row" disabled={!!e?.skip} onClick={()=>seek(cues.find(s=>s.id===c.id)!.start)}>
                <span>{c.round>0?"第"+c.round+"轮 · ":""}{name} {c.take && <em>已配</em>} {c.highlight && <em>{c.highlight}</em>}<small>{clock(c.seconds)}</small></span>
                <small>{c.text}</small>
              </button>
              <button className="studio-star" aria-pressed={!!e?.star} aria-label={"星标"+name+"片段"+c.id} onClick={()=>edit(c.id,{star:!e?.star})}>{e?.star?"★":"☆"}</button>
            </div>;
          })}
        </div>
      </aside>
      <section className="studio-monitor">
        <div className="studio-screen">
          {file?<video controls playsInline src={file.url} aria-label="成片回看"/>:
            <canvas ref={canvas} width={width} height={height} aria-label="视频预览"/>}
          {!current && <p>在时间线勾选片段开始制作</p>}
        </div>
        {file?<div className="studio-play"><button onClick={()=>setFile(undefined)}>返回剪辑</button>
          <a download={file.name} href={file.url}>下载 {file.name.split(".").pop()?.toUpperCase()} · {(file.blob.size/1048576).toFixed(1)} MB</a>
          <button className="studio-primary" disabled={!!savedPath} onClick={()=>void saveLocal()}>{savedPath?"已保存到本机":"保存到本机"}</button></div>:
        <div className="studio-play">
          <button disabled={!current} onClick={()=>{setListening(false);if(time>=duration)seek(0);setPlaying(!playing);}}>{playing?"暂停":"播放"}</button>
          <input type="range" aria-label="成片进度" step=".01" min="0" max={duration} value={time} onChange={e=>seek(+e.target.value)}/>
          <small>{clock(time)} / {clock(duration)}</small>
          <button disabled={!current} onClick={()=>void canvas.current?.requestFullscreen?.().catch(()=>setError("当前浏览器不支持全屏。"))}>全屏</button>
        </div>}
        {current && !file && <div className="studio-cut">
          <div>
            <b>{current.speaker?.name ?? current.label} · {index+1}</b>
            <label>时长 <input key={current.id+"-"+current.seconds} type="number" aria-label="片段时长" min="1" max="600" step=".1" defaultValue={current.seconds}
              onKeyDown={e=>{if(e.key==="Enter") e.currentTarget.blur();}}
              onBlur={e=>{const seconds=Number(e.target.value);if(seconds>=1 && seconds<=600 && seconds!==current.seconds)edit(current.id,{seconds:Math.round(seconds*10)/10});else e.target.value=String(current.seconds);}}/> 秒</label>
            {current.speaker && <StageSelect label="片段镜头" value={current.shot}
              options={[{value:"auto",label:"自动镜头"},{value:"solo",label:"单人特写"},{value:"duet",label:"双人同框",disabled:!current.listener},{value:"scene",label:"空镜字幕"}]}
              onChange={v=>edit(current.id,{shot:v as Shot})}/>}
            <button onClick={()=>edit(current.id,{text:undefined,seconds:undefined,shot:undefined})}>还原本段</button>
          </div>
          <textarea rows={2} aria-label="片段字幕" value={selected?.text??current.text} onChange={e=>edit(current.id,{text:e.target.value})}/>
        </div>}
      </section>
      <section className="studio-options">
        <div className="studio-voice">
          <strong>人物配音 <small>{cast.label}</small></strong>
          {!cast.configured && <small>未配置配音密钥，暂时只能使用缓存。</small>}
          {current && current.type!=="intro" ? <>
            <label>{current.speaker?.name??"法官"} · 音色</label>
            <StageSelect label="人物音色" value={voiceFor(current,cast)} disabled={!voiceKey(current)}
              options={voiceFor(current,cast)?cast.options:[{value:"",label:"请选择音色"},...cast.options]}
              onChange={voice=>{if(voice)void assign(current,voice);}}/>
            <small>{voiceKey(current)?"更换音色会同步至该人物的所有对局。":"旧档案缺少人物编号，无法自动匹配声音。"}</small>
            {current.take ? <div className="studio-aspect">
              <button onClick={()=>{setPlaying(false);setListening(!listening);}}>{listening?"停止":"试听本段"}</button>
              <button onClick={()=>{const next={...takes};delete next[current.id];align(next,cast,false);}}>移除</button>
            </div> : <button className="studio-primary" disabled={muted} onClick={()=>void dub(false)}>生成并试听本段</button>}
          </> : <small>选择左侧台词可单独试听。片头不配音。</small>}
          <label className="studio-voice-count">已配 {count} / {lines.length}
            <input type="checkbox" checked={!muted} onChange={()=>align(takes,cast,!muted)}/>启用人声</label>
          <button disabled={muted || !missing.length} onClick={()=>void dub(true)}>补齐配音 · {lines.length-count} 段</button>
          <small>生成时将对应台词发给{cast.label}，按量计费。重复台词和音色优先使用缓存。</small>
        </div>
        <label>节目标题<input aria-label="节目标题" value={draft.title} maxLength={40} onChange={e=>change({title:e.target.value})}/></label>
        <div>画幅<div className="studio-aspect">{[false,true].map(v=><button key={String(v)} aria-pressed={draft.portrait===v} onClick={()=>change({portrait:v})}>{v?"9:16 竖版":"16:9 横版"}</button>)}</div></div>
        <div>输出尺寸<StageSelect label="输出尺寸" value={String(draft.resolution)} options={[720,1080,1440,2160].map(r=>({value:String(r),label:dimensions({...draft,resolution:r}).join(" × ")}))}
          onChange={v=>change({resolution:Number(v)})}/></div>
        <div>背景音乐<StageSelect label="视频配乐" value={draft.music} options={[...Object.entries(titles).map(([value,label])=>({value:value as Song,label})),{value:"none",label:"无配乐"}]} onChange={v=>change({music:v as Music})}/></div>
        <label>配乐音量 · {draft.volume}%<input type="range" min="0" max="100" disabled={draft.music==="none"} value={draft.volume} onChange={e=>change({volume:+e.target.value})}/></label>
        <small>{saved?"草稿已保存在此浏览器":"草稿保存失败，请检查浏览器存储空间"}。只使用公开记录，含已公布的终局身份。剪辑不会修改对局。</small>
      </section>
    </div>
    <footer className="studio-bottom">
      {dubbing?<><span role="status">{dubbing}</span>{controller.current && <button onClick={()=>controller.current?.abort()}>停止配音</button>}</>:saving?<span role="status">正在写入本机成片目录…</span>:busy?<><span role="status">正在本机渲染 · {progress}%</span><progress max={100} value={progress}/><button onClick={()=>controller.current?.abort()}>取消导出</button></>:
        <><small role="status">{error || (savedPath ? "已保存 · "+savedPath : file ? "保存到本机会写入项目的 data/exports 目录" : "24 帧/秒 · 优先导出 MP4，不支持时使用 WebM")}</small>
          <button disabled={!current} onClick={subtitles}>导出字幕</button>
          <button disabled={!current} onClick={()=>void render(true)}>导出本段</button>
          <button className="studio-primary" disabled={!current} onClick={()=>void render(false)}>导出成片 · {clock(duration)}</button>
        </>}
    </footer>
  </>;
}
