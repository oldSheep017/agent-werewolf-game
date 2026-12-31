import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { stageScenes, duration } from "../shared/stage-scenes";
import { defaultPace, parsePace } from "../shared/pace";
import { Session } from "../server/session";
import { SceneContent, countVotes } from "../client/src/StageShow";
import { Game, view } from "../server/engine";

const event = (id:number,type:string,data?:unknown) => ({id,type,round:1,audience:"public",data});

test("按人数发放牌背，只有上帝视角使用身份牌面",()=>{
  for (const count of [6,9,12] as const) {
    const g=new Game("demo",undefined,undefined,count);
    g.begin();
    const scenes=stageScenes(g.s.events,count);
    assert.deepEqual(scenes.map(s=>s.kind),["deal","night"]);
    const v={...view(g.s,true),cursor:1,frameCount:2,running:true,inFlight:false,pending:false,error:null,liveId:g.s.id};
    const html=(god:boolean)=>renderToStaticMarkup(<SceneContent scene={scenes[0]} v={v} god={god} rate={1} simple={false}/>);
    assert.equal(html(false).match(/class="deal-back"/g)?.length,count);
    assert.doesNotMatch(html(false),/\/cards\/|狼人|村民|女巫|预言家/);
    assert.equal(html(true).match(/class="deal-face"/g)?.length,count);
  }
  assert.deepEqual(stageScenes([{...event(50,"night"),round:2}],12).map(s=>s.kind),["night"]);
});

test("只从公开放逐票依次揭晓，保留弃票、警长权重和平票结果",()=>{
  const secret = {...event(1,"sealedVote",{targetId:"p2"}),audience:["p1"]};
  assert.deepEqual(stageScenes([secret,{...secret,type:"sheriffVote"},{...secret,type:"wolfBomb"}],6),[]);
  const [scene]=stageScenes([event(2,"votes",{votes:{p1:"p2",p2:null,p3:"p2"},runoff:true}),
    event(3,"exile",{exiled:"p2"})],12);
  assert.ok(scene.kind==="ballot" && scene.runoff);
  assert.deepEqual(countVotes(scene,0,"p1"),[]);
  assert.deepEqual(countVotes(scene,1,"p1"),[["p2",1.5]]);
  assert.deepEqual(countVotes(scene,3,"p1"),[["p2",2.5],["",1]]);
  const votes=event(4,"votes",{votes:{p1:"p2",p2:"p1"}});
  for(const [result,pattern] of [[event(5,"tie"),/加赛/],[event(5,"exile",{exiled:null}),/无人/],
    [event(5,"exile",{exiled:"p2",foolReveal:true}),/免于放逐/]] as const){
    const list=stageScenes([votes,result],12);
    assert.equal(list.length,1);
    assert.ok(list[0].kind==="ballot" && pattern.test(list[0].result));
  }
});

test("顺序播放过场和出局，同夜多人离席不泄露身份及死因",()=>{
  const scenes=stageScenes([
    event(1,"dawn",{dead:["p2","p4"]}), event(2,"hunterShoot",{targetId:"p5"}),
    event(3,"votes",{votes:{p1:"p3"}}),event(4,"exile",{exiled:"p3"}),
    {...event(5,"wolfBomb",{targetId:"p6"}),playerId:"p1"}
  ],12);
  assert.deepEqual(scenes.map(s=>s.kind),["dawn","departure","departure","ballot","departure","burst","departure"]);
  assert.deepEqual(scenes.flatMap(s=>s.kind==="departure"?[s.ids]:[]),[["p2","p4"],["p5"],["p3"],["p1","p6"]]);
  assert.equal(stageScenes([event(1,"dawn",{dead:[]})],6).length,1);
  assert.ok(scenes.every(s=>duration(s,true)<duration(s,false)));
});
test("演出不写入存档，过期的跳过请求不能推进现场，暂停释放等待",async t=>{
  let calls=0;
  const s=new Session("demo",undefined,async ()=>{calls++;throw new Error("end");});
  t.after(()=>s.close());
  s.pace=parsePace({...defaultPace,actionMs:0,scenes:"full"});
  s.run();
  await new Promise(resolve=>setImmediate(resolve));
  const cue=s.inspect().stageCue;
  assert.equal(typeof cue,"number");
  assert.equal(s.inspect(true,0).stageCue,undefined);
  assert.ok(!JSON.stringify(s.frames).includes("stageCue"));
  s.finishShow(-1);
  assert.equal(s.inspect().stageCue,cue);
  assert.equal(calls,0);
  s.finishShow(cue);
  await new Promise(r=>setTimeout(r,20));
  assert.equal(calls,1);
  assert.equal(s.inspect().stageCue,undefined);
  for (const scenes of ["off","simple"] as const) {
    const step = new Session();
    step.pace=parsePace({...defaultPace,scenes});
    await step.step();
    assert.equal(step.inspect().stageCue!==undefined,scenes==="simple");
    step.pause();
    assert.equal(step.inspect().stageCue,undefined);
    step.close();
  }
  assert.throws(()=>parsePace({...defaultPace,scenes:"bogus"}));
});

test("终局在离席后揭晓，普通观众看到完整胜方，包括已离席成员",()=>{
  for (const count of [6,9,12] as const) for(const winner of ["good","wolves"] as const){
    const g=new Game("demo",undefined,undefined,count);
    g.begin();
    const before=g.s.events.length;
    g.finish(winner);
    const v={...view(g.s,false),cursor:1,frameCount:2,running:false,inFlight:false,pending:false,error:null,liveId:g.s.id};
    const list=stageScenes([event(0,"exile",{exiled:"p1"}),...g.s.events.slice(before)],count,v.result);
    assert.deepEqual(list.map(s=>s.kind),["departure","victory"]);
    const scene=list[1];
    assert.ok(scene.kind==="victory" && scene.winner===winner);
    assert.ok(duration(scene,true)>=4000 && duration(scene,false)>duration(scene,true));
    const wolves=(p:typeof v.players[number])=>p.role==="wolf" || p.role==="wolfKing";
    const members=v.players.filter(p=>wolves(p)===(winner==="wolves"));
    members[0].alive=false;
    const html=renderToStaticMarkup(<SceneContent scene={scene} v={v} god={false} rate={1} simple={false}/>);
    assert.ok(html.includes(winner==="good"?"好人阵营胜利":"狼人阵营胜利"));
    assert.equal(html.match(/class="victory-member"/g)?.length,members.length);
    for(const p of v.players)assert.equal(html.includes('>'+p.name+'<'),members.includes(p));
  }
  for(const result of ["draw","aborted",null])assert.deepEqual(stageScenes([event(1,"result")],6,result),[]);
  assert.deepEqual(stageScenes([{...event(1,"result"),audience:["p1"]}],6,"good"),[]);
});
