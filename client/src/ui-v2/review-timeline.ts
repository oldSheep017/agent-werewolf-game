import type { View } from "../view-types";
import type { TheatreEvent } from "./DayTheatre";
import type { AssessmentSnapshot, Monologue } from "../../../server/engine";

export type ReviewFilter = "all" | "key";
export type ReviewNode = {
  event: TheatreEvent;
  label: string;
  key: boolean;
  focusId?: string;
  monologue?: Monologue;
  strategy?: TheatreEvent;
  assessment?: AssessmentSnapshot;
  groupKey: string;
};
export type ReviewChapter = {
  key: string;
  label: string;
  scene: "night" | "day" | "dusk";
  nodes: ReviewNode[];
};
const labels: Record<string, string> = {
  welcome:"玩家入席", night:"天黑", dawn:"天亮", speech:"公开发言", lastWords:"遗言",
  wolfDiscuss:"狼队密谈", wolfVote:"狼人投票", wolfChoice:"狼队共同目标", inspect:"预言家查验",
  potion:"女巫用药", guard:"守卫守护", guardSaved:"守卫成功", guardPierced:"同守同救",
  hunterTrigger:"猎人技能", hunterShoot:"猎人开枪", wolfBomb:"白狼王抉择",
  sheriff:"警长竞选", sheriffSignup:"竞选报名", sheriffWithdraw:"退水表态",
  sheriffVote:"警长投票", sheriffDirection:"警长发言顺序", badge:"警徽移交",
  voting:"开始投票", sealedVote:"封存选票", votes:"投票揭晓", tie:"平票",
  exile:"放逐结果", result:"胜负结算", reveal:"身份揭晓", exposure:"身份公开",
  strategy:"策略摘要", assessment:"判断快照",
};
const keyActions = new Set(["wolfDiscuss","wolfVote","wolfChoice","inspect","potion","guard","guardSaved","guardPierced",
  "hunterShoot","sheriffSignup","sheriffWithdraw","sheriffVote","sheriffDirection","badge","sealedVote","votes","tie","exile","result","exposure"]);
const supporting = new Set(["strategy","assessment"]);
const sameAction = (a: TheatreEvent, b: TheatreEvent) =>
  !!a.playerId && a.playerId === b.playerId && a.round === b.round && a.stage === b.stage;
function labelOf(e: TheatreEvent) {
  const data=e.data as { sheriff?: boolean; declined?: boolean; runoff?: boolean; foolReveal?: boolean }|undefined;
  if (e.type==="speech") return data?.sheriff ? "警上发言" : e.stage === "tie" ? "平票补充发言" : "公开发言";
  if(e.type==="wolfBomb")return data?.declined?"放弃自爆":"白狼王自爆";
  if(e.type==="votes" && data?.runoff)return "重投揭晓";
  if(e.type==="exile" && data?.foolReveal)return "白痴翻牌";
  return labels[e.type] ?? "对局事件";
}
export function reviewScene(e: TheatreEvent): ReviewChapter["scene"] {
  if (e.type==="dawn") return "day";
  if (e.stage==="night") return "night";
  if (e.stage==="tie" || ["voting","votes","sealedVote","exile","tie","lastWords"].includes(e.type)) return "dusk";
  return "day";
}
function chapterOf(e: TheatreEvent): {key:string; label:string; scene:ReviewChapter["scene"]} {
  if(e.stage==="finished")return {key:"finished",label:"终局",scene:"dusk"};
  if(e.stage==="ready" || e.round===0)return {key:"ready",label:"开场",scene:"day"};
  // Dawn belongs to the following daylight chapter, even when recorded at the
  // end of the night frame. Tie/runoff remain inside that day's chronology.
  const night=e.stage==="night"&&e.type!=="dawn";
  return {key:e.round+":"+(night?"night":"day"),label:"第 "+e.round+(night?" 夜":" 天"),scene:night?"night":"day"};
}
export function reviewActorLabel(v:Pick<View,"players">, id?:string) {
  const p=v.players.find(p=>p.id===id);
  return p ? String(p.seat).padStart(2,"0")+" "+p.name : undefined;
}

/** The final god frame is the only input. Auxiliary model records that
 * immediately precede an action by the same player are grouped with it,
 * not treated as anonymous thoughts or as an artificial second action. */
