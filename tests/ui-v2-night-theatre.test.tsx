import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view } from "../server/engine";
import { originalCast } from "../server/characters";
import { DayCastRail } from "../client/src/ui-v2/DayTheatre";
import { DaySpeechReader } from "../client/src/SpeechCaption";
import { Director } from "../client/src/Director";
import { NightActionPanel, nightTheatreEnabled, nightCamera, nightRoundRecords, latestNightAction, publicNightView, replaySpeechAllowed, draftSpeechAllowed } from "../client/src/ui-v2/NightTheatre";
import { moonNightThemeStyle, moonThemeStyle } from "../client/src/ui-v2/tokens";
import { seatMentions } from "../client/src/Avatar";
import type { View } from "../client/src/view-types";

const noop=()=>{};
function theatre(size:6|9|12=12, board:"standard"|"wolfKing"="standard") {
  const game=new Game("demo",undefined,undefined,size,board,originalCast);
  game.s.stage="night"; game.s.round=2;
  const players=game.s.players;
  const wolf=players.find(p=>p.role==="wolf")!;
  const out=players.find(p=>p.role==="villager")!;
  out.alive=false;
  game.s.sheriff=players.find(p=>p.alive && p.role!=="wolf")!.id;
  game.s.tasks=[{kind:"wolfDiscuss",playerId:wolf.id}];
  const current=view(game.s,true);
  return {...current,running:true,inFlight:false,pending:false,error:null,cursor:0,frameCount:1,liveId:current.id} as View;
}

const events=(v:View):View["events"]=>[
  {id:1,round:1,stage:"night",type:"wolfDiscuss",audience:"private",playerId:v.activeId!,text:"上一夜的私密信息"},
  {id:2,round:2,stage:"night",type:"notice",audience:"public",text:"天黑请闭眼"},
  {id:3,round:2,stage:"night",type:"wolfDiscuss",audience:"private",playerId:v.activeId!,text:"狼队密谈秘密"},
  {id:4,round:2,stage:"night",type:"strategy",audience:"private",playerId:v.activeId!,text:"不混入当前行动的策略"},
];

test("night migration scoped to V2 non-immersive night and light override remains intact",()=>{
  assert.ok(nightTheatreEnabled(true,"night",false));
  assert.equal(nightTheatreEnabled(false,"night",false),false);
  assert.equal(nightTheatreEnabled(true,"night",true),false);
  assert.equal(nightTheatreEnabled(true,"day",false),false);
  assert.deepEqual(moonNightThemeStyle("day"),moonThemeStyle("day"));
  assert.notDeepEqual(moonNightThemeStyle("night"),moonThemeStyle("night"));
});

