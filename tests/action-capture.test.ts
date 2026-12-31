import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { ActionStore, capturePolicy, startCapture, type CaptureAttempt } from "../server/action-capture";
import { modelProvider } from "../server/provider";
import { Session } from "../server/session";
import { actionKinds } from "../shared/action-admission";
import { actionCase } from "../scripts/action-cases";
import { actionQuality } from "../scripts/action-quality";
import { offlineMatrix } from "../scripts/action-matrix";
import { BatchTimeouts } from "../scripts/p01-timeouts";
import type { Packet } from "../server/engine";

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(),"action-traces-"));
  const before = {...process.env};
  Object.assign(process.env,{MODEL_PROVIDER:"generic",MODEL_API_KEY:"offline-key-only",
    MODEL_ID:"offline",MODEL_BASE_URL:"https://offline.invalid/v1"});
  t.after(()=>{process.env=before;rmSync(root,{recursive:true,force:true});});
  const store = new ActionStore(root,capturePolicy({}));
  const attempt: CaptureAttempt = {store,gameId:randomUUID(),atEvent:5,round:1,request:1,prefetch:false,origin:"initial"};
  return {store,root,attempt,dir:join(root,".action-traces")};
}
const json = (content:string, finish="stop") => JSON.stringify({
  choices:[{finish_reason:finish,message:{content,reasoning_content:"private-reasoning"}}],
  usage:{prompt_tokens:31,completion_tokens:11},
});
const headers = {"Content-Type":"text/event-stream; charset=utf-8"};
const sse = (content:string) => "data: "+JSON.stringify({choices:[{delta:{content,reasoning_content:"private-sse"},
  finish_reason:"stop"}]})+"\r\n\r\ndata: [DONE]\r\n\r\n";

test("15 种行动每次请求分别留存，原始字节可重放，完整协议三级结果与矩阵一致", async t=>{
  const {store,root,attempt,dir} = setup(t);
  let raw = "";
  const network = t.mock.method(globalThis,"fetch",async()=>new Response(raw,{headers:{"x-private":"secret-header"}}));
  const original: string[] = [];
  const provider = new BatchTimeouts().wrap(modelProvider);
  for (const kind of actionKinds) {
    const {packet,valid,invalid} = actionCase(kind);
    packet.player.name="private-name";
    packet.player.personality="private-prompt";
    for (const [i,content] of [JSON.stringify(invalid),JSON.stringify(valid)+" 额外说明",JSON.stringify(valid)].entries()) {
      raw = json(content);
      original.push(raw);
      await provider(packet,new AbortController().signal,undefined,undefined,undefined,undefined,1024,
        {...attempt,request:original.length,origin:i===0 ? "initial" : i===1 ? "automatic" : "resume"});
    }
  }
  assert.equal(store.inventory().length,45);
  for (const f of store.inventory()) {
    const {meta,body}=store.read(f.id);
    assert.equal(body.toString(),original[meta.request-1]);
    assert.doesNotMatch(JSON.stringify(meta),/private-|offline-key-only|\.invalid|secret-header|memory|messages/);
    const path = join(dir,f.id+".trace");
    assert.equal(statSync(path).mode & 0o777,0o600);
    assert.equal(readFileSync(path).includes("private-reasoning"),false);
  }
  assert.equal(statSync(dir).mode & 0o777,0o700);
  assert.equal(statSync(join(root,".action-traces.key")).mode & 0o777,0o600);
  const r = await actionQuality(store);
  assert.equal(r.total.strict,15);
  assert.equal(r.total.compatible,15);
  assert.equal(r.total.blocked,15);
  assert.equal(r.total.passRate,2/3);
  assert.equal(r.breakdown.length,45);
  assert.equal(r.retries.retried,15);
  assert.equal(r.retries.fullPass,15);
  assert.doesNotMatch(JSON.stringify(r),/private-|offline-key-only|\.invalid|secret-header|strategySummary|legalTargets/);
  const one = await actionQuality(store,{id:r.samples[0].id});
  assert.equal(one.samples.length,1);
  assert.equal(one.total.blocked,1);
  const matrix = await offlineMatrix(root);
  assert.equal(matrix.rawResults.length,45);
  for (const k of actionKinds) assert.deepEqual(matrix.total[k].raw,{strict:1,compatible:1,blocked:1});
  assert.equal(network.mock.callCount(),45);
  assert.ok(!existsSync(join(root,".admission")));
});