export function buildReviewTimeline(v: Pick<View,"stage"|"events"|"players"|"privateState"|"assessments">): ReviewChapter[] {
  if(v.stage!=="finished" || !v.privateState)return [];
  const lines = new Map((v.privateState.monologues??[]).map(m=>[m.eventId,m]));
  const judgments = new Map((v.assessments??[]).map(a=>[a.eventId,a]));
  const chapters:ReviewChapter[]=[];
  let pending:TheatreEvent[]=[];
  function append(e:TheatreEvent, attached:TheatreEvent[]=[]){
    const group=chapterOf(e);
    let chapter=chapters.at(-1);
    if(!chapter || chapter.key!==group.key){
      // A malformed/older record can revisit a phase. Keep chronological
      // groups distinct rather than rearranging its recorded order.
      const key=chapters.some(c=>c.key===group.key)?group.key+":"+e.id:group.key;
      chapter={...group,key,nodes:[]};
      chapters.push(chapter);
    }
    const line=lines.get(e.id);
    const monologue=line && line.playerId===e.playerId && line.round===e.round && line.stage===e.stage ? line : undefined;
    const strategy=attached.find(x=>x.type==="strategy");
    const judgmentEvent=(e.type==="assessment"?e:attached.find(x=>x.type==="assessment"));
    const judgment=judgmentEvent&&judgments.get(judgmentEvent.id);
    const assessment=judgment && judgment.playerId===e.playerId && judgment.round===e.round && judgment.stage===e.stage ? judgment : undefined;
    const data=e.data as {exiled?:string; declined?:boolean; votes?:Record<string,string|null>}|undefined;
    const focusId=e.playerId ?? (e.type==="exile"?data?.exiled:undefined);
    const key=keyActions.has(e.type) || e.type==="sheriff" && /当选警长|没有警长/.test(e.text) || e.type==="wolfBomb"&&!data?.declined&&e.audience==="public"
      || ["speech","lastWords"].includes(e.type) && !!(assessment || monologue);
    chapter.nodes.push({event:e,label:labelOf(e),key,focusId,monologue,strategy,assessment,groupKey:chapter.key});
  }
  for(const e of v.events){
    if(supporting.has(e.type)){
      if(pending.some(p=>!sameAction(p,e)||p.type===e.type)){pending.forEach(p=>append(p));pending=[];}
      pending.push(e);
    }else{
      const linked=pending.length>0&&pending.every(p=>sameAction(p,e));
      if(!linked)pending.forEach(p=>append(p));
      append(e,linked?pending:[]);
      pending=[];
    }
  }
  pending.forEach(p=>append(p));
  return chapters;
}
export function filteredReviewChapters(chapters:ReviewChapter[],filter:ReviewFilter){
  return chapters.map(c=>({...c,nodes:c.nodes.filter(n=>filter==="all"||n.key)})).filter(c=>c.nodes.length);
}
export function initialReviewNode(chapters:ReviewChapter[]) {
  const nodes=chapters.flatMap(c=>c.nodes);
  return nodes.find(n=>n.event.type==="speech"&&!!n.monologue?.text) ??
    nodes.find(n=>n.event.type==="speech"&&n.key) ??
    nodes.find(n=>n.event.type==="votes") ?? nodes.find(n=>n.key) ?? nodes[0];
}

/** State frames are cumulative. Seek the earliest frame containing this exact
 * event id, never a timestamp estimate or a chapter approximation. Verify the
 * final candidate because an older archive may not contain an intermediate id. */
export async function locateReviewEvent(
  final:Pick<View,"id"|"frameCount"|"cursor"|"events"|"stage"|"privateState">,
  eventId:number, readFrame:(cursor:number)=>Promise<Pick<View,"id"|"cursor"|"events">>,
):Promise<number>{
  if(final.stage!=="finished"||!final.privateState||!final.events.some(e=>e.id===eventId)
    || !Number.isInteger(final.frameCount)||final.frameCount<1||final.cursor!==final.frameCount-1)
    throw new Error("当前存档没有这个事件");
  let low=0,high=final.cursor;
  const cache=new Map<number,Pick<View,"id"|"cursor"|"events">>([[high,final]]);
  async function read(cursor:number){
    const frame=cache.get(cursor)??await readFrame(cursor);
    if(frame.id!==final.id||frame.cursor!==cursor)throw new Error("回放存档已变化，请重新打开复盘");
    cache.set(cursor,frame);
    return frame;
  }
  while(low<high){
    const mid=Math.floor((low+high)/2),frame=await read(mid);
    if((frame.events.at(-1)?.id??-1)>=eventId) high=mid; else low=mid+1;
  }
  if(!(await read(low)).events.some(e=>e.id===eventId))throw new Error("该事件没有可定位的存档帧");
  return low;
}
