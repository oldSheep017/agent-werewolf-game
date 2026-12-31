import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cues, score, songUrl, sounds, type Song } from "../client/src/score";
import { stageScenes, suspenseMs } from "../shared/stage-scenes";
import { restoreDraft } from "../client/src/studio/timeline";

test("十个发布音频格式正确，制作室可以恢复新增配乐",()=>{
  const tracks:Song[]=["vote","good","wolves","review"];
  for(const music of tracks)assert.equal(restoreDraft([],JSON.stringify({music,title:"测试"})).music,music);
  for(const path of [...tracks.map(songUrl),...Object.values(sounds).map(file=>"/audio/"+file)]){
    const data=readFileSync("client/public"+path);
    assert.ok(data.length>8000,path);
    if(path.endsWith(".wav"))assert.equal(data.toString("ascii",8,12),"WAVE");
    else assert.ok(data.toString("ascii",0,3)==="ID3" || (data.readUInt16BE(0)&0xffe0)===0xffe0,path);
  }
});
const event={id:1,round:1,audience:"public"};
test("发牌与翻牌按实际席位数计时，普通观众不触发身份翻面",()=>{
  for(const count of [6,9,12]){
    const [deal,night]=stageScenes([{...event,type:"night"}],count);
    const audience=cues(deal,count,false,false,false);
    assert.equal(audience.length,count);
    assert.ok(audience.every((hit,i)=>hit.sound==="deal" && hit.at===90*i));
    assert.equal(cues(deal,count,true,false,false).at(-1)?.at,620+90*count);
    assert.equal(cues(night,count,true,false,false)[0].sound,"night");
    assert.equal(stageScenes([{...event,type:"wolfVote",audience:["wolf"]}],count).length,0);
  }
});
test("投票与关键票音效同拍，出局演出结束后才使用胜利配乐",()=>{
  const [ballot,departure]=stageScenes([
    {...event,type:"votes",data:{votes:{a:"b",b:"a",c:"b"}}},
    {...event,id:2,type:"exile",data:{exiled:"b"}},
  ],6);
  assert.deepEqual(cues(ballot,6,false,false,true).map(hit=>hit.at),[700,1330,1960+suspenseMs]);
  assert.deepEqual(cues(ballot,6,false,true,true).map(hit=>hit.at),[200,570,940]);
  assert.equal(score("day","sheriffVote",null),"vote");
  assert.equal(score("tie","vote",null),"vote");
  assert.equal(score("finished",null,"wolves",ballot),"vote");
  assert.equal(score("finished",null,"wolves",departure),"day");
  assert.equal(cues(departure,6,false,false,true)[0].sound,"departure");
  for(const result of ["good","wolves"])assert.equal(score("finished",null,result),result);
  for(const result of ["draw","aborted"])assert.equal(score("finished",null,result),"review");
});
test("天亮先播放过场，平安夜不触发离席音效",()=>{
  for(const dead of [[],["a","b"]]){
    const list=stageScenes([{...event,type:"dawn",data:{dead}}],6);
    assert.deepEqual(list.flatMap(s=>cues(s,6,false,false,true).map(hit=>hit.sound)),
      dead.length?["dawn","departure"]:["dawn"]);
  }
});

test("胜利镜头切入对应曲目，常规音效不会叠播胜利曲",()=>{
  for(const winner of ["good","wolves"] as const){
    const [scene]=stageScenes([{...event,type:"result"}],6,winner);
    assert.equal(score("finished",null,winner,scene),winner);
    assert.deepEqual(cues(scene,6,false,false,true),[]);
  }
});
