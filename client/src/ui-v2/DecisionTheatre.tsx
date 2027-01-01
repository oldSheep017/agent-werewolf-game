import { useState, type CSSProperties } from "react";
import { ROLE_NAMES } from "../../../shared/boards";
import { DEFAULT_WIN_RULE, isWolf, victory } from "../../../shared/victory";
import { portraitUrl } from "../portraits";
import type { View } from "../view-types";
import type { TheatreEvent, TheatrePlayer } from "./DayTheatre";

type Vote = { voter: string; target: string | null };
export type DecisionPhase = "vote" | "finale";
type VoteData = { votes?: Record<string, string | null>; tally?: Record<string, number>; runoff?: boolean };
type ExileData = { exiled?: string | null; foolReveal?: boolean };
export type PublicBallot = { event: TheatreEvent; votes: Vote[]; tally?: Record<string, number>; runoff: boolean; sheriff: string | null; outcome?: TheatreEvent };

export function decisionPhase(uiV2: boolean, stage: View["stage"], scene: string, immersive: boolean): DecisionPhase | null {
  if (!uiV2 || immersive) return null;
  if (stage === "finished") return "finale";
  return scene === "dusk" && (stage === "day" || stage === "tie") ? "vote" : null;
}

export function decisionDefaultTab(phase: DecisionPhase, speech: boolean) {
  return phase === "finale" ? "identity" : speech ? "speech" : "votes";
}

/** The badge can have moved *after* this ballot. Use the public direction
 * and handover events preceding it, not the next frame's badge. */
export function ballotSheriff(v: Pick<View,"events"|"sheriff">, eventId: number) {
  let sheriff: string | null | undefined;
  for (const event of v.events) {
    if (event.id >= eventId) break;
    if (event.audience !== "public") continue;
    if (event.type === "sheriffDirection" && event.playerId) sheriff = event.playerId;
    if (event.type === "badge") {
      const data=event.data as {to?: string; destroyed?: boolean} | undefined;
      if (data?.to) sheriff=data.to;
      else if (data?.destroyed) sheriff=null;
    }
  }
  // Old records may lack public direction/transfer events. A weighted chip
  // is only shown when the recorded tally also agrees (see ballotRows).
  return sheriff === undefined ? v.sheriff : sheriff;
}

export function ballotById(v: Pick<View,"events"|"sheriff">, id: number): PublicBallot | undefined {
  const index=v.events.findIndex(e=>e.id===id && e.type==="votes" && e.audience==="public");
  if(index<0) return;
  const event=v.events[index];
  const data=event.data as VoteData | undefined;
  let outcome: TheatreEvent | undefined;
  for (const next of v.events.slice(index+1)) {
    if (next.round!==event.round || (next.audience==="public" && ["night","dawn","voting","votes"].includes(next.type))) break;
    if (next.audience==="public" && (next.type==="exile" || next.type==="tie")) { outcome=next; break; }
  }
  return {
    event, votes:Object.entries(data?.votes??{}).map(([voter,target])=>({voter,target})),
    tally:data?.tally, runoff:!!data?.runoff, sheriff:ballotSheriff(v,id), outcome,
  };
}

export function currentPublicBallot(v: Pick<View,"events"|"sheriff"|"round"|"taskKind"|"stage">) {
  if(v.taskKind==="sheriffVote" || v.taskKind==="vote" || v.stage==="night") return;
  for (let i=v.events.length-1;i>=0;i--) {
    const e=v.events[i];
    if(e.round!==v.round) break;
    if(e.audience!=="public") continue;
    if(["night","dawn","voting"].includes(e.type)) break;
    if(e.type==="votes") return ballotById(v,e.id);
  }
}

/** Partial rows only use the votes that have been turned. The immutable
 * engine tally is authoritative after the final card, including half votes. */
