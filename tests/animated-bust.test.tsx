import {test} from "node:test";
import assert from "node:assert/strict";
import {renderToStaticMarkup} from "react-dom/server";
import {Game,view} from "../server/engine";
import {portraits} from "../shared/portraits";
import {expressionAt,expressions,lipAt,publicAffect} from "../client/src/performance";
import {SpeechCaption} from "../client/src/SpeechCaption";
import {layouts} from "../client/src/face-layout";

test("八种反应随分句和情绪变化，弱情绪回归常态",()=>{
  assert.deepEqual(["你好","谢谢","可疑","够了","好紧张","怎么可能！","果然","可惜"].map(text=>expressionAt(text)),expressions);
  const emotion={mood:"警觉" as const,intensity:50};
  assert.equal(expressionAt("真没想到！",emotion),"惊讶");
  assert.equal(expressionAt("真没想到！再听听",emotion),"怀疑");
  assert.equal(expressionAt("再听听",{...emotion,intensity:10}),"常态");
  assert.equal(lipAt("好啊"),"wide");
  assert.equal(lipAt("我"),"round");
  for(const c of "，！。…？") assert.equal(lipAt(c),"rest");
});

test("普通观战的表情仅采纳公开刺激，保留性格差异",()=>{
  const g=new Game();
  g.s.round=1;
  const p={id:"p1",style:"直率"};
  const votes={votes:{p3:"p1"}};
  g.add("votes","隐藏",["p2"],undefined,votes);
  assert.equal(publicAffect(view(g.s,true),p).mood,"平静");
  g.add("votes","公开","public",undefined,votes);
  assert.equal(publicAffect(view(g.s),p).mood,"恼火");
  assert.equal(publicAffect(view(g.s),{...p,style:"耐心"}).mood,"委屈");
});

test("12 人立绘各自定位，简洁和关闭模式、上传图片不误用五官",()=>{
  const player=view(new Game().s).players[0];
  const render=(name:string,motion:"full"|"simple"|"off",portrait?:string)=>renderToStaticMarkup(
    <SpeechCaption player={{...player,name,portrait}} motion={motion} seats={[]} replay={false} index={0}
      speech={{live:true,previous:false,text:"我怀疑",kind:"speech"}} onSelect={()=>{}}/>);
  assert.equal(Object.keys(layouts).length,12);
  for (const [name,slug] of portraits) {
    const html=render(name,"full");
    assert.ok(html.includes(slug+"-idle-bust.webp"));
    assert.match(html,/data-look="怀疑"/);
    assert.match(html,/<canvas[^>]+data-mouth="0"/);
    assert.doesNotMatch(html,/cel-lid|cel-accent/);
    assert.match(render(name,"simple"),/data-motion="still"/);
    assert.doesNotMatch(render(name,"off"),/cel-bust/);
    assert.doesNotMatch(render(name,"full","a".repeat(64)),/cel-bust/);
  }
});

import {sampleLevel} from "../client/src/live-pcm";
import {reaction,speakingFrame} from "../client/src/face-sprites";
import {existsSync} from "node:fs";
test("口型随正在播放的 PCM 变化，缓冲间隙和停顿闭嘴",()=>{
  const pcm=new Float32Array(1920);
  pcm.fill(.15,960);
  for(const offset of [-1,0,.08]) assert.equal(speakingFrame("啊",sampleLevel(pcm,offset)),0);
  assert.equal(speakingFrame("啊",sampleLevel(pcm,.04)),3);
  assert.equal(speakingFrame("我",.06),4);
  assert.equal(speakingFrame("你",.06),5);
  assert.equal(speakingFrame("。"),0);
});
test("常驻人物的五官、表情与强反应图齐全",()=>{
  for(const slug of portraits.values()) for(const sheet of ["parts","expressions","effects"])
    assert.ok(existsSync("client/public/cast/faces/"+slug+"-"+sheet+".webp"));
  assert.deepEqual(reaction("怀疑",40),{sheet:"expressions",cols:4,index:3});
  assert.deepEqual(reaction("紧张",90),{sheet:"effects",cols:2,index:0});
});
