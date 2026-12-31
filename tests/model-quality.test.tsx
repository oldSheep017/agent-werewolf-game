import React from "react";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { QualityBoard } from "../admin/ModelQuality";
import { createQualityReader } from "../server/model-quality";
import { actionKinds, type ActionKind } from "../shared/action-admission";
import { emptyCounts, qualityView, type QualitySnapshot } from "../shared/model-quality";
import { recordActionStatus } from "../server/admission";
import { startCapture, ActionStore, capturePolicy } from "../server/action-capture";
import { actionCase } from "../scripts/action-cases";
import { ballotFeedback } from "../server/ballot-repair";

function setup(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),"observatory-quality-"));
  const file=join(root,"a".repeat(36)+".json");
  const env={MODEL_BASE_URL:"https://local.invalid/v1",MODEL_ID:"local-test",MODEL_API_KEY:"offline-key"};
  const load=createQualityReader(root,()=>env);
  const network=t.mock.method(globalThis,"fetch",()=>{throw Error("no network");});
  t.after(()=>{rmSync(root,{recursive:true,force:true});assert.equal(network.mock.callCount(),0);});
  const write=(audits:unknown[],path=file,id="private-game",mode="model")=>{
    const last={id,mode,audits};
    writeFileSync(path,JSON.stringify({frames:[last,last]}));
  };
  return {root,load,env,write,file};
}
const base={modelId:"local-test",kind:"vote",playerId:"p1",atEvent:8,packet:{memory:["private-memory"]}};
const ok={response:{type:"vote",strategySummary:"private-summary"},error:"private-warning"};
const fail={error:"模型未返回完整 JSON private-failure"};

test("最后一帧去重，旧档按同一决定还原，自动重试和续跑不会扩大恢复分母",async t=>{
  const {root,load,write,file}=setup(t);
  const batch=join(root,"p0-stability-test");
  mkdirSync(batch);
  const actions=[
    {...base,...fail}, {...base,error:"目标非法：private-seat"}, {...base,...ok},
    {...base,playerId:"p2",...ok},
    {...base,atEvent:12,origin:"initial",transportFailure:"timeout"},
    {...base,atEvent:12,origin:"automatic",...fail},
    {...base,atEvent:12,origin:"resume",...fail},
    {...base,kind:"speak",...ok},
    {...base,context:{blocked:true},...fail},
    {...base,modelId:"other-model",origin:"resume",...ok},
  ];
  write(actions);
  write(actions,join(batch,"game-1.json"));
  write(actions,join(batch,"game-2.json"),"demo","demo");
  writeFileSync(join(batch,"game-3.json"),"{");
  const data=await load();
  assert.equal(data.sources.games,1);
  assert.equal(data.sources.duplicates,1);
  assert.equal(data.sources.unreadable,1);
  assert.equal(data.sources.skipped,1);
  const v=qualityView(data,"history","local-test","vote");
  const r=v.totals;
  assert.deepEqual([r.requests,r.first,r.firstPass,r.retried,r.recovered],[7,3,1,2,1]);
  assert.deepEqual([r.automatic,r.resume,r.inferred],[1,1,4]);
  assert.deepEqual([r.failures,r.format,r.rule,r.transport,r.other],[5,3,1,1,0]);
  assert.equal(qualityView(data,"history").totals.unmatched,1);
  assert.equal(qualityView(data,"history","other-model").totals.first,0);
  assert.deepEqual((await load()).history,data.history);
  const html=renderToStaticMarkup(<QualityBoard data={data}/>);
  assert.match(html,/首次成功率/);
  assert.match(html,/重试恢复率/);
  assert.match(html,/行动失败分布/);
  assert.match(html,/50.0%/);
  assert.doesNotMatch(JSON.stringify(data)+html,/private-|offline-key|local\.invalid|playerId|strategySummary|atEvent|memory|packet/);
  rmSync(join(batch,"game-1.json"));
  write([{...base,...ok}]);
  assert.equal(qualityView(await load(),"history").totals.requests,1);
  rmSync(file);
  assert.equal((await load()).history.length,0);
});

