import test from "node:test";
import assert from "node:assert/strict";
import {PlaybackClock} from "../client/src/playback-clock";
import {trackCall,chooseShot, latestCall, listenerAffect, replayScript} from "../client/src/camera-cuts";
import {closeBallot, shotDuration, stageScenes, suspenseMs} from "../shared/stage-scenes";
import {parsePreferences} from "../client/src/preferences";

const seats=[{id:"p1",aliases:["1号","温蒂"]},{id:"p2",aliases:["2号","休伊"]},{id:"p12",aliases:["12号"]}];
const base={mood:"平静" as const,intensity:0};

test("点名匹配玩家名、座号、强调和 @，跳过自称",()=>{
  assert.equal(latestCall("我是1号温蒂",seats,"p1"),undefined);
  assert.equal(latestCall("**@2号休伊**，你怎么解释？",seats,"p1")?.target,"p2");
  assert.equal(latestCall("我想听休伊、12号",seats,"p1")?.target,"p12");
  assert.equal(latestCall("我信12号",seats,"p1")?.target,"p12");
});

test("开场全景、发言特写、点名反应及双人镜头按时返回，遗言独立",()=>{
  const call={target:"p2",phrase:"请继续",since:1200,style:"直率",base};
  assert.equal(chooseShot(0,false).kind,"table");
  assert.equal(chooseShot(800,false,call).kind,"speaker");
  assert.equal(chooseShot(2500,false,call).kind,"reaction");
  assert.equal(chooseShot(2500,false,{...call,phrase:"你凭什么说谎"}).kind,"duet");
  assert.equal(chooseShot(2500,true,call).kind,"farewell");
  assert.equal(chooseShot(9000,false,{...call,since:5000}).kind,"table");
  assert.equal(listenerAffect("你在撒谎","直率",base).mood,"恼火");
  assert.equal(listenerAffect("你在撒谎","耐心",base).mood,"紧张");
  assert.equal(listenerAffect("相信你","沉稳",base).mood,"释然");
});

test("回放依照阅读进度点名，不提前切向后文的玩家",()=>{
  const line=replayScript("先听，12号");
  assert.equal(latestCall(line(450).text,seats,"p1"),undefined);
  assert.equal(latestCall(line(1500).text,seats,"p1")?.target,"p12");
  assert.equal(line(1500).live,false);
  assert.equal(parsePreferences({director:false}).director,false);
});

test("关键票悬念只依据已开票与最后投票人的票权，兼容弃票、警长",()=>{
  const votes=["p2","p2","p1",null].map((target,i)=>({voter:"p"+(i+1),target}));
  assert.equal(closeBallot(votes),true);
  assert.equal(closeBallot(votes,"p1"),false);
  assert.equal(closeBallot(votes.slice(0,3),"p3"),false);
  assert.equal(closeBallot(votes.map(v=>({...v,target:null}))),false);
  const changed=[...votes.slice(0,3),{voter:"p4",target:"p2"}];
  assert.equal(closeBallot(changed),closeBallot(votes));
  const [scene,exit]=stageScenes([
    {id:3,round:1,type:"votes",audience:"public",data:{votes:Object.fromEntries(votes.map(v=>[v.voter,v.target]))}},
    {id:4,round:1,type:"exile",audience:"public",data:{exiled:"p2"}}
  ],6);
  assert.equal(shotDuration(scene,false,true),scene.ms+suspenseMs);
  assert.equal(shotDuration(scene,false,false),scene.ms);
  assert.equal(shotDuration(scene,true,true),shotDuration(scene,true,false));
  assert.ok(shotDuration(exit,false,true)>shotDuration(exit,false,false));
});

test("暂停、调整倍速、切换机位共享回放进度，标点停顿时不提前点名",()=>{
  let now=0;
  const clock=new PlaybackClock("先听，12号",()=>now);
  clock.setRate(1);
  now=450;
  clock.setRate(0);
  assert.equal(clock.snapshot(),450);
  const paused=clock.script(clock.snapshot());
  assert.equal(paused.text,"先听，");
  now+=30000;
  assert.equal(clock.time(),450);
  clock.setRate(2);
  now+=200;
  assert.equal(clock.time(),850);
  clock.setRate(.5);
  now+=500;
  clock.setRate(0);
  assert.equal(clock.snapshot(),1100);
  assert.deepEqual(clock.script(clock.snapshot()),{text:"先听，12号",live:false});
});

test("点名上下文只在入镜前补齐，连续点名限频，退场不闪回发言人",()=>{
  const first=trackCall(undefined,latestCall("2号",seats,"p1")!,100)!;
  const clear=trackCall(first,latestCall("2号，你凭什么",seats,"p1")!,1400)!;
  assert.match(clear.phrase,/凭什么/);
  assert.equal(trackCall(clear,{...clear,phrase:"谢谢"},3000),clear);
  const other=latestCall("我想听12号",seats,"p1")!;
  assert.equal(trackCall(clear,other,4500),clear);
  assert.equal(trackCall(clear,other,8500)?.target,"p12");
  const quiet={target:"p2",phrase:"先听",since:3400,style:"耐心",base};
  assert.equal(chooseShot(4900,false,quiet).kind,"table");
  assert.equal(listenerAffect("先听","耐心",base),base);
});

test("有声回放跟随音频位置，暂停和播完都停止口型",()=>{
  const clock=new PlaybackClock("一二三四");
  const sound={duration:4,currentTime:2,paused:false,ended:false};
  clock.followAudio(sound as HTMLAudioElement);
  assert.deepEqual(clock.script(3000),{text:"一二",live:true});
  sound.paused=true;
  assert.deepEqual(clock.script(3100),{text:"一二",live:false});
  sound.currentTime=4;
  sound.ended=true;
  assert.deepEqual(clock.script(4000),{text:"一二三四",live:false});
});