export function ballotRows(ballot: PublicBallot, revealed=ballot.votes.length) {
  const count= Math.max(0,Math.min(ballot.votes.length,revealed));
  const complete=count===ballot.votes.length;
  const rows=new Map<string|null,{target:string|null; voters:Vote[]; score:number; weighted?:string}>();
  for(const vote of ballot.votes.slice(0,count)){
    let row=rows.get(vote.target);
    if(!row){row={target:vote.target,voters:[],score:0};rows.set(vote.target,row);}
    row.voters.push(vote);
    row.score+=vote.target && vote.voter===ballot.sheriff ? 1.5 : 1;
    if(vote.target && vote.voter===ballot.sheriff) row.weighted=vote.voter;
  }
  if(complete && ballot.tally){
    for(const row of rows.values()){
      if(!row.target)continue;
      const actual=ballot.tally[row.target];
      if(typeof actual==="number" && Number.isFinite(actual)){
        row.score=actual;
        if(actual!==row.voters.length+.5) row.weighted=undefined;
      }
    }
  }
  const ranked=[...rows.values()].filter(row=>row.target!==null).sort((a,b)=>b.score-a.score);
  const abstain=rows.get(null)??{target:null,voters:[],score:0};
  return {ranked,abstain,total:ranked.reduce((sum,row)=>sum+row.score,0),complete,count,
    weighted:ranked.some(r=>r.score>r.voters.length)};
}

export function ballotOutcome(ballot: PublicBallot) {
  const event=ballot.outcome;
  if (!event) return undefined;
  if(event.type==="tie") return {kind:"tie" as const,label:"最高票平票",detail:event.text};
  const data=event.data as ExileData | undefined;
  if(data?.exiled && data.foolReveal) return {kind:"fool" as const,id:data.exiled,label:"白痴翻牌 · 免于放逐",detail:event.text};
  if(data?.exiled) return {kind:"exile" as const,id:data.exiled,label:"被放逐",detail:"身份暂不公开"};
  return {kind:"none" as const,label:"本轮无人放逐",detail:event.text};
}

const seat=(p:TheatrePlayer,index:number)=>String(p.seat??index+1).padStart(2,"0");
function playerLabel(players: View["players"],id:string) {
  const i=players.findIndex(p=>p.id===id);
  return i>=0 ? seat(players[i],i)+" "+players[i].name : "未知席位";
}

/** Real character assets, with an accessible name on the parent control. */
function DecisionPortrait({player,art=true,small=false}:{player:TheatrePlayer;art?:boolean;small?:boolean}) {
  const name=player.portrait??player.name;
  const url=portraitUrl(name,art&&!small?"idle-bust":"idle");
  const [failed,setFailed]=useState<string>();
  return url && failed!==url ? <img src={url} alt="" draggable={false} onError={()=>setFailed(url)}/> : <span className="moon-decision-initial">{player.name.slice(0,1)}</span>;
}

