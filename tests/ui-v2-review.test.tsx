import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view, type AssessmentSnapshot } from "../server/engine";
import type { View } from "../client/src/view-types";
import { buildReviewTimeline, filteredReviewChapters, initialReviewNode, locateReviewEvent, reviewScene } from "../client/src/ui-v2/review-timeline";
import { ReviewDetail, Timeline, ReviewWorkspace } from "../client/src/ui-v2/ReviewWorkspace";
import { buildPostgameAnalysis } from "../server/analysis";
import { PostgameAnalysisReport } from "../client/src/PostgameAnalysis";

const noop=()=>{};
const long="这是实际公开发言的长文本，用以确认复盘阅读区域不会截断。".repeat(65)+"正文尾部";
const secret="真实存档独白，不是策略摘要。";
function event(id:number,type:string,extra:Partial<View["events"][number]>={}):View["events"][number]{
  return {id,type,text:type,round:1,stage:"day",audience:"public",...extra};
}
function fixture(size:6|9|12=12){
  const g=new Game("demo",undefined,undefined,size);
  g.s.round=2;g.s.stage="day";g.finish("good");
  const v={...view(g.s,true),cursor:4,frameCount:5,running:false,pending:false,inFlight:false,error:null,liveId:g.s.id} as View;
  const [a,b]=v.players.map(p=>p.id);
  v.events=[
    event(0,"welcome",{round:0,stage:"ready"}),
    event(1,"night",{stage:"night"}),
    event(2,"strategy",{stage:"night",audience:"private",playerId:b,text:"夜间真实策略"}),
    event(3,"wolfDiscuss",{stage:"night",audience:"private",playerId:b,text:"私密夜话"}),
    event(4,"dawn",{stage:"night"}),
    event(5,"strategy",{playerId:a,audience:"private",text:"模型策略原文"}),
    event(6,"assessment",{playerId:a,audience:"private",text:"行动前判断"}),
    event(7,"speech",{playerId:a,text:long}),
    event(8,"speech",{playerId:b,text:"下一位公开发言"}),
    event(9,"votes",{data:{votes:{[a]:b},tally:{[b]:1}}}),
    event(10,"exile",{data:{exiled:b},text:"该席位被放逐"}),
    event(11,"night",{round:2,stage:"night"}),
    event(12,"result",{round:2,stage:"finished"}),
    event(13,"reveal",{round:2,stage:"finished"}),
  ];
  const snapshot:AssessmentSnapshot={eventId:6,round:1,stage:"day",playerId:a,kind:"speak",
    assessment:{suspects:[{playerId:b,reason:"发言存在矛盾"}],trusted:[],intent:"继续观察"}};
  v.assessments=[snapshot];
  v.privateState!.monologues=[
    {eventId:7,playerId:a,round:1,stage:"day",kind:"speak",text:secret},
    {eventId:8,playerId:a,round:1,stage:"day",kind:"speak",text:"错误角色的秘密不应关联"},
    {eventId:3,playerId:b,round:1,stage:"night",kind:"wolfDiscuss",text:"独立夜间独白"},
  ];
  return {v,g,a,b};
}
test("only an explicitly completed god frame can produce private review nodes",()=>{
  const {v}=fixture();
  assert.deepEqual(buildReviewTimeline({...v,stage:"day"}),[]);
  assert.deepEqual(buildReviewTimeline({...v,privateState:null}),[]);
  const html=renderToStaticMarkup(<ReviewWorkspace gameId={v.id} active={false} theme="day" art report={null} reportLoading={false} reportError="" onRetryReport={noop} onReturn={noop} onReplay={noop}/>);
  assert.doesNotMatch(html,/真实存档独白|私密夜话/);
});
test("chronological chapters attach only contiguous same-player decisions and exact monologues",()=>{
  const {v,b}=fixture();
  const chapters=buildReviewTimeline(v);
  assert.deepEqual(chapters.map(c=>c.label),["开场","第 1 夜","第 1 天","第 2 夜","终局"]);
  const nodes=chapters.flatMap(c=>c.nodes);
  assert.deepEqual(nodes.map(n=>n.event.id),[0,1,3,4,7,8,9,10,11,12,13]);
  const speech=nodes.find(n=>n.event.id===7)!;
  assert.equal(speech.strategy?.id,5);
  assert.equal(speech.assessment?.eventId,6);
  assert.equal(speech.monologue?.text,secret);
  assert.equal(nodes.find(n=>n.event.id===8)?.monologue,undefined);
  assert.equal(nodes.find(n=>n.event.id===8)?.strategy,undefined);
  assert.equal(nodes.find(n=>n.event.id===10)?.focusId,b);
  assert.equal(initialReviewNode(chapters)?.event.id,7);
  assert.equal(reviewScene(nodes.find(n=>n.event.id===4)!.event),"day");
  assert.equal(reviewScene(nodes.find(n=>n.event.id===9)!.event),"dusk");
});
test("filtered key nodes preserve chronological order and actual vote/exile decisions, not every speech",()=>{
  const {v}=fixture();
  const chapters=buildReviewTimeline(v);
  const key=filteredReviewChapters(chapters,"key").flatMap(c=>c.nodes);
  assert.deepEqual(key.map(n=>n.event.id),[3,7,9,10,12]);
  assert.ok(key.every(n=>n.key));
  assert.equal(filteredReviewChapters(chapters,"all").flatMap(c=>c.nodes).length,11);
  const ballot=key.find(n=>n.event.type==="votes")!;
  const html=renderToStaticMarkup(<ReviewDetail v={v} node={ballot} art/>);
  assert.match(html,/本次投票的真实票型/);assert.match(html,/1 票/);assert.match(html,/弃票/);
});
test("long speech and exact aside render together in all 6/9/12 seat sizes; no invented fallback",()=>{
  for(const size of [6,9,12] as const){
    const {v}=fixture(size),chapters=buildReviewTimeline(v);
    const node=initialReviewNode(chapters)!;
    const html=renderToStaticMarkup(<ReviewDetail v={v} node={node} art chapter={chapters.find(c=>c.key===node.groupKey)}/>);
    assert.match(html,/正文尾部/);
    assert.match(html,/真实存档独白，不是策略摘要/);
    assert.match(html,/仅上帝视角可见/);
    assert.match(html,/决策依据/);
    assert.doesNotMatch(html,/错误角色的秘密|下一位公开发言/);
    const missing=chapters.flatMap(c=>c.nodes).find(n=>n.event.id===8)!;
    const empty=renderToStaticMarkup(<ReviewDetail v={v} node={missing} art/>);
    assert.match(empty,/该事件未收录内心独白/);
    assert.doesNotMatch(empty,/真实存档独白|错误角色的秘密/);
    const timeline=renderToStaticMarkup(<Timeline v={v} chapters={chapters} filter="all" selected={node}
      expanded={node.groupKey} onFilter={noop} onExpand={noop} onSelect={noop} art allCount={11} keyCount={5}/>);
    assert.match(timeline,new RegExp(size+" 人局"));
    assert.match(timeline,/aria-current="true"/);
    assert.match(timeline,/关键决策/);
  }
});
test("private night actions are not labeled public; legacy archives do not substitute strategy for monologue",()=>{
  const {v}=fixture();
  v.privateState!.monologues=[];
  const node=buildReviewTimeline(v).flatMap(c=>c.nodes).find(n=>n.event.id===3)!;
  assert.equal(node.monologue,undefined);
  assert.equal(node.strategy?.text,"夜间真实策略");
  const html=renderToStaticMarkup(<ReviewDetail v={v} node={node} art/>);
  assert.match(html,/狼队私密发言/);
  assert.match(html,/私密夜话/);
  assert.match(html,/该事件未收录内心独白/);
  assert.doesNotMatch(html,/公开发言|真实存档独白/);
});
test("exact replay locates first containing frame, including multi-event commits; no guessed cursor",async()=>{
  const {v}=fixture();
  const ends=[0,3,7,10,13];
  let reads=0;
  const read=async(i:number)=>{reads++;return {id:v.id,cursor:i,events:v.events.filter(x=>x.id<=ends[i])};};
  assert.equal(await locateReviewEvent(v,0,read),0);
  assert.equal(await locateReviewEvent(v,3,read),1);
  assert.equal(await locateReviewEvent(v,6,read),2);
  assert.equal(await locateReviewEvent(v,7,read),2);
  assert.equal(await locateReviewEvent(v,13,read),4);
  assert.ok(reads<=15);
  await assert.rejects(locateReviewEvent(v,99,read),/没有这个事件/);
  await assert.rejects(locateReviewEvent({...v,privateState:null},7,read),/没有这个事件/);
  await assert.rejects(locateReviewEvent(v,7,async i=>({...await read(i),id:"different"})),/存档已变化/);
});
test("original full report keeps decision quality, daily schedule, player scores and remarks",()=>{
  const {g}=fixture(6);
  const html=renderToStaticMarkup(<PostgameAnalysisReport report={buildPostgameAnalysis(g.s)} voices={null}/>);
  for(const label of ["本局决策质量","逐日赛程","玩家评分簿","玩家有话说","查看判断与发言"])assert.match(html,new RegExp(label));
});
