import { useEffect, useMemo, useRef, useState } from "react";
import type { PostgameAnalysis } from "../../../server/analysis";
import type { VoiceReview } from "../../../server/review-voices";
import { ROLE_NAMES } from "../../../shared/boards";
import { isWolf } from "../../../shared/victory";
import { api } from "../api";
import { Avatar } from "../Avatar";
import { PostgameAnalysisReport } from "../PostgameAnalysis";
import { portraitUrl } from "../portraits";
import { Emphasized } from "../speech-mark";
import { naturalSeats } from "../viewpoint";
import type { View } from "../view-types";
import type { TheatrePlayer } from "./DayTheatre";
import { ballotById, ballotRows } from "./DecisionTheatre";
import { buildReviewTimeline, filteredReviewChapters, initialReviewNode, locateReviewEvent, reviewActorLabel, reviewScene, type ReviewChapter, type ReviewFilter, type ReviewNode } from "./review-timeline";
import { moonTheatreThemeStyle, theatreMaterials, type MoonTheme } from "./tokens";

type Report = PostgameAnalysis & { voices: VoiceReview | null; voiceReviewAvailable?:boolean };
type WorkspaceProps = {
  gameId:string; theme:MoonTheme; art:boolean; active:boolean; initialEventId?:number;
  report:Report|null; reportLoading:boolean; reportError:string;
  onRetryReport:()=>void; onGenerateVoices?:()=>void; onReturn:()=>void;
  onReplay:(gameId:string,cursor:number,eventId:number)=>void;
};
const results:Record<string,string>={good:"好人阵营胜利",wolves:"狼人阵营胜利",draw:"本局平局",aborted:"对局中止"};