export function BallotResults({ballot,players,revealed,art=true,collecting=false,sheriffVote=false,seeking=false,onSelect}:{
  ballot?:PublicBallot;players:View["players"];revealed?:number;art?:boolean;collecting?:boolean;sheriffVote?:boolean;seeking?:boolean;onSelect?:(id:string)=>void;
}) {
  if(!ballot || seeking) return <div className="moon-ballot-wait" role="status">
    <span className="moon-ballot-envelope" aria-hidden="true">✉</span>
    <h3>{seeking?"正在读取记录":collecting?"选票封存中":"选票尚未揭晓"}</h3>
    <p>{seeking?"":sheriffVote?"警长竞选结果由裁判公布。":collecting?"收齐选票后统一揭晓，未公开的选票不会提前展示。":"本轮公开票型将在裁判公布后显示。"}</p>
  </div>;
  const {ranked,abstain,total,complete,count,weighted}=ballotRows(ballot,revealed);
  const result=complete?ballotOutcome(ballot):undefined;
  const denominator=Math.max(1,total+abstain.score);
  const top=ranked[0]?.score;
  const tied=complete&&ranked.filter(row=>row.score===top).length>1;
  return <section className="moon-ballot-result" aria-label="本轮公开票型">
    <div className="moon-ballot-metrics">
      <div><small>{ballot.runoff?"第二轮投票":"第一轮投票"}</small><strong aria-label={count+"/"+ballot.votes.length+" 张选票已揭晓"}>{count}<span>/{ballot.votes.length}</span></strong><small>选票已揭晓</small></div>
      <div className="moon-ballot-weighted"><small>加权有效票</small><strong>{total}<span> 票</span></strong>{weighted&&<small className="moon-ballot-sheriff">◆ 警长票权 1.5</small>}</div>
    </div>
    <div className="moon-ballot-ranking">
      {ranked.map((row,i)=>{
        const p=players.find(p=>p.id===row.target);
        const rank=ranked.findIndex(other=>other.score===row.score)+1;
        const highest=complete&&row.score===top;
        const name=row.target?playerLabel(players,row.target):"未知席位";
        const content=<>{p&&<span className="moon-ballot-face"><DecisionPortrait player={p} art={art} small/></span>}<b>{name}</b></>;
        return <article className="moon-ballot-row" data-leading={highest} data-tied={highest&&tied} key={row.target} style={{"--vote-width":Math.min(100,100*row.score/denominator)+"%"} as CSSProperties}>
          <span className="moon-ballot-rank">{rank}</span>
          <div className="moon-ballot-row-body">
            <div className="moon-ballot-row-title">
              {onSelect&&p?<button className="moon-ballot-candidate" type="button" onClick={()=>onSelect(p.id)}>{content}</button>:<span className="moon-ballot-candidate">{content}</span>}
              <strong>{row.score}<small> 票</small></strong>
            </div>
            <div className="moon-ballot-bar" aria-hidden="true"><i style={{"--row-tone":i===0?"var(--moon-wolf)":i===1?"var(--moon-accent)":"var(--moon-focus)"} as CSSProperties}/></div>
            <div className="moon-ballot-voters"><small>投票席位</small>{row.voters.map(({voter})=>{
              const vi=players.findIndex(p=>p.id===voter);
              const label=vi>=0?seat(players[vi],vi):"?";
              const weighted=row.weighted===voter;
              return onSelect&&vi>=0?<button key={voter} type="button" title={playerLabel(players,voter)} data-weighted={weighted} onClick={()=>onSelect(voter)}>{label}{weighted?" ×1.5":""}</button>:<span key={voter} data-weighted={weighted}>{label}{weighted?" ×1.5":""}</span>;
            })}</div>
          </div>
        </article>;
      })}
      {(complete||abstain.score>0)&&<article className="moon-ballot-row moon-ballot-abstain" style={{"--vote-width":100*abstain.score/denominator+"%"} as CSSProperties}>
        <span className="moon-ballot-rank" aria-hidden="true">∅</span><div className="moon-ballot-row-body"><div className="moon-ballot-row-title"><b>弃票</b><strong>{abstain.score}<small> 张</small></strong></div>
        <div className="moon-ballot-bar" aria-hidden="true"><i/></div>{abstain.voters.length>0&&<div className="moon-ballot-voters"><small>席位</small>{abstain.voters.map(({voter})=><span key={voter}>{playerLabel(players,voter)}</span>)}</div>}</div>
      </article>}
    </div>
    {result&&<div className="moon-ballot-verdict" data-kind={result.kind} role="status"><small>本轮放逐结果</small><strong>{"id" in result&&result.id?playerLabel(players,result.id)+" · ":""}{result.label}</strong><p>{result.detail}</p></div>}
    {!complete&&<p className="moon-ballot-pending" role="status">剩余 {ballot.votes.length-count} 张选票待揭晓</p>}
  </section>;
}