test("6/9/12 night registers use actual role cards, names, sheriff and out state; stale God data is hidden from audience",()=>{
  for(const size of [6,9,12] as const) {
    const v=theatre(size);
    const render=(god:boolean)=>renderToStaticMarkup(<DayCastRail v={v} god={god} night art showNames showViews speakerId={v.activeId!} namedIds={new Set([v.players[0].id])} onSelect={noop}/>);
    const html=render(true);
    assert.equal(html.match(/class="moon-cast-seat"/g)?.length,size);
    assert.equal(html.match(/class="moon-night-role-card"/g)?.length,size);
    assert.equal(html.match(/class="moon-night-badge"/g)?.length,1);
    assert.equal(html.match(/class="moon-cast-out"/g)?.length,1);
    assert.equal(html.match(/data-speaker="true"/g)?.length,1);
    assert.match(html,/data-role="wolf"/);
    for(const p of v.players) assert.ok(html.includes(p.name));
    const publicHtml=render(false);
    assert.doesNotMatch(publicHtml,/moon-night-role-card|data-active="true"|data-speaker="true"|data-named="true"|\/cards\//);
    assert.match(publicHtml,/警长/);
    assert.match(publicHtml,/出局/);
  }
});

test("night group camera shows only alive actual wolves including wolf king, and only one speaker",()=>{
  const v=theatre(12,"wolfKing");
  const wolves=v.players.filter(p=>p.alive && ["wolf","wolfKing"].includes(p.role??""));
  const focus=nightCamera(v,true);
  assert.deepEqual(focus?.ids,wolves.map(p=>p.id));
  assert.equal(focus?.actorId,v.activeId);
  const props={v,seats:seatMentions(v.players),speech:{playerId:v.activeId!,text:"我的建议先讨论再投票。",kind:"wolfDiscuss",live:true,previous:false},
    auto:true,onMode:noop,onSelect:noop,motion:"simple",art:true,blocked:false,playing:true,turn:"night",compact:true,nightMode:true};
  const html=renderToStaticMarkup(<Director {...props} nightFocus={focus}><span>全桌场景</span></Director>);
  assert.match(html,/shot-night-group/);
  assert.equal(html.match(/class="lens(?: is-talking)?"/g)?.length,wolves.length);
  assert.equal(html.match(/class="lens is-talking"/g)?.length,1);
  assert.equal(html.match(/<small>狼队同伴<\/small>/g)?.length,wolves.length-1);
  const waiting=renderToStaticMarkup(<Director {...props} speech={{...props.speech,kind:"thinking",live:false,text:""}} nightFocus={focus}><span>全桌场景</span></Director>);
  assert.doesNotMatch(waiting,/class="lens is-talking"/);
  assert.match(waiting,/思考中/);
  const audience=renderToStaticMarkup(<Director {...props} v={publicNightView(v)} speech={null} nightFocus={nightCamera(v,false)}><span>全桌场景</span></Director>);
  assert.match(audience,/全桌场景/);
  assert.doesNotMatch(audience,/shot-night-group|私密行动/);
  const manual=renderToStaticMarkup(<Director {...props} auto={false} nightFocus={focus}><span>全桌场景</span></Director>);
  assert.match(manual,/全桌场景/);
  const inactive=wolves.find(p=>p.id!==v.activeId)!;
  inactive.alive=false;
  assert.ok(!nightCamera(v,true)?.ids.includes(inactive.id));
});

test("actual witch, seer and guard focus never displays a group or another actor",()=>{
  const v=theatre(12,"wolfKing");
  for(const [role,kind] of [["witch","potion"],["seer","inspect"],["guard","guard"]] as const){
    const player=v.players.find(p=>p.role===role);
    assert.ok(player);
    const state={...v,taskKind:kind,activeId:player.id};
    const focus=nightCamera(state,true);
    assert.deepEqual(focus?.ids,[player.id]);
    assert.equal(focus?.actorId,player.id);
    assert.equal(focus?.group,false);
    assert.equal(nightCamera(state,false),undefined);
  }
});

test("night history, fallback, playback and stale-state redaction respect audience privacy and current round",()=>{
  const v=theatre(); v.events=events(v);
  assert.deepEqual(nightRoundRecords(v,true).map(e=>e.id),[2,3,4]);
  assert.deepEqual(nightRoundRecords(v,false).map(e=>e.id),[2]);
  assert.equal(latestNightAction(v,true)?.id,3);
  assert.equal(latestNightAction(v,false),undefined);
  assert.equal(replaySpeechAllowed(v.events[2],true,true),true);
  assert.equal(replaySpeechAllowed(v.events[2],false,true),false);
  assert.equal(replaySpeechAllowed(v.events[2],true,false),false);
  assert.equal(draftSpeechAllowed("wolfDiscuss",false),false);
  assert.equal(draftSpeechAllowed("speak",false),true);
  const pub=publicNightView(v);
  assert.ok(pub.players.every(p=>!p.role));
  assert.deepEqual(pub.events.map(e=>e.id),[2]);
  assert.equal(pub.activeId,null);
  assert.equal(pub.taskKind,null);
  assert.equal(pub.privateState,null);
  const html=(god:boolean,seeking=false)=>renderToStaticMarkup(<NightActionPanel v={v} god={god} seeking={seeking} replay={false} event={v.events[2]} seats={seatMentions(v.players)} onSelect={noop}/>);
  assert.match(html(true),/狼队密谈秘密/);
  assert.match(html(true),/私密 · 仅上帝可见/);
  assert.doesNotMatch(html(false),/狼队密谈秘密|私密 · 仅上帝可见|狼队密谈/);
  assert.doesNotMatch(html(true,true),/狼队密谈秘密/);
  v.events.push({id:5,round:2,stage:"night",type:"wolfVote",audience:"private",playerId:v.activeId!,text:"实际选票"});
  assert.equal(latestNightAction(v,true)?.type,"wolfVote");
});

test("long private speech remains complete and retains clickable mentions, private label and follow control",()=>{
  const v=theatre();
  const p=v.players.find(p=>p.id===v.activeId)!;
  const paragraph="我们先梳理昨晚到目前为止的局势，分别讨论可能的身份，再确定真实的投票目标。";
  const text=paragraph.repeat(33)+"\n"+v.players[0].name+"，结尾完整保留。";
  assert.ok(text.length>1200);
  const html=renderToStaticMarkup(<DaySpeechReader player={p} index={v.players.indexOf(p)} speech={{text,kind:"wolfDiscuss",live:true,previous:false}} privateNight replay={false}
    seats={seatMentions(v.players)} onSelect={noop} follow={true} onFollow={noop} turnKey="wolf"/>);
  assert.match(html,/夜间私密发言/);
  assert.match(html,/私密 · 仅上帝可见/);
  assert.equal(html.split(paragraph).length-1,33);
  assert.match(html,/结尾完整保留/);
  assert.match(html,/class="seat-mention"/);
  assert.match(html,/role="switch" aria-checked="true"/);
});