function ReviewIcon({name}:{name:"eye"|"left"|"right"|"play"|"sun"|"moon"|"book"|"back"}){
  const paths={eye:<><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></>,
    left:<path d="m15 5-7 7 7 7"/>,right:<path d="m9 5 7 7-7 7"/>,play:<path d="m9 5 12 7-12 7Z"/>,
    sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></>,
    moon:<path d="M20 16A9 9 0 0 1 8 4a9 9 0 1 0 12 12Z"/>,
    book:<><path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14"/></>,
    back:<path d="M10 5 3 12l7 7M3 12h18"/>};
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function ReviewPortrait({player,art,large=false,v}:{player:TheatrePlayer;art:boolean;large?:boolean;v:View}){
  const url=portraitUrl(player.portrait??player.name,large&&art?"idle-bust":"idle");
  const [failed,setFailed]=useState<string>();
  return url&&url!==failed ? <img src={url} alt="" draggable={false} onError={()=>setFailed(url)}/>:
    <Avatar name={player.portrait??player.name} agent={player.agent} color={player.color} index={v.players.indexOf(player)}/>;
}

/** Never use the surrounding theatre's audience frame as a source for the
 * private report. Read only the explicitly requested, completed god frame. */
async function readReviewFrame(gameId:string,cursor?:number){
  const query=new URLSearchParams({id:gameId,god:"true"});
  if(cursor!==undefined)query.set("cursor",String(cursor));
  const v=await api<View>("state?"+query);
  if(v.id!==gameId||!v.privateState)throw new Error("无法读取这局的上帝视角存档");
  return v;
}

export function Timeline({v,chapters,filter,onFilter,selected,expanded,onExpand,onSelect,art,allCount,keyCount}:{
  v:View;chapters:ReviewChapter[];filter:ReviewFilter;onFilter:(f:ReviewFilter)=>void;selected?:ReviewNode;expanded?:string;
  onExpand:(key:string)=>void;onSelect:(n:ReviewNode)=>void;art:boolean;allCount:number;keyCount:number;
}){
  const scroll=useRef<HTMLDivElement>(null);
  const activeRow=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const container=scroll.current,row=activeRow.current;
    if(!container||!row)return;
    const list=row.parentElement;
    if(list){
      const a=list.getBoundingClientRect(),b=row.getBoundingClientRect();
      if(b.top<a.top)list.scrollTop-=a.top-b.top+5;
      else if(b.bottom>a.bottom)list.scrollTop+=b.bottom-a.bottom+5;
    }
    const a=container.getBoundingClientRect(),b=row.getBoundingClientRect();
    if(b.top<a.top)container.scrollTop-=a.top-b.top+8;
    else if(b.bottom>a.bottom)container.scrollTop+=b.bottom-a.bottom+8;
  },[selected?.event.id,expanded,filter]);
  return <aside className="moon-review-timeline" aria-label="对局时间线">
    <div className="moon-review-timeline-head">
      <h2>对局时间线</h2>
      <p>{v.players.length} 人局 · {v.round} 轮 · {allCount} 个节点</p>
      <div className="moon-review-filters" role="group" aria-label="筛选事件">
        <button type="button" aria-pressed={filter==="all"} onClick={()=>onFilter("all")}>全部事件 <span>{allCount}</span></button>
        <button type="button" aria-pressed={filter==="key"} onClick={()=>onFilter("key")}>关键决策 <span>{keyCount}</span></button>
      </div>
    </div>
    <div className="moon-review-chapters" ref={scroll}>
      {chapters.map(c=>{
        const open=expanded===c.key,chosen=selected?.groupKey===c.key;
        const preview=c.nodes.find(n=>n.key)??c.nodes[0];
        return <section className="moon-review-chapter" key={c.key} data-scene={c.scene} data-chosen={chosen}>
          <button className="moon-review-chapter-toggle" type="button" aria-expanded={open} onClick={()=>onExpand(c.key)}>
            <span className="moon-review-phase-icon"><ReviewIcon name={c.scene==="night"?"moon":c.key==="finished"?"book":"sun"}/></span>
            <span className="moon-review-chapter-info"><strong>{c.label}</strong><small>{preview?.label} · {c.nodes.length} 个节点</small></span>
            <span className="moon-review-chevron" data-open={open}><ReviewIcon name="right"/></span>
          </button>
          {open&&<div className="moon-review-events">{c.nodes.map(n=>{
            const current=n.event.id===selected?.event.id;
            const p=v.players.find(p=>p.id===n.focusId);
            return <button key={n.event.id} ref={current?activeRow:undefined} type="button" className="moon-review-event"
              aria-current={current?"true":undefined} onClick={()=>onSelect(n)}>
              {p?<span className="moon-review-event-face"><ReviewPortrait player={p} art={art} v={v}/></span>:<span className="moon-review-event-dot" aria-hidden="true"/>}
              <span className="moon-review-event-label"><strong>{p?reviewActorLabel(v,p.id)+" · ":""}{n.label}</strong>
                <small>{n.event.audience==="public"?"公开":"仅上帝"}{n.monologue?.text?" · 内心独白":""}{n.key?" · 关键决策":""}</small></span>
              {current?<ReviewIcon name="right"/>:n.key?<span className="moon-review-key-dot" title="关键决策" aria-hidden="true"/>:null}
            </button>;
          })}</div>}
        </section>;
      })}
      {!chapters.length&&<p className="moon-review-empty-text">没有符合筛选条件的事件。</p>}
    </div>
    <div className="moon-review-timeline-foot">关键决策依据已记录的行动与判断筛选，不代表事后因果评分。</div>
  </aside>;
}