/** The last voter is not a finalist. Once every card is open, give equal
 * highest-scoring candidates the stage, and never imply an exile without
 * the official public outcome. The same rule covers a tied runoff. */
export function BallotVerdictStage({ballot,players,revealed,art=true}:{ballot:PublicBallot;players:View["players"];revealed:number;art?:boolean}) {
  const rows=ballotRows(ballot,revealed);
  const result=rows.complete?ballotOutcome(ballot):undefined;
  if(!result||(result.kind!=="tie"&&result.kind!=="none"))return null;
  const highest=rows.ranked[0]?.score;
  const leaders=rows.ranked.filter(row=>row.score===highest);
  const candidates=leaders.length>1?leaders:[];
  return <div className="moon-ceremony-turn moon-ceremony-verdict" data-kind={result.kind} aria-label={result.label}>
    <p>第 {ballot.event.round} 天 · {ballot.runoff?"平票重投":"放逐投票"}</p>
    <h2>{result.label}</h2>
    {candidates.length>0&&<div className="moon-tie-candidates" role="list" aria-label="并列最高票候选人"
      data-count={candidates.length} style={{"--tie-cols":Math.min(6,candidates.length),"--tie-mobile-cols":Math.min(4,candidates.length)} as CSSProperties}>
      {candidates.map(row=>{
        const p=players.find(player=>player.id===row.target);
        return <div className="moon-tie-candidate" key={row.target} role="listitem">
          {p&&<span className="moon-tie-portrait"><DecisionPortrait player={p} art={art} small/></span>}
          <strong>{row.target?playerLabel(players,row.target):"未知席位"}</strong>
          <span className="moon-tie-score">{row.score}<small> 票</small></span>
        </div>;
      })}
    </div>}
    <p className="moon-ceremony-verdict-detail">{result.detail}</p>
  </div>;
}

export function ExileStage({ballot,players,art=true,onSelect}:{ballot:PublicBallot;players:View["players"];art?:boolean;onSelect?:(id:string)=>void}) {
  const result=ballotOutcome(ballot);
  if(!result || !("id" in result)) return null;
  const p=players.find(p=>p.id===result.id);
  if(!p)return null;
  const score=ballotRows(ballot).ranked.find(row=>row.target===result.id)?.score;
  const content=<><span className="moon-exile-portrait"><DecisionPortrait player={p} art={art}/></span><span className="moon-exile-name">{playerLabel(players,p.id)}<em>{result.label}</em></span></>;
  return <div className="moon-exile-stage" data-kind={result.kind}>
    <span className="moon-decision-stage-tag">第 {ballot.event.round} 天 · 放逐揭晓</span>
    {onSelect?<button type="button" className="moon-exile-player" onClick={()=>onSelect(p.id)} aria-label={playerLabel(players,p.id)+"，"+result.label+"，查看身份卡与记录"}>{content}</button>:<div className="moon-exile-player">{content}</div>}
    {score!==undefined&&<span className="moon-exile-score"><strong>{score}<small> 票</small></strong><span>所得票数</span></span>}
  </div>;
}

const resultTitles:Record<string,string>={good:"好人阵营胜利",wolves:"狼人阵营胜利",draw:"本局平局",aborted:"对局中止"};
export function finaleDetails(v: Pick<View,"result"|"players"|"limits">) {
  const winner=v.result;
  const title=resultTitles[winner??""]??"对局结算";
  const rule=v.limits.winRule??DEFAULT_WIN_RULE;
  let detail=winner==="good"?"全部狼人已出局":winner==="draw"?"双方同时全灭":winner==="aborted"?"已达到轮数上限":"";
  if(winner==="wolves"){
    if(rule==="parity")detail="狼人已达成人数优势";
    else if(rule==="city")detail="全部好人已出局";
    else if(v.players.every(p=>p.role))detail=!v.players.some(p=>p.alive&&p.role==="villager")?"村民全部出局":"神职全部出局";
    else detail="狼人已达成屠边胜利条件";
  }
  const members=winner==="good"||winner==="wolves"?v.players.filter(p=>p.role && isWolf(p.role)===(winner==="wolves")):[];
  const living=members.filter(p=>p.alive);
  return {title,detail,members,living,rule};
}

