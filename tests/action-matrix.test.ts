import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { actionKinds, summarizeAdmission } from "../shared/action-admission";
import { actionCase, simulateProtocols } from "../scripts/action-cases";
import { offlineMatrix } from "../scripts/action-matrix";
import { actionStatuses, recordActionStatus, recordVoteStatus, verifyAction } from "../server/admission";
import { actionInstructions } from "../server/provider";
import { ModelCatalog } from "../server/catalog";

test("全行动矩阵包含正常、兼容及拒绝样本，不发网络请求", async t => {
  const network = t.mock.method(globalThis,"fetch",()=>{ throw Error("不允许联网"); });
  const results = await simulateProtocols();
  assert.equal(network.mock.callCount(),0);
  assert.equal(results.length,15);
  assert.deepEqual(results.map(r => r.kind),actionKinds);
  for (const r of results) {
    assert.ok(r.counts.strict && r.counts.compatible && r.counts.blocked);
    const instructions = actionInstructions(actionCase(r.kind).packet);
    assert.match(instructions,/必须填写 assessment/);
    assert.doesNotMatch(instructions,/宁可不写 assessment|可选字段 assessment/);
    assert.deepEqual(r.failures,[],r.kind);
  }
});

test("不同技能的合法字段互不混用，身份不符、死亡目标和技能耗尽均拒绝", async () => {
  const check = (kind:typeof actionKinds[number], changes:Record<string,unknown>, wrongRole=false) => {
    const {packet,valid} = actionCase(kind);
    if (wrongRole) packet.player.role="villager";
    return verifyAction(packet,Response.json({choices:[{
      finish_reason:"stop",message:{content:JSON.stringify({...valid,...changes})}
    }]}));
  };
  for (const kind of ["wolfDiscuss","wolfVote","inspect","potion","guard","hunterShoot","wolfBomb"] as const) {
    assert.equal((await check(kind,{},true)).reason,"wrong-role");
  }
  for (const kind of ["wolfVote","inspect","guard","hunterShoot","wolfBomb","vote","badgeHandover"] as const)
    assert.equal((await check(kind,{targetId:"p12"})).status,"blocked");
  for (const kind of actionKinds) {
    const changes = kind === "sheriffDirection" ? {agree:false} : {direction:"right"};
    assert.equal((await check(kind,changes)).reason,"extra-fields");
    assert.equal((await check(kind,{assessment:{suspects:[],trusted:[],intent:""}})).status,"blocked");
    assert.equal((await check(kind,{monologue:"超".repeat(49)})).status,"blocked");
  }
});

test("单项隔离不被投票覆盖，模型池保留手动开关，只有覆盖全部行动才汇总为通过", t => {
  const dir = mkdtempSync(join(tmpdir(),"actions-gate-"));
  const before = {...process.env};
  t.after(()=>{process.env=before;rmSync(dir,{recursive:true,force:true});});
  const base="https://example.invalid/v1";
  Object.assign(process.env,{MODEL_BASE_URL:base,MODEL_API_KEY:"offline",MODEL_PROVIDER:"siliconflow"});
  const key = [dir,base,"zai-org/GLM-4.5-Air"] as const;
  const catalog=new ModelCatalog(dir);
  const current=()=>catalog.info().connections.find(c=>c.agent.id==="glm")!;
  recordActionStatus(...key,"potion","blocked","fixture");
  recordVoteStatus(...key,"strict","fixture");
  assert.equal(current().enabled,false);
  assert.equal(current().admission,"strict");
  assert.deepEqual(current().actionAdmissions,{vote:"strict",potion:"blocked"});
  assert.throws(()=>catalog.toggle("glm",true),/女巫用药/);
  assert.equal(catalog.active().some(a=>a.id==="glm"),false);
  recordActionStatus(...key,"potion","compatible","fixture");
  assert.equal(current().enabled,true);
  assert.equal(summarizeAdmission(current().actionAdmissions).status,undefined);
  catalog.toggle("glm",false);
  for (const kind of actionKinds) recordActionStatus(...key,kind,"strict","fixture");
  const matrix = actionStatuses(...key);
  assert.equal(summarizeAdmission(matrix).status,"strict");
  assert.equal(summarizeAdmission({...matrix,guard:"compatible"}).status,"compatible");
  assert.equal(summarizeAdmission({...matrix,vote:"blocked"}).status,"blocked");
  assert.equal(current().enabled,false);
  assert.deepEqual(actionStatuses(dir,base+"-alt",key[2]),{});
  assert.deepEqual(actionStatuses(dir,base,"other"),{});
});

test("只读矩阵按末帧去重，原始响应与历史对象分别统计，不回显私有文本", async t => {
  const dir=mkdtempSync(join(tmpdir(),"offline-actions-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const network=t.mock.method(globalThis,"fetch",()=>{throw Error("不允许联网");});
  const {packet,valid}=actionCase("guard");
  const model="test-only";
  packet.player.modelId=model;
  const response={...valid,strategySummary:"不可回显的私有内容"};
  const audit={packet,modelId:model,kind:"guard",playerId:packet.player.id,response};
  const state={mode:"model",id:"game-1",audits:[audit]};
  const frames=[state,{...state,audits:[audit,{...audit,response:undefined}]}];
  const folder=join(dir,"p01-six-sample");
  mkdirSync(folder);
  for (const i of [1,2]) writeFileSync(join(folder,"game-"+i+".json"),JSON.stringify({frames}));
  const probe=join(dir,".action-probes","guard");
  mkdirSync(probe,{recursive:true});
  const save = (file:string,value:unknown)=>writeFileSync(join(probe,file),JSON.stringify(value));
  save("request.json",{model,messages:[{}, {content:JSON.stringify(packet)}]});
  save("http.json",{status:200,type:"application/json"});
  const raw={choices:[{finish_reason:"stop",message:{content:JSON.stringify(response)+"\n不可回显的私有内容"}}]};
  save("response.raw",raw);
  save("complete.json",true);
  const report=await offlineMatrix(dir);
  assert.equal(report.sources.duplicates,1);
  assert.equal(report.total.guard.accepted,1);
  assert.equal(report.total.guard.valid,1);
  assert.equal(report.total.guard.unaccepted,1);
  assert.deepEqual(report.models[model].guard.raw,{strict:0,compatible:1,blocked:0});
  assert.doesNotMatch(JSON.stringify(report),/不可回显|strategySummary|playerId/);
  assert.equal(readFileSync(join(probe,"response.raw"),"utf8"),JSON.stringify(raw));
  assert.deepEqual(actionStatuses(dir,"https://example.invalid",model),{});
  save("complete.json",false);
  const incomplete=await offlineMatrix(dir);
  assert.equal(incomplete.sources.incompleteCaptures,1);
  assert.equal(incomplete.rawResults.length,0);
  assert.equal(network.mock.callCount(),0);
});