export function ReviewDetail({v,node,art,chapter}:{v:View;node:ReviewNode;art:boolean;chapter?:ReviewChapter}){
  const [evidenceOpen,setEvidenceOpen]=useState(false);
  const e=node.event,actor=v.players.find(p=>p.id===e.playerId),focus=v.players.find(p=>p.id===node.focusId);
  const isPrivate=e.audience!=="public",monologue=node.monologue,assessment=node.assessment;
  const speech=e.type==="speech"||e.type==="lastWords"||e.type==="wolfDiscuss";
  const heading=isPrivate?(e.type==="wolfDiscuss"?"狼队私密发言":"私密行动记录"):(speech?node.label:"公开事件记录");
  const scene=e.stage==="finished"?(v.result==="wolves"?"night":"day"):reviewScene(e);
  const actorRole=focus?.role ? ROLE_NAMES[focus.role] : undefined;
  const ballot=e.type==="votes"?ballotById(v,e.id):undefined;
  const tally=ballot?ballotRows(ballot):undefined;
  return <section className="moon-review-detail" aria-label="事件详情">
    <div className="moon-review-detail-head">
      {node.key&&<span className="moon-review-key-mark">◆ 关键决策</span>}
      <h2>{chapter?.label??"对局"} · {focus?reviewActorLabel(v,focus.id)+" · ":""}{node.label}</h2>
      <small>事件 #{e.id+1}</small>
    </div>
    <div className="moon-review-scene" data-scene={scene} data-private={isPrivate} data-actor={!!focus}>
      <div className="moon-review-scene-label"><span>{chapter?.label??"终局"}</span><strong>{e.type==="result"||e.type==="reveal"?results[v.result??""]:node.label}</strong>{focus&&<small>{reviewActorLabel(v,focus.id)}</small>}</div>
      {focus&&<div className="moon-review-scene-figure"><ReviewPortrait player={focus} v={v} art={art} large/></div>}
      <span className="moon-review-scene-note">事件演出预览</span>
    </div>
    <div className="moon-review-actor">
      {focus?<><span className="moon-review-actor-face"><ReviewPortrait player={focus} v={v} art={art}/></span><strong>{reviewActorLabel(v,focus.id)}</strong>
        {actorRole&&<span className="moon-review-role" data-wolf={!!focus.role&&isWolf(focus.role)}>真实身份 · {actorRole}</span>}</>:<strong>裁判记录</strong>}
      <span className="moon-review-audience">{isPrivate?<><ReviewIcon name="eye"/> 仅上帝可见</>:"对局公开记录"}</span>
    </div>
    <div className="moon-review-reading" key={e.id}>
      <section className="moon-review-reading-pane" aria-label={heading}>
        <h3><span>{heading}</span>{isPrivate&&<small>仅上帝可见</small>}</h3>
        <div className="moon-review-text-scroll" tabIndex={0}>
          {tally&&<div className="moon-review-tally" aria-label="本次投票的真实票型">
            {tally.ranked.map(row=><div key={row.target} className="moon-review-tally-row"><strong>{reviewActorLabel(v,row.target??undefined)??"未知席位"}</strong>
              <span>{row.voters.map(({voter})=>String(v.players.find(p=>p.id===voter)?.seat??"?").padStart(2,"0")+(row.weighted===voter?" ×1.5":"")).join(" · ")}</span>
              <b>{row.score} 票</b></div>)}
            <div className="moon-review-tally-row"><strong>弃票</strong><span>{tally.abstain.voters.map(({voter})=>reviewActorLabel(v,voter)??"未知席位").join(" · ")}</span><b>{tally.abstain.score} 张</b></div>
          </div>}
          <p className="moon-review-text"><Emphasized text={naturalSeats(e.text)}/></p>
          {e.type==="assessment"&&assessment&&<p className="moon-review-muted">本事件为行动前判断，详细依据见下方。</p>}
        </div>
      </section>
      <section className="moon-review-reading-pane moon-review-inner" aria-label="内心独白，仅上帝视角可见">
        <h3><span><ReviewIcon name="eye"/> {evidenceOpen?"决策依据":"内心独白"}</span><span className="moon-review-private-actions"><small>仅上帝视角可见</small>
          {(node.strategy||assessment)&&<button type="button" aria-pressed={evidenceOpen} onClick={()=>setEvidenceOpen(x=>!x)}>{evidenceOpen?"返回独白":"决策依据"}</button>}</span></h3>
        <div className="moon-review-text-scroll" tabIndex={0} key={String(evidenceOpen)}>
          {!evidenceOpen&&<>{monologue?.text?<p className="moon-review-text"><Emphasized text={naturalSeats(monologue.text)}/></p>:
            <p className="moon-review-muted">{monologue?"该行动仅收录情绪，没有独白文本。":actor?"该事件未收录内心独白。":"裁判事件没有人物独白。"}</p>}
          {monologue?.emotion&&<div className="moon-review-mood"><strong>{monologue.emotion.mood} · {monologue.emotion.intensity}/100</strong>{monologue.emotion.cause&&<span>{naturalSeats(monologue.emotion.cause)}</span>}<small>行动前情绪估算</small></div>}</>}
          {evidenceOpen&&(node.strategy||assessment)&&<div className="moon-review-evidence">
            {node.strategy&&<div><h4>策略摘要 · 模型自述</h4><p><Emphasized text={naturalSeats(node.strategy.text)}/></p></div>}
            {assessment&&<div><h4>判断快照 · 行动前</h4><p className="moon-review-muted">模型当时的判断可能失实，不等同于真实动机。</p>
              {(["suspects","trusted"] as const).map(key=><section key={key}><h5>{key==="suspects"?"怀疑":"信任"}</h5>
                {assessment.assessment[key].length?assessment.assessment[key].map((item,i)=><p key={i}><b>{reviewActorLabel(v,item.playerId)??item.playerId}：</b>{naturalSeats(item.reason)}</p>):<p>暂无明确对象</p>}</section>)}
              <h5>下一步意图</h5><p>{naturalSeats(assessment.assessment.intent)}</p>
            </div>}
          </div>}
        </div>
      </section>
    </div>
  </section>;
}