export function FinaleStage({v,art=true,onSelect}:{v:View;art?:boolean;onSelect?:(id:string)=>void}) {
  if(v.stage!=="finished")return null;
  const {title,detail,living,rule}=finaleDetails(v);
  return <section className="moon-finale-stage" data-winner={v.result??"none"} aria-label="胜负结算演出">
    <div className="moon-finale-title">
      <small>第 {v.round} 天 · 终局</small>
      {v.result==="good"||v.result==="wolves"?<span className="moon-finale-seal" aria-hidden="true">{v.result==="good"?"☀":"☾"}</span>:null}
      <h2>{title}</h2>
      <p>{detail}</p>
    </div>
    {living.length>0&&<div className="moon-finale-winners" data-count={living.length} style={{"--winners":living.length} as CSSProperties} aria-label="获胜且存活的成员">
      {living.map((p,i)=>{
        const content=<><span className="moon-finale-portrait"><DecisionPortrait player={p} art={art}/></span><span>{playerLabel(v.players,p.id)}</span></>;
        return onSelect?<button type="button" key={p.id} onClick={()=>onSelect(p.id)} aria-label={playerLabel(v.players,p.id)+"，查看身份卡与记录"}>{content}</button>:<div key={p.id} style={{"--winner-index":i} as CSSProperties}>{content}</div>;
      })}
    </div>}
    <div className="moon-finale-foot"><span>{victory[rule].label}规则</span><span>{v.players.filter(p=>p.alive).length}/{v.players.length} 人存活</span></div>
  </section>;
}

export function IdentityReveal({v,art=true,onSelect}:{v:View;art?:boolean;onSelect?:(id:string)=>void}) {
  if(v.stage!=="finished")return null;
  const groups=[
    {id:"gods",name:"好人阵营 · 神职",members:v.players.filter(p=>p.role&&!isWolf(p.role)&&p.role!=="villager")},
    {id:"villagers",name:"好人阵营 · 村民",members:v.players.filter(p=>p.role==="villager")},
    {id:"wolves",name:"狼人阵营",members:v.players.filter(p=>p.role&&isWolf(p.role))},
    {id:"unknown",name:"身份记录缺失",members:v.players.filter(p=>!p.role)},
  ];
  return <section className="moon-identity-reveal" aria-label="终局身份揭晓">
    <div className="moon-identity-heading"><h3>身份揭晓</h3><small>{v.players.length} 位角色 · {v.players.filter(p=>p.alive).length} 人存活</small></div>
    {groups.filter(g=>g.members.length).map(g=><section key={g.id} className="moon-identity-group" data-camp={g.id}>
      <h4>{g.name}<span>{g.members.length} 人</span></h4>
      <div className="moon-identity-grid" style={{"--identity-cols":Math.min(4,g.members.length)} as CSSProperties}>
        {g.members.map(p=>{
          const content=<><span className="moon-identity-portrait"><DecisionPortrait player={p} art={art}/><small className="moon-identity-status">{p.alive?"存活":"出局"}</small></span><strong>{playerLabel(v.players,p.id)}</strong><span className="moon-identity-role">{p.role?ROLE_NAMES[p.role]:"未知身份"}</span>{p.id===v.sheriff&&<span className="moon-identity-badge">◆ 警长</span>}</>;
          return onSelect?<button type="button" key={p.id} className="moon-identity-seat" data-alive={p.alive} onClick={()=>onSelect(p.id)}>{content}</button>:<div key={p.id} className="moon-identity-seat" data-alive={p.alive}>{content}</div>;
        })}
      </div></section>)}
  </section>;
}