test("离线模拟全部 15 项，低样本不触发比例告警，等于 90% 或 80% 不告警",async t=>{
  const {write,load,env,root}=setup(t);
  const attempts=actionKinds.flatMap(kind=>Array.from({length:20},(_,atEvent)=>
    ({...base,kind,atEvent,...(atEvent<2 ? fail:ok)})));
  write(attempts);
  const data=await load();
  assert.equal(data.history.length,15);
  assert.equal(qualityView(data,"history").warnings.length,0);
  const row=data.history[0];
  Object.assign(row,{first:19,firstPass:2,retried:4,recovered:0});
  assert.equal(qualityView(data,"history").warnings.length,0);
  Object.assign(row,{first:20,firstPass:18,retried:5,recovered:4});
  assert.equal(qualityView(data,"history").warnings.length,0);
  Object.assign(row,{firstPass:17,recovered:3});
  assert.equal(qualityView(data,"history").warnings[0].reasons.length,2);
  recordActionStatus(root,env.MODEL_BASE_URL,env.MODEL_ID,row.kind,"blocked","private-evidence");
  const next=await load();
  const v=qualityView(next,"history");
  assert.equal(v.warnings.length,1);
  assert.equal(v.warnings[0].level,"blocked");
  assert.equal(qualityView(next,"history","local-test",actionKinds[1]).warnings.length,0);
  assert.match(renderToStaticMarkup(<QualityBoard data={next}/>),/正式准入已拒绝/);
  assert.doesNotMatch(JSON.stringify(next),/private-evidence|offline-key|\.invalid/);
  env.MODEL_BASE_URL="https://another.invalid/v1";
  assert.equal(qualityView(await load(),"history").warnings.length,0);
});

test("原始协议、独立探针及实际采纳独立统计，简票可恢复，断流不改变准入",async t=>{
  const {env,root,write,load}=setup(t);
  write([{...base,...ok}]);
  const {packet,valid}=actionCase("vote");
  const store=new ActionStore(root,capturePolicy({}));
  let request=0;
  const response=(content:string)=>JSON.stringify({choices:[{message:{content,reasoning_content:"private-thinking"},finish_reason:"stop"}]});
  function save(atEvent:number,content:string,origin:"initial"|"automatic"|"resume"="initial",feedback?:string,cut=false) {
    const c=startCapture({store,gameId:"private-game",round:1,atEvent,request:++request,prefetch:false,origin},
      packet,env.MODEL_ID,feedback,Date.now())!;
    c.chunk(Buffer.from(response(content)));
    c.finish(new Response(),cut?"interrupted":"complete");
  }
  save(1,JSON.stringify(valid));
  save(2,JSON.stringify(valid)+" private-tail");
  save(3,"bad private-vote");
  save(3,"bad","automatic",ballotFeedback(["目标非法"],undefined));
  save(3,packet.task.legalTargets[0],"resume",ballotFeedback(["目标非法","目标非法"],undefined));
  save(4,"private-cut","initial",undefined,true);
  save(5,"bad","resume");
  const probe=join(root,".vote-probes","legacy");
  mkdirSync(probe,{recursive:true});
  packet.player.modelId=env.MODEL_ID;
  writeFileSync(join(probe,"request.json"),JSON.stringify({model:env.MODEL_ID,messages:[{}, {content:JSON.stringify(packet)}]}));
  writeFileSync(join(probe,"complete.json"),"true");
  writeFileSync(join(probe,"http.json"),JSON.stringify({status:200,type:"application/json"}));
  const original=response(JSON.stringify(valid)+" private-probe");
  writeFileSync(join(probe,"response.raw"),original);
  const data=await load();
  const v=qualityView(data,"protocol");
  const r=v.totals;
  assert.deepEqual([r.requests,r.first,r.firstPass,r.retried,r.recovered,r.recoveredByRepair],[8,3,2,1,1,1]);
  assert.deepEqual([r.strict,r.compatible,r.blocked,r.repairs,r.unavailable,r.probes,r.unmatched],[1,2,2,2,1,1,1]);
  assert.equal(v.warnings[0].level,"review");
  assert.equal(qualityView(data,"history").totals.requests,1);
  assert.deepEqual(data.admissions[0].actions,{});
  assert.equal(readFileSync(join(probe,"response.raw"),"utf8"),original);
  assert.doesNotMatch(JSON.stringify(data),/private-|playerId|seat|reasoning_content|legalTargets/);
});

test("筛选时分子分母分别加总，未验证、没有样本、缺少唯一首次记录都不伪造成功率",async t=>{
  const {load,write}=setup(t);
  const data:QualitySnapshot=await load();
  const html=renderToStaticMarkup(<QualityBoard data={data}/>);
  assert.match(html,/暂无可判定样本/);
  assert.doesNotMatch(html,/NaN|Infinity|0\.0%/);
  const item=(kind:ActionKind,first:number,firstPass:number)=>({...emptyCounts(),model:"A",kind,first,firstPass,requests:first});
  data.history=[item("speak",9,9),item("guard",1,0)];
  assert.match(renderToStaticMarkup(<QualityBoard data={data}/>),/90.0%/);
  write([{...base,origin:"initial",...fail},{...base,origin:"initial",...ok}]);
  const r=qualityView(await load(),"history").totals;
  assert.equal(r.unmatched,1);
  assert.equal(r.first,0);
  assert.equal(r.retried,0);
});