export function ReviewWorkspace({gameId,theme,art,active,initialEventId,report,reportLoading,reportError,onRetryReport,onGenerateVoices,onReturn,onReplay}:WorkspaceProps){
  const [view,setView]=useState<View|null>(null),[error,setError]=useState(""),[revision,setRevision]=useState(0);
  const [page,setPage]=useState<"timeline"|"report">("timeline");
  const [filter,setFilter]=useState<ReviewFilter>("all"),[selectedId,setSelectedId]=useState<number>(),[expanded,setExpanded]=useState<string>();
  const [seeking,setSeeking]=useState(false),[seekError,setSeekError]=useState("");
  const generation=useRef(0);
  useEffect(()=>{
    if(!active){generation.current++;setSeeking(false);return;}
    const serial=++generation.current;
    setView(null);setError("");setSeekError("");setSeeking(false);setFilter("all");setPage("timeline");
    setSelectedId(undefined);setExpanded(undefined);
    void readReviewFrame(gameId).then(v=>{
      if(serial!==generation.current)return;
      if(v.stage!=="finished"||!v.result||v.cursor!==v.frameCount-1)throw new Error("对局尚未结束，无法打开复盘");
      setView(v);
      const chapters=buildReviewTimeline(v);
      const initial=chapters.flatMap(c=>c.nodes).find(n=>n.event.id===initialEventId)??initialReviewNode(chapters);
      setSelectedId(initial?.event.id);setExpanded(initial?.groupKey);
    }).catch(e=>{if(serial===generation.current)setError((e as Error).message);});
    return()=>{generation.current++;};
  },[active,gameId,revision,initialEventId]);
  const current=view?.id===gameId?view:null;
  const chapters=useMemo(()=>current?buildReviewTimeline(current):[],[current]);
  const visible=useMemo(()=>filteredReviewChapters(chapters,filter),[chapters,filter]);
  const allNodes=useMemo(()=>chapters.flatMap(c=>c.nodes),[chapters]);
  const nodes=useMemo(()=>visible.flatMap(c=>c.nodes),[visible]);
  const selected=nodes.find(n=>n.event.id===selectedId)??nodes[0];
  const index=selected?nodes.indexOf(selected):-1;
  const chapter=selected&&visible.find(c=>c.key===selected.groupKey);
  const select=(n:ReviewNode)=>{setSelectedId(n.event.id);setExpanded(n.groupKey);setSeekError("");};
  function changeFilter(f:ReviewFilter){
    setFilter(f);
    const matches=filteredReviewChapters(chapters,f).flatMap(c=>c.nodes);
    const next=matches.find(n=>n.event.id===selectedId)??matches.find(n=>n.event.id>=(selectedId??0))??matches.at(-1);
    if(next)select(next);else {setSelectedId(undefined);setExpanded(undefined);}
  }
  async function seek(){
    if(!current||!selected||seeking)return;
    const serial=generation.current;
    setSeeking(true);setSeekError("");
    try{
      const cursor=await locateReviewEvent(current,selected.event.id,i=>readReviewFrame(gameId,i));
      if(serial===generation.current)onReplay(gameId,cursor,selected.event.id);
    }catch(e){if(serial===generation.current)setSeekError((e as Error).message);}
    finally{if(serial===generation.current)setSeeking(false);}
  }
  const validReport=report?.gameId===gameId?report:null;
  return <div className="moon-review-workspace" style={moonTheatreThemeStyle(theme)} data-material={theatreMaterials[theme].material}>
    <header className="moon-review-header">
      <div className="moon-review-brand"><img src="/icons/moon-wolf-title.webp" alt="月下疑局"/><h1>赛后复盘</h1></div>
      <div className="moon-review-result" data-result={current?.result??validReport?.result}><strong>{current?.result?results[current.result]:validReport?.resultLabel??"赛后档案"}</strong>{(current||validReport)&&<span>第 {current?.round??validReport?.rounds} 天</span>}</div>
      <div className="moon-review-header-actions"><span className="moon-review-god"><ReviewIcon name="eye"/> 上帝视角</span><button type="button" onClick={onReturn} className="moon-review-return"><ReviewIcon name="back"/> 返回结算</button></div>
    </header>
    <nav className="moon-review-nav" aria-label="复盘内容">
      <div role="group" aria-label="复盘页面"><button type="button" aria-pressed={page==="timeline"} onClick={()=>setPage("timeline")}>事件复盘</button><button type="button" aria-pressed={page==="report"} onClick={()=>setPage("report")}><ReviewIcon name="book"/> 完整复盘报告</button></div>
      <span>{page==="timeline"?"只读存档 · 按事件浏览":"决策质量、逐日点评、评分与赛后寄语"}</span>
    </nav>
    {page==="report"?<main className="moon-review-report-scroll">
      {validReport?<>{validReport.voiceReviewAvailable&&!validReport.voices&&onGenerateVoices&&<div className="moon-review-generate"><span>本地复盘已就绪，模型点评尚未生成。</span><button type="button" onClick={onGenerateVoices}>生成模型点评（可能计费）</button></div>}<PostgameAnalysisReport report={validReport} voices={validReport.voices}/></>:
        <div className="moon-review-state" role="status"><h2>{reportLoading?"正在整理复盘报告": "复盘报告暂不可用"}</h2>{reportError&&<p>{reportError}</p>}{!reportLoading&&<button type="button" onClick={onRetryReport}>重新读取报告</button>}</div>}
    </main>:current?<main className="moon-review-layout">
      <Timeline v={current} chapters={visible} filter={filter} onFilter={changeFilter} selected={selected} expanded={expanded}
        onExpand={key=>setExpanded(expanded===key?undefined:key)} onSelect={select} art={art} allCount={allNodes.length} keyCount={allNodes.filter(n=>n.key).length}/>
      {selected?<ReviewDetail key={selected.event.id} v={current} node={selected} art={art} chapter={chapter}/>:<div className="moon-review-state"><h2>没有可展示的事件</h2><p>可以切换完整复盘报告查看本局信息。</p></div>}
    </main>:<main className="moon-review-layout moon-review-loading">
      <div className="moon-review-state" role="status"><h2>{error?"无法读取对局时间线":"正在读取对局时间线"}</h2><p>{error||"从已结束的存档加载事件与独白。"}</p>{error&&<button type="button" onClick={()=>setRevision(x=>x+1)}>重新读取</button>}</div>
    </main>}
    {page==="timeline"&&<footer className="moon-review-footer">
      <button type="button" disabled={index<=0||seeking} onClick={()=>select(nodes[index-1])}><ReviewIcon name="left"/> 上一事件</button>
      <div className="moon-review-position" aria-live="polite"><strong>{chapter?.label??"对局时间线"}{selected?" · "+selected.label:""}</strong><span>{index>=0?index+1:0} / {nodes.length} 个节点</span>{seekError&&<span className="moon-review-seek-error" role="alert">{seekError}</span>}</div>
      <button type="button" disabled={index<0||index>=nodes.length-1||seeking} onClick={()=>select(nodes[index+1])}>下一事件 <ReviewIcon name="right"/></button>
      <button type="button" className="moon-review-play" title="以上帝视角定位到对应存档帧并暂停" disabled={!selected||seeking} onClick={()=>void seek()}><ReviewIcon name="play"/>{seeking?"定位存档中…":"定位该事件"}</button>
    </footer>}
  </div>;
}