test("并发投票只为缺票席位保存自动重试与重启续跑，简票不影响完整协议通过率",async t=>{
  const {store}=setup(t);
  let failures=2;
  const fetch = t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    const packet:Packet=JSON.parse(JSON.parse(String(init.body)).messages[1].content);
    const special=packet.player.id==="p3";
    const targetId=packet.task.legalTargets[0];
    const content=special ? (failures-->0 ? "bad-private-vote" : targetId) :
      JSON.stringify({...actionCase("vote").valid,targetId});
    return new Response(json(content));
  });
  const s = new Session("model",{rounds:8,calls:7},undefined,undefined,undefined,6);
  s.captureStore=store;
  const state=s.game.s;
  state.stage="day"; state.round=1;
  state.tasks=state.players.map(p=>({kind:"vote",playerId:p.id}));
  s.commit();
  await s.step();
  assert.equal(state.usage.calls,7);
  assert.equal(state.audits.filter(a=>a.response).length,5);
  const restored=new Session("model",undefined,undefined,undefined,undefined,6,s.frames);
  restored.captureStore=store;
  restored.increaseBudget(8);
  await restored.step();
  assert.equal(restored.error,null);
  const report=await actionQuality(store,{kind:"vote"});
  const voter=report.samples.filter(r=>r.seat==="p3");
  assert.equal(new Set(voter.map(r=>r.game+"-"+r.atEvent)).size,1);
  assert.deepEqual(voter.map(r=>r.origin),["initial","automatic","resume"]);
  assert.deepEqual(voter.map(r=>r.format),["full","short","minimal"]);
  assert.deepEqual(voter.map(r=>r.reason),["invalid-json","repair-invalid","repair-valid"]);
  assert.equal(report.total.graded,6);
  assert.equal(report.retries.retried,1);
  assert.equal(report.retries.repairPass,1);
  assert.equal((await actionQuality(store,{id:voter[2].id})).retries.missingInitial,1);
  assert.equal(report.total.strict,5);
  assert.equal(report.total.repairValid,1);
  assert.equal(report.total.repairInvalid,1);
  assert.equal(report.samples.length,8);
  assert.equal(fetch.mock.callCount(),8);
  assert.doesNotMatch(JSON.stringify([report,restored.frames,restored.inspect(true)]),/bad-private-vote|private-reasoning|action-traces|offline-key-only/);
});

test("SSE 按收到的字节跨分片重放，遇到 DONE 即停止，断流、HTTP、超时和密钥回显不判为拒绝",async t=>{
  const {store,attempt}=setup(t);
  const {packet,valid}=actionCase("speak");
  const raw=Buffer.from(sse(JSON.stringify(valid)));
  let send:()=>Promise<Response>;
  t.mock.method(globalThis,"fetch",()=>send());
  const call=()=>modelProvider(packet,new AbortController().signal,undefined,undefined,undefined,undefined,1024,
    {...attempt,request:attempt.request++});
  send=async()=>new Response(new ReadableStream({start(c){
    for(let i=0;i<raw.length;i+=3)c.enqueue(raw.subarray(i,i+3));
  }}),{headers});
  await call();
  send=async()=>new Response(raw.subarray(0,raw.length-16),{headers});
  await assert.rejects(call());
  send=async()=>new Response("private-error",{status:503});
  await assert.rejects(call());
  send=async()=>{throw Error("private-network");};
  await assert.rejects(call());
  send=async()=>new Response("invalid-json-envelope");
  await assert.rejects(call());
  send=async()=>new Response(json("offline-key-only"));
  await call();
  send=async()=>new Response(json(JSON.stringify(valid),"length"));
  await call();
  send=async()=>new Response(new ReadableStream({start(c){c.enqueue(Buffer.from("data: "));}}),{headers});
  const timer=sleep(60);
  await assert.rejects(modelProvider(packet,new AbortController().signal,undefined,undefined,undefined,
    {timeoutMs:15,retries:0,speechLength:"natural",speechFocus:"persona"},1024,{...attempt,request:8}),/超时/);
  await timer;
  const report=await actionQuality(store);
  assert.deepEqual(report.samples.map(r=>r.outcome),["complete","interrupted","http","connection",
    "invalid-envelope","sensitive","complete","timeout"]);
  assert.equal(report.total.unavailable,6);
  assert.equal(report.total.strict,1);
  assert.equal(report.total.blocked,1);
  assert.equal(report.total.reasons.incomplete,1);
  const bodies=report.samples.map(r=>store.read(r.id).body);
  assert.deepEqual(bodies[0],raw);
  assert.deepEqual(bodies[1],raw.subarray(0,raw.length-16));
  assert.equal(bodies[2].length+bodies[3].length+bodies[5].length,0);
  assert.equal(bodies[7].toString(),"data: ");
  assert.doesNotMatch(JSON.stringify(report),/private-|offline-key-only|data: /);
});

