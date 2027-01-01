import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view } from "../server/engine";
import { originalCast } from "../server/characters";
import { DayCastRail, dayTheatreEnabled, latestPublicSpeech, seatColumns, visibleDayTab } from "../client/src/ui-v2/DayTheatre";
import { DaySpeechReader } from "../client/src/SpeechCaption";
import { Director } from "../client/src/Director";
import { seatMentions } from "../client/src/Avatar";
import type { View } from "../client/src/view-types";

const noop=()=>{};
function theatre(size:6|9|12, god=false) {
  const game=new Game("demo",undefined,undefined,size,"standard",originalCast);
  game.s.stage="day"; game.s.round=2;
  game.s.sheriff=game.s.players[0].id;
  game.s.players[1].alive=false;
  const current=view(game.s,god);
  return {...current,running:true,inFlight:false,pending:false,error:null,cursor:0,frameCount:1,liveId:current.id} as View;
}

test("new scene is restricted to daytime/ready; voting, night, finish, immersive and legacy remain unchanged",()=>{
  assert.equal(dayTheatreEnabled(true,"day","day",false),true);
  assert.equal(dayTheatreEnabled(true,"ready","day",false),true);
  assert.equal(dayTheatreEnabled(false,"day","day",false),false);
  assert.equal(dayTheatreEnabled(true,"day","day",true),false);
  assert.equal(dayTheatreEnabled(true,"day","dusk",false),false);
  assert.equal(dayTheatreEnabled(true,"tie","dusk",false),false);
  assert.equal(dayTheatreEnabled(true,"night","night",false),false);
  assert.equal(dayTheatreEnabled(true,"finished","day",false),false);
  assert.equal(visibleDayTab("speech",false),"record");
  assert.equal(visibleDayTab("round",false),"record");
  assert.equal(visibleDayTab("speech",true),"speech");
  assert.equal(visibleDayTab("private",false),"private");
});

test("day cast rail renders exactly 6/9/12 genuine seats including sheriff, speaker, named listener and out status",()=>{
  for(const size of [6,9,12] as const){
    const v=theatre(size);
    const speaker=v.players[0].id;
    const html=renderToStaticMarkup(<DayCastRail v={v} god={false} art showNames showViews
      namedIds={new Set([v.players[2].id])} speakerId={speaker} speakerStatus="发言中" onSelect={noop}/>);
    assert.equal(html.match(/class="moon-cast-seat"/g)?.length,size);
    assert.match(html,new RegExp('data-count="'+size+'"'));
    assert.match(html,new RegExp('--rail-columns:'+seatColumns(size)));
    assert.match(html,/警长/);
    assert.match(html,/出局/);
    assert.match(html,/发言中/);
    assert.match(html,/被点名/);
    assert.equal(html.match(/data-speaker="true"/g)?.length,1);
    assert.equal(html.match(/data-alive="false"/g)?.length,1);
    assert.doesNotMatch(html,/moon-cast-role/);
    for (const player of v.players) assert.ok(html.includes(player.name));
  }
});

test("seat roles require actual God view, even if a stale view object has role data",()=>{
  const v=theatre(12,true);
  const render=(god:boolean)=>renderToStaticMarkup(<DayCastRail v={v} god={god} art showNames showViews namedIds={new Set()} onSelect={noop}/>);
  assert.equal(render(true).match(/class="moon-cast-role"/g)?.length,12);
  assert.doesNotMatch(render(false),/moon-cast-role|\/cards\//);
});

test("latest speech fallback uses only completed public lines from current round and frame",()=>{
  const v=theatre(6,true);
  const p=v.players[0].id;
  const event=(id:number,round:number,audience:string,type:string,text:string)=>({id,round,audience,type,text,stage:"day" as const,playerId:p});
  const events=[event(1,1,"public","speech","old round"),event(2,2,"public","speech","actual speech"),
    event(3,2,"private","speech","secret"),event(4,2,"public","votes","not speech")];
  assert.equal(latestPublicSpeech({...v,events})?.text,"actual speech");
  assert.equal(latestPublicSpeech({...v,events,stage:"night"}),undefined);
  assert.equal(latestPublicSpeech({...v,events:events.slice(0,1)}),undefined);
});

test("300+ Chinese character and 1200+ character speech remain full selectable reading text with clickable mentions",()=>{
  const v=theatre(12);
  const p=v.players[0];
  const paragraph="我先梳理一下目前的公开信息。我们应当根据发言以及投票结果判断，不应仅凭态度决定身份。";
  const text=paragraph.repeat(8)+"\n\n"+v.players[2].name+" **请解释今天的投票选择**。"+paragraph.repeat(24)+"\n结尾完整保留。";
  assert.ok(text.length>1200);
  const html=renderToStaticMarkup(<DaySpeechReader player={p} index={0} speech={{text,kind:"speak",live:true,previous:false}}
    replay={false} seats={seatMentions(v.players)} onSelect={noop} motion="off" follow={true} onFollow={noop} turnKey="test"/>);
  assert.match(html,/moon-reader-scroll/);
  assert.equal(html.split(paragraph).length-1,32);
  assert.match(html,/结尾完整保留/);
  assert.match(html,/role="switch" aria-checked="true"/);
  assert.match(html,/class="seat-mention"/);
  assert.match(html,/发言中/);
  assert.match(html,/请解释今天的投票选择/);
  const waiting=renderToStaticMarkup(<DaySpeechReader player={p} index={0} speech={{text:"",kind:"thinking",live:false,previous:false}}
    replay={false} seats={seatMentions(v.players)} onSelect={noop} follow={false} onFollow={noop} turnKey="wait"/>);
  assert.match(waiting,/思考中/);
  assert.match(waiting,/aria-checked="false"/);
});

test("compact auto director holds one speaker, keeps manual controls, and legacy begins at the full table",()=>{
  const v=theatre(12);
  const p=v.players[0];
  const props={v,seats:seatMentions(v.players),speech:{playerId:p.id,text:"我先说一下自己的判断。",kind:"speak",live:true,previous:false},
    auto:true,onMode:noop,onSelect:noop,motion:"simple",art:true,blocked:false,playing:true,turn:"turn"};
  const compact=renderToStaticMarkup(<Director {...props} compact><span>全桌场景</span></Director>);
  assert.match(compact,/shot-speaker/);
  assert.match(compact,/moon-camera-trigger/);
  const controlled=compact.match(/aria-controls="([^"]+)"/)?.[1];
  assert.ok(controlled,"compact trigger has an explicit controlled group");
  assert.ok(compact.includes('id="'+controlled+'"'));
  assert.match(compact,/hidden="" inert="" class="camera-choices moon-camera-choices"/);
  assert.equal(compact.match(/title="\d{2} · /g)?.length,12);

  assert.match(compact,/自动导演/);
  assert.match(compact,/全桌/);
  assert.equal(compact.match(/class="lens is-talking"/g)?.length,1);
  const legacy=renderToStaticMarkup(<Director {...props}><span>全桌场景</span></Director>);
  assert.match(legacy,/全桌场景/);
  assert.doesNotMatch(legacy,/moon-camera-trigger/);
  const blocked=renderToStaticMarkup(<Director {...props} compact blocked><span>全桌场景</span></Director>);
  assert.match(blocked,/全桌场景/);
});
