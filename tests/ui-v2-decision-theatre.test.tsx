import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view } from "../server/engine";
import { stageScenes } from "../shared/stage-scenes";
import type { View } from "../client/src/view-types";
import { BallotResults, BallotVerdictStage, ballotById, ballotOutcome, ballotRows, currentPublicBallot, decisionDefaultTab, decisionPhase, ExileStage, FinaleStage, finaleDetails, IdentityReveal } from "../client/src/ui-v2/DecisionTheatre";
import { StageShow } from "../client/src/StageShow";
import { Director } from "../client/src/Director";
import { seatMentions } from "../client/src/Avatar";

const noop=()=>{};
function fixture(size:6|9|12=12, board:"standard"|"wolfKing"="standard") {
  const game=new Game("demo",undefined,undefined,size,board);
  game.s.stage="day";
  game.s.round=2;
  const v={...view(game.s,true),events:[],taskKind:null,running:false,inFlight:false,pending:false,error:null,cursor:1,frameCount:2,liveId:game.s.id} as View;
  return {v,game,ids:v.players.map(p=>p.id)};
}
function event(id:number,type:string,data?:unknown,more:Partial<View["events"][number]>={}):View["events"][number] {
  return {id,type,round:2,stage:"day",audience:"public",text:type,data,...more};
}
test("vote and finale extend V2 independently, preserving legacy and immersive routes",()=>{
  assert.equal(decisionPhase(true,"day","dusk",false),"vote");
  assert.equal(decisionPhase(true,"tie","dusk",false),"vote");
  assert.equal(decisionPhase(true,"finished","day",false),"finale");
  for (const phase of ["day","night"] as const) assert.equal(decisionPhase(true,phase,phase,false),null);
  assert.equal(decisionPhase(false,"finished","day",false),null);
  assert.equal(decisionPhase(true,"day","dusk",true),null);
  assert.equal(decisionDefaultTab("vote",false),"votes");
  assert.equal(decisionDefaultTab("vote",true),"speech");
  assert.equal(decisionDefaultTab("finale",false),"identity");
});
test("only published votes enter the panel; a new ballot or night clears the previous ballot",()=>{
  const {v,ids:[a,b]}=fixture();
  const published=event(3,"votes",{votes:{[a]:b},tally:{[b]:1}});
  const hidden=event(2,"sealedVote",{targetId:b},{audience:"private",playerId:a});
  v.events=[event(1,"voting"),hidden];
  assert.equal(currentPublicBallot(v),undefined);
  assert.doesNotMatch(renderToStaticMarkup(<BallotResults players={v.players} collecting/>),new RegExp(v.players[1].name));
  v.events.push(published);
  assert.equal(currentPublicBallot(v)?.event.id,3);
  assert.equal(currentPublicBallot({...v,taskKind:"vote"}),undefined);
  assert.equal(currentPublicBallot({...v,taskKind:"sheriffVote"}),undefined);
  assert.equal(currentPublicBallot({...v,events:[...v.events,event(5,"voting")]}),undefined);
  assert.equal(currentPublicBallot({...v,stage:"night"}),undefined);
  assert.equal(currentPublicBallot({...v,round:3}),undefined);
});
test("historical badge weight never moves with the present sheriff; totals and abstentions use authoritative data",()=>{
  const {v,ids:[a,b,c,d]}=fixture();
  v.sheriff=d;
  v.events=[event(1,"sheriffDirection",{}, {playerId:a}),event(2,"votes",{votes:{[a]:b,[b]:null,[c]:b,[d]:c},tally:{[b]:2.5,[c]:1},runoff:true}),event(3,"exile",{exiled:b}),event(4,"badge",{from:a,to:d})];
  const ballot=ballotById(v,2)!;
  assert.equal(ballot.sheriff,a);
  assert.deepEqual(ballotRows(ballot,1).ranked.map(r=>[r.target,r.score,r.weighted]),[[b,1.5,a]]);
  const rows=ballotRows(ballot);
  assert.equal(rows.total,3.5);
  assert.equal(rows.abstain.score,1);
  assert.equal(rows.ranked[0].score,2.5);
  assert.equal(rows.ranked[1].score,1);
  assert.equal(rows.ranked[1].weighted,undefined);
  const html=renderToStaticMarkup(<BallotResults ballot={ballot} players={v.players}/>);
  assert.match(html,/第二轮投票/);
  assert.match(html,/×1.5/);
  assert.match(html,/2.5/);
  assert.match(html,/身份暂不公开/);
  assert.match(html,/弃票/);
});
test("partial reveal hides the final candidate, verdict and unopened vote counts",()=>{
  const {v,ids:[a,b,c,d]}=fixture();
  v.events=[event(1,"votes",{votes:{[a]:b,[b]:c,[d]:c},tally:{[b]:1,[c]:2}}),event(2,"exile",{exiled:c})];
  const ballot=ballotById(v,1)!;
  const html=renderToStaticMarkup(<BallotResults ballot={ballot} revealed={1} players={v.players}/>);
  assert.match(html,/剩余 2 张/);
  assert.doesNotMatch(html,new RegExp(v.players[2].name+"|本轮放逐结果|被放逐"));
  const scenes=stageScenes(v.events,12);
  const modern=renderToStaticMarkup(<StageShow show={{game:v.id,scenes,index:0,cursor:1,replay:true}} v={v} god={false} simple={false} rate={1} next={noop} done={noop} modern/>);
  assert.match(modern,/moon-decision-show/);
  assert.match(modern,/逐票揭晓/);
  assert.doesNotMatch(modern,/本轮放逐结果|身份揭晓|被放逐|moon-exile-stage/);
  const legacy=renderToStaticMarkup(<StageShow show={{game:v.id,scenes,index:0,cursor:1,replay:true}} v={v} god={false} simple={false} rate={1} next={noop} done={noop}/>);
  assert.doesNotMatch(legacy,/moon-decision-show/);
});
test("tie, repeated tie, all-abstention and fool reveal do not infer a departure from the leading row",()=>{
  const {v,ids:[a,b]}=fixture();
  const votes=event(1,"votes",{votes:{[a]:b,[b]:a},tally:{[a]:1,[b]:1}});
  for(const [outcome,kind] of [[event(2,"tie"),"tie"],[event(2,"exile",{exiled:null}),"none"],[event(2,"exile",{exiled:b,foolReveal:true}),"fool"]] as const){
    v.events=[votes,outcome];
    const ballot=ballotById(v,1)!;
    assert.equal(ballotOutcome(ballot)?.kind,kind);
    const html=renderToStaticMarkup(<ExileStage ballot={ballot} players={v.players}/>);
    if(kind==="fool") {assert.match(html,/免于放逐/);assert.doesNotMatch(html,/身份暂不公开|被放逐/);}
    else assert.equal(html,"");
  }
  v.events=[event(3,"votes",{votes:{[a]:null,[b]:null},tally:{}}),event(4,"exile",{exiled:null})];
  const all=ballotRows(ballotById(v,3)!);
  assert.equal(all.total,0); assert.equal(all.abstain.score,2); assert.equal(all.ranked.length,0);
});
test("the completed tie ceremony presents every equal leader and not the last voter's pair",()=>{
  const {v,ids:[a,b,c,d,e,f,g]}=fixture();
  const votes={ [a]:b,[b]:c,[c]:d,[d]:b,[e]:c,[f]:d,[g]:a };
  v.events=[event(1,"votes",{votes,tally:{[b]:2,[c]:2,[d]:2,[a]:1}}),event(2,"tie",undefined,{text:"最高票平票，进入补充发言。"})];
  let ballot=ballotById(v,1)!;
  const render=(n:number)=>renderToStaticMarkup(<BallotVerdictStage ballot={ballot} players={v.players} revealed={n}/>);
  assert.equal(render(6),"");
  const html=render(7);
  assert.match(html,/最高票平票/);
  assert.equal(html.match(/class="moon-tie-candidate"/g)?.length,3);
  for(const p of v.players.slice(1,4))assert.ok(html.includes(p.name));
  assert.ok(!html.includes(v.players[0].name));
  assert.doesNotMatch(html,/被放逐|moon-exile-player/);
  assert.equal(renderToStaticMarkup(<BallotResults ballot={ballot} players={v.players}/>).match(/data-tied="true"/g)?.length,3);
  assert.doesNotMatch(renderToStaticMarkup(<BallotResults ballot={ballot} players={v.players} revealed={6}/>),/data-tied="true"/);
  v.events=[event(3,"votes",{votes:{[a]:b,[b]:c,[c]:d},tally:{[b]:1,[c]:1,[d]:1},runoff:true}),event(4,"exile",{exiled:null},{text:"再次平票，本轮无人放逐。"})];
  ballot=ballotById(v,3)!;
  assert.match(render(3),/本轮无人放逐/);
  assert.equal(render(3).match(/class="moon-tie-candidate"/g)?.length,3);
  v.events=[event(5,"votes",{votes:{[a]:null,[b]:null},tally:{}}),event(6,"exile",{exiled:null})];
  ballot=ballotById(v,5)!;
  assert.match(render(2),/本轮无人放逐/);
  assert.doesNotMatch(render(2),/moon-tie-candidate/);
});
test("six/nine/twelve full identity grouping is only rendered at finish, including white wolf king and out status",()=>{
  for(const size of [6,9,12] as const){
    const {v,game}=fixture(size,size===12?"wolfKing":"standard");
    assert.equal(renderToStaticMarkup(<IdentityReveal v={v}/>),"");
    assert.equal(renderToStaticMarkup(<FinaleStage v={v}/>),"");
    game.s.players[0].alive=false;
    game.s.sheriff=game.s.players[1].id;
    game.finish("wolves");
    const final={...v,...view(game.s,false)};
    const html=renderToStaticMarkup(<IdentityReveal v={final} onSelect={noop}/>);
    assert.equal(html.match(/class="moon-identity-seat"/g)?.length,size);
    assert.match(html,/狼人阵营/);assert.match(html,/好人阵营 · 神职/);assert.match(html,/好人阵营 · 村民/);
    assert.match(html,/出局/);assert.match(html,/警长/);
    if(size===12)assert.match(html,/白狼王/);
    assert.equal(finaleDetails(final).members.length,size===6?2:size===9?3:4);
    const cast=renderToStaticMarkup(<FinaleStage v={final}/>);
    assert.match(cast,/狼人阵营胜利/);
    assert.equal(cast.includes("获胜且存活的成员"),finaleDetails(final).living.length>0);
  }
});
test("draw and aborted never declare a faction victory, and manually selectable table remains",()=>{
  const {v,game}=fixture(6);
  for(const result of ["draw","aborted"] as const){
    game.finish(result);
    const final={...v,...view(game.s,false)};
    const html=renderToStaticMarkup(<FinaleStage v={final}/>);
    assert.doesNotMatch(html,/阵营胜利|获胜且存活的成员/);
    assert.match(html,result==="draw"?/本局平局/:/对局中止/);
  }
  const props={v,seats:seatMentions(v.players),onMode:noop,onSelect:noop,art:true,turn:"test",motion:"off",playing:false,blocked:false,compact:true,autoContent:<span>终局演出</span>};
  assert.match(renderToStaticMarkup(<Director {...props} auto><span>全桌画面</span></Director>),/终局演出/);
  const manual=renderToStaticMarkup(<Director {...props} auto={false}><span>全桌画面</span></Director>);
  assert.match(manual,/全桌画面/);assert.doesNotMatch(manual,/终局演出/);
});