test("预取复用不重复采集，预取时的事件位置与最终审计一致",async t=>{
  const {store}=setup(t);
  const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(json(JSON.stringify(actionCase("speak").valid))));
  const s=new Session("model");
  s.captureStore=store;
  t.after(()=>s.close());
  s.game.s.stage="day"; s.game.s.round=1;
  s.game.s.tasks=["p1","p2"].map(playerId=>({kind:"speak",playerId}));
  s.pace={pipeline:true,voice:true,holdMs:0,actionMs:0,fastNight:false,captionSpeed:3};
  s.narrate=async()=>({id:"a".repeat(64),seconds:4});
  s.commit();
  s.run();
  for (const seat of ["p1","p2"]) {
    for(let i=0;i<300 && !(s.speechDraft()?.playerId===seat && s.speechDraft()?.audio);i++) await sleep(5);
    assert.equal(s.speechDraft()?.playerId,seat);
    if(seat==="p1") s.finishVoice(s.speechDraft()?.audio?.cue);
  }
  const r=await actionQuality(store);
  assert.equal(fetch.mock.callCount(),2);
  assert.deepEqual(r.samples.map(x=>x.prefetch),[false,true]);
  assert.deepEqual(r.samples.map(x=>x.atEvent),s.game.s.audits.map(a=>a.atEvent));
});

test("容量、条数、过期与手动清理限于自有文件，损坏的密文不能参与评级",async t=>{
  const {store,root,dir,attempt}=setup(t);
  const {packet,valid}=actionCase("guard");
  const save=(body=Buffer.from(json(JSON.stringify(valid))))=>{
    const c=startCapture(attempt,packet,"test",undefined,Date.now());
    c?.chunk(body);
    c?.finish(new Response(),"complete");
  };
  store.policy.enabled=false;
  save();
  assert.ok(!existsSync(dir));
  store.policy.enabled=true;
  save();
  const first=store.inventory()[0];
  const path=join(dir,first.id+".trace");
  const keep=join(dir,"keep");
  writeFileSync(keep,"unchanged");
  symlinkSync(keep,join(dir,randomUUID()+".trace"));
  assert.throws(()=>store.read("../outside"));
  utimesSync(path,0,0);
  assert.equal(store.cleanup().removed,1);
  assert.ok(existsSync(path));
  save();
  assert.ok(!existsSync(path));
  store.policy.count=2;
  save();save();
  assert.equal(store.inventory().length,2);
  store.policy.bytes=5000;
  for (const f of store.inventory()) {
    const old = new Date(Date.now()-10000);
    utimesSync(join(dir,f.id+".trace"),old,old);
  }
  save(randomBytes(3800));
  save(randomBytes(3800));
  assert.ok(store.inventory().reduce((n,f)=>n+f.size,0)<=5000);
  const bad=join(dir,store.inventory()[0].id+".trace");
  const data=readFileSync(bad);
  data[20]^=1;
  writeFileSync(bad,data);
  const report=await actionQuality(store);
  assert.equal(report.unreadable,1);
  assert.equal(report.total.graded,0);
  store.cleanup(true,true);
  assert.equal(store.inventory().length,0);
  assert.equal(readFileSync(keep,"utf8"),"unchanged");
  assert.ok(existsSync(join(root,".action-traces.key")));
});

test("目录不可写或为符号链接时不影响行动，不重复请求，不泄漏路径",async t=>{
  const {store,dir,root,attempt}=setup(t);
  symlinkSync(root,dir);
  const warning=t.mock.method(console,"warn",()=>{});
  const {packet,valid}=actionCase("guard");
  const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(json(JSON.stringify(valid))));
  const reply=await modelProvider(packet,new AbortController().signal,undefined,undefined,undefined,undefined,1024,attempt);
  assert.deepEqual(reply.action,valid);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(warning.mock.callCount(),1);
  assert.ok(!JSON.stringify(warning.mock.calls[0].arguments).includes(root));
  assert.ok(!existsSync(join(root,".action-traces.key")));
});

test("CLI 可按编号离线复核，拒绝联网和含糊清理参数，清空必须显式确认",t=>{
  const {root,attempt}=setup(t);
  const store=new ActionStore(join(root,"data"),capturePolicy({}));
  const {packet,valid}=actionCase("potion");
  const trace=startCapture({...attempt,store},packet,"offline",undefined,Date.now())!;
  trace.chunk(Buffer.from(json(JSON.stringify(valid))));
  trace.finish(new Response(),"complete");
  const id=store.inventory()[0].id;
  const cli=fileURLToPath(new URL("../scripts/quality-actions.ts",import.meta.url));
  const run=(...args:string[])=>spawnSync(process.execPath,["--import",import.meta.resolve("tsx"),cli,"--json",...args],
    {cwd:root,encoding:"utf8"});
  const result=run("--model","offline","--kind","potion","--replay",id);
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).total.strict,1);
  assert.doesNotMatch(result.stdout,/private-reasoning|legalTargets|packet|strategySummary/);
  for (const args of [["--run"],["--replay","../untrusted"],["--apply"],["--purge","--model","offline","--apply"]])
    assert.equal(run(...args).status,2);
  assert.equal(JSON.parse(run("--purge").stdout).removed,1);
  assert.equal(store.inventory().length,1);
  assert.equal(run("--purge","--apply").status,0);
  assert.equal(store.inventory().length,0);
});

test("主动取消与过大响应只记录实际尝试，单条超过自定义总配额时仍保留诊断",async t=>{
  const {store,attempt}=setup(t);
  const {packet}=actionCase("inspect");
  const controller=new AbortController();
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{
    if(++calls===1) {
      controller.abort();
      throw Error("cancelled");
    }
    return new Response(Buffer.alloc(8*1024*1024+1,65));
  });
  await assert.rejects(modelProvider(packet,controller.signal,undefined,undefined,undefined,undefined,1024,attempt),/取消/);
  await assert.rejects(modelProvider(packet,new AbortController().signal,undefined,undefined,undefined,undefined,1024,
    {...attempt,request:2}));
  store.policy.bytes=50000;
  const big=startCapture({...attempt,request:3},packet,"offline",undefined,Date.now())!;
  big.chunk(randomBytes(60000));
  big.finish(new Response(),"complete");
  const report=await actionQuality(store);
  assert.deepEqual(report.samples.map(r=>[r.outcome,r.bytes]),[["cancelled",0],["oversize",8*1024*1024],["oversize",0]]);
  assert.equal(report.total.unavailable,3);
  assert.equal(report.total.passRate,null);
  assert.equal(calls,2);
});

test("密钥缺失不会静默换钥、改写旧记录或把失败作为模型拒绝证据",async t=>{
  const {root,store,attempt}=setup(t);
  const {packet,valid}=actionCase("guard");
  const save=()=>{
    const c=startCapture(attempt,packet,"offline",undefined,Date.now())!;
    c.chunk(Buffer.from(json(JSON.stringify(valid))));
    c.finish(new Response(),"complete");
  };
  save();
  const keyPath=join(root,".action-traces.key");
  const original=store.inventory();
  const key=readFileSync(keyPath);
  rmSync(keyPath);
  const warning=t.mock.method(console,"warn",()=>{});
  save();
  assert.equal(warning.mock.callCount(),1);
  assert.equal(existsSync(keyPath),false);
  assert.deepEqual(store.inventory(),original);
  const r=await actionQuality(store);
  assert.equal(r.unreadable,1);
  assert.equal(r.total.blocked,0);
  writeFileSync(keyPath,key,{mode:0o600});
  assert.equal((await actionQuality(store)).total.strict,1);
});
