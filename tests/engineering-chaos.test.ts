import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,existsSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawn} from "node:child_process";
import {Readable} from "node:stream";
import type {IncomingMessage,ServerResponse} from "node:http";
import {Session} from "../server/session";
import {createArchiveStore,type ArchiveStore} from "../server/archive-store";
import {acquireExecutionLock,gameLockPath,reviewStaleExecutionLock} from "../server/execution-lock";
import {BatchBudget,budgetSummary} from "../server/request-budget";
import {ActionStore} from "../server/action-capture";
import {modelProvider,type Provider} from "../server/provider";
import {createApi} from "../server/http";
import {validateArchive} from "../server/recovery";
import {Game,type State,type Packet} from "../server/engine";
import {defaultAI} from "../shared/ai-settings";
const pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function until(ok:()=>boolean,ms=5000) {
  const end=Date.now()+ms;
  do {if(ok())return;await pause(10);}while(Date.now()<end);
  assert.fail("故障注入等待超时");
}
const policy={calls:30,tokens:1_500_000,unknown:10};
const pace={holdMs:0,actionMs:0,captionSpeed:0,fastNight:true,voice:false,scenes:"off" as const};
function temp(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),"moon-chaos-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function persist(store:ArchiveStore,s:Session) {
  const last=s.frames.at(-1)!;
  store.save(last.id,JSON.stringify({schemaVersion:1,frames:s.frames}),{
    createdAt:last.createdAt,mode:last.mode,round:last.round,result:last.result,frameCount:s.frames.length,
  });
}
const legal=(p:Packet)=>({type:p.task.type,strategySummary:"离线依据",assessment:{suspects:[],trusted:[],intent:"核对"},
  ...(["speak","lastWords","wolfDiscuss"].includes(p.task.type)?{text:"继续核对公开信息。"}:
  p.task.type==="potion"?{potion:"none",targetId:null}:{targetId:p.task.legalTargets[0]??null})});
const reply:Provider=async p=>({action:legal(p),inputTokens:200,outputTokens:30,elapsedMs:1});
function scene(t:TestContext,provider:Provider=modelProvider,kind:"speak"|"vote"="speak",p=policy,store?:ArchiveStore) {
  const root=temp(t),disk=store??createArchiveStore(root,null);
  const s=new Session("model",{rounds:8,calls:30,ai:{...defaultAI,timeoutMs:10000}},provider,x=>persist(disk,x),undefined,6);
  t.after(()=>s.close());
  s.pace=pace;s.game.s.stage="day";s.game.s.round=1;
  s.game.s.tasks=kind==="vote"?s.game.s.players.map(p=>({kind:"vote",playerId:p.id})):
    [{kind:"speak",playerId:"p1"},{kind:"speak",playerId:"p2"}];
  s.commit();s.enableRequestBudget(p);
  return {s,root,disk};
}
function offline(t:TestContext,handler:(packet:Packet,body:{max_tokens:number},call:number)=>Promise<Response>|Response) {
  const old={...process.env};
  for(const k of Object.keys(process.env)) if(k.startsWith("MODEL_")||k==="WEREWOLF_RESTORE_ID") delete process.env[k];
  Object.assign(process.env,{MODEL_PROVIDER:"generic",MODEL_BASE_URL:"https://offline.invalid/v1",MODEL_ID:"offline-chaos",MODEL_API_KEY:"fake-only"});
  t.after(()=>{process.env=old;});
  let calls=0;
  const fetch=t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
    assert.equal(url.origin,"https://offline.invalid");
    const body=JSON.parse(String(init.body));
    return handler(JSON.parse(body.messages[1].content),body,++calls);
  });
  return {fetch,count:()=>calls};
}
function json(p:Packet,usage={prompt_tokens:200,completion_tokens:30},content=JSON.stringify(legal(p))) {
  return Response.json({choices:[{finish_reason:"stop",message:{content}}],usage});
}
function sse(p:Packet,complete:boolean) {
  const payload=JSON.stringify({choices:[{delta:{content:JSON.stringify(legal(p))},finish_reason:complete?"stop":undefined}],usage:{prompt_tokens:200,completion_tokens:30}});
  return new Response("data: "+payload+"\n\n"+(complete?"data: [DONE]\n\n":""),{headers:{"content-type":"text/event-stream"}});
}
test("网络故障矩阵：ECONNRESET、503、SSE 断流各只自动恢复一次且完整记录预算与原始响应",async t=>{
  for(const fault of ["connection","503","stream"]) await t.test(fault,async t=>{
    const mock=offline(t,(packet,_body,n)=>{
      if(n!==1)return json(packet);
      if(fault==="connection")throw Object.assign(new Error("socket"),{code:"ECONNRESET"});
      if(fault==="503")return new Response("private-error",{status:503,headers:{"Retry-After":"0"}});
      return sse(packet,false);
    });
    const {s,root,disk}=scene(t);
    s.captureStore=new ActionStore(root);
    const offset=s.game.s.events.length;
    await s.step();
    assert.equal(mock.count(),2);
    assert.equal(s.error,null);
    assert.equal(s.game.s.requestBudget?.calls,2);
    assert.equal(s.game.s.requestBudget?.unknown,1);
    assert.equal(s.game.s.requestBudget?.pending.length,0);
    assert.equal(s.game.s.audits.filter(a=>a.atEvent===offset&&a.response).length,1);
    assert.equal(s.game.s.tasks[0]?.playerId,"p2");
    const saved=(await disk.read(s.game.s.id)).at(-1)!;
    assert.equal(saved.requestBudget?.calls,2);
    assert.equal(s.captureStore.inventory().length,2);
  });
});
test("持续断网达到未知额度后熔断，手动 step/run 和磁盘恢复都不会再次派发",async t=>{
  const mock=offline(t,()=>{throw Object.assign(new Error("socket"),{code:"ECONNRESET"});});
  const {s,disk}=scene(t,modelProvider,"speak",{...policy,unknown:2});
  const task={...s.game.task()!};await s.step();
  assert.equal(mock.count(),2);assert.equal(s.game.s.requestBudget?.stop?.code,"unknown");
  assert.deepEqual(s.game.task(),task);assert.equal(s.game.s.audits.filter(a=>a.response).length,0);
  await s.step();s.run();await pause(20);assert.equal(mock.count(),2);
  const next=new Session("model",undefined,modelProvider,x=>persist(disk,x),undefined,6,await disk.read(s.game.s.id));
  t.after(()=>next.close());next.pace=pace;next.enableRequestBudget(policy);
  await next.step();assert.equal(mock.count(),2);assert.equal(next.game.s.requestBudget?.unknown,2);
});
test("模型协议异常：重复键、非法选择、截断不产生行动；耗尽后保留原始响应及断点",async t=>{
  const mock=offline(t,(p,_b,n)=>{
    const raw=JSON.stringify(legal(p));
    return n===1?json(p,undefined,raw.replace('"type":','"type":"vote","type":')):
      n===2?json(p,undefined,JSON.stringify({...legal(p),text:""})):
      Response.json({choices:[{finish_reason:"length",message:{content:raw}}],usage:{prompt_tokens:200,completion_tokens:30}});
  });
  const {s,root,disk}=scene(t);
  s.captureStore=new ActionStore(root);
  const before=s.game.s.events.length;await s.step();
  assert.equal(mock.count(),3);assert.equal(s.game.s.events.length,before);
  assert.equal(s.game.s.audits.filter(a=>a.response).length,0);assert.equal(s.game.s.requestBudget?.calls,3);
  assert.equal(s.captureStore.inventory().length,3);
  assert.match(s.error??"",/非法输出|模型/);
  const frames=await disk.read(s.game.s.id);assert.equal(frames.at(-1)?.events.length,before);
});
test("异常 Token 返回触发熔断，合法行动最多采纳一次，后续模型调用为零",async t=>{
  const mock=offline(t,(p,b)=>json(p,{prompt_tokens:200,completion_tokens:b.max_tokens+1}));
  const {s,disk}=scene(t);await s.step();
  assert.equal(mock.count(),1);assert.equal(s.game.s.requestBudget?.stop?.code,"anomaly");
  const accepted=s.game.s.audits.filter(a=>a.response).length;assert.ok(accepted<=1);
  await s.step();s.run();assert.equal(mock.count(),1);
  const last=(await disk.read(s.game.s.id)).at(-1)!;assert.equal(last.requestBudget?.anomalies,1);
});
test("预算耗尽：批次跨局累计、并发票预检与硬熔断不能被手动重试绕过",async t=>{
  const mock=offline(t,p=>json(p));
  const batch=new BatchBudget({...policy,calls:2});
  const a=scene(t),b=scene(t);
  // Recreate two sessions without a pre-attached ledger, then attach to same batch.
  const make=(source:typeof a)=>{
    const s=new Session("model",undefined,modelProvider,x=>persist(source.disk,x),undefined,6,source.s.frames);
    s.pace=pace;s.enableRequestBudget(policy,batch);t.after(()=>s.close());return s;
  };
  const first=make(a),second=make(b);
  await Promise.all([first.step(),second.step()]);
  assert.equal(mock.count(),2);assert.equal(batch.summary().calls,2);
  await second.step();assert.equal(mock.count(),2);assert.equal(second.game.s.requestBudget?.stop?.scope,"batch");
  const vote=scene(t,modelProvider,"vote",{...policy,calls:2});
  await vote.s.step();assert.equal(mock.count(),2);assert.equal(vote.s.game.s.requestBudget?.stop?.code,"calls");
});
test("并发操作冲突：单步未完成时拒绝另一单步或自动推进，暂停后只暂存已返回行动",async t=>{
  let resolve!:()=>void,calls=0;
  const {s}=scene(t,async p=>{calls++;await new Promise<void>(r=>resolve=r);return reply(p,new AbortController().signal);});
  const pending=s.step();await until(()=>calls===1);
  await assert.rejects(s.step(),/暂停|等待/);
  assert.throws(()=>s.run(),/单步/);
  s.pause();resolve();await pending;assert.equal(calls,1);assert.ok(s.pending);
  await s.step();assert.equal(calls,1);
});
test("写盘异常在自动推进与已采纳行动落盘阶段均安全阻断，不发生未处理 Promise 拒绝",async t=>{
  for(const at of ["reserve","accepted"])await t.test(at,async t=>{
    const root=temp(t),disk=createArchiveStore(root,null);
    let fail=false,calls=0;
    const s=new Session("model",undefined,async(p,...args)=>{calls++;return reply(p,...args);},x=>{
      const last=x.frames.at(-1)!;
      if(fail && (at==="reserve"?!!last.requestBudget?.pending.length:last.audits.some(a=>a.response))) throw Error("ENOSPC injected");
      persist(disk,x);
    },undefined,6);
    t.after(()=>s.close());s.pace=pace;s.game.s.stage="day";s.game.s.round=1;s.game.s.tasks=[{kind:"speak",playerId:"p1"}];
    s.commit();s.enableRequestBudget(policy);fail=true;
    s.run();await until(()=>s.storageFailed&&!s.busy);
    assert.equal(s.running,false);assert.match(s.error??"",/存档写入失败/);assert.equal(calls,at==="reserve"?0:1);
    const old=(await disk.read(s.game.s.id)).at(-1)!;
    assert.equal(old.audits.filter(a=>a.response).length,0);
    fail=false;await s.step();s.run();assert.equal(calls,at==="reserve"?0:1);
  });
});
async function crash(t:TestContext,phase:string) {
  const root=temp(t),marker=join(root,"ready.json");
  // Sanitize child environment; no model credentials are inherited.
  const child=spawn(process.execPath,["--import","./scripts/offline-network-guard.mjs","--import","tsx","tests/fixtures/chaos-child.ts",root,phase],
    {env:{PATH:process.env.PATH??"",HOME:root,TMPDIR:root},stdio:["ignore","ignore","pipe"]});
  let stderr="",exited=false;child.stderr?.on("data",chunk=>stderr+=String(chunk));
  const ended=new Promise<{code:number|null;signal:NodeJS.Signals|null}>(r=>child.once("exit",(code,signal)=>{exited=true;r({code,signal});}));
  t.after(async()=>{if(!exited){child.kill("SIGKILL");await ended;}});
  await until(()=>existsSync(marker)||exited,7000);assert.ok(existsSync(marker),stderr);
  const data=JSON.parse(readFileSync(marker,"utf8")) as {id:string;phase:string;offset:number;expected:number};
  const lock=gameLockPath(root,data.id);
  assert.throws(()=>acquireExecutionLock(lock),/执行锁/);
  assert.throws(()=>reviewStaleExecutionLock(lock,true),/活跃/);
  const batchLock=join(root,".request-budget.lock");
  if(phase==="dispatch") {assert.throws(()=>acquireExecutionLock(batchLock),/执行锁/);assert.throws(()=>reviewStaleExecutionLock(batchLock,true),/活跃/);}
  assert.ok(child.kill("SIGKILL"));assert.equal((await ended).signal,"SIGKILL");
  assert.throws(()=>acquireExecutionLock(lock),/执行锁/);
  assert.throws(()=>reviewStaleExecutionLock(lock,false),/确认/);
  reviewStaleExecutionLock(lock,true);
  if(phase==="dispatch"){assert.throws(()=>acquireExecutionLock(batchLock),/执行锁/);reviewStaleExecutionLock(batchLock,true);acquireExecutionLock(batchLock).release();}
  const lease=acquireExecutionLock(lock);t.after(()=>lease.release());
  const disk=createArchiveStore(root,null),frames=await disk.read(data.id);
  validateArchive(frames,data.id);
  return {...data,root,disk,frames};
}
test("真实 SIGKILL：请求在途时预算保守结算、遗留锁阻止重复进程、复核后断点恢复",async t=>{
  const c=await crash(t,"dispatch");
  const before=c.frames.at(-1)!;assert.equal(before.requestBudget?.pending.length,1);
  let calls=0;const restored=new Session("model",undefined,async(p,...args)=>{calls++;return reply(p,...args);},x=>persist(c.disk,x),undefined,6,c.frames);
  t.after(()=>restored.close());restored.pace=pace;restored.enableRequestBudget(policy);
  const l=restored.game.s.requestBudget!;
  assert.equal(l.pending.length,0);assert.equal(l.calls,1);assert.equal(l.unknown,1);assert.equal(l.stop?.code,"unknown");
  assert.ok(l.uncertain>0);const reserved=budgetSummary(l).tokens;
  await restored.step();assert.equal(calls,0);
  restored.reviewRequestBudget();await restored.step();assert.equal(calls,1);
  assert.equal(l.calls,2);assert.equal(l.unknown,1);assert.ok(budgetSummary(l).tokens>=reserved);
  assert.equal(restored.game.s.audits.filter(a=>a.response).length,1);
});
test("真实 SIGKILL：合法响应已落盘但尚未 apply，恢复时不重复调用，只提交一次",async t=>{
  const c=await crash(t,"validated");const before=c.frames.at(-1)!;
  assert.equal(before.events.length,c.offset);assert.equal(before.audits.filter(a=>a.response).length,1);
  let calls=0;const restored=new Session("model",undefined,async(p,...args)=>{calls++;return reply(p,...args);},x=>persist(c.disk,x),undefined,6,c.frames);
  t.after(()=>restored.close());restored.pace=pace;restored.enableRequestBudget(policy);
  await restored.step();assert.equal(calls,0);assert.equal(restored.game.s.requestBudget?.calls,1);
  assert.equal(restored.game.s.tasks[0]?.playerId,"p2");
  assert.equal(restored.game.s.events.filter(e=>e.type==="speech"&&e.playerId==="p1").length,1);
});
test("真实 SIGKILL：部分封存选票与全部封存选票分别恢复，只补缺票且一次揭晓",async t=>{
  for(const phase of ["partial-vote","sealed-vote"])await t.test(phase,async t=>{
    const c=await crash(t,phase);
    const old=c.frames.at(-1)!,saved=old.audits.filter(a=>a.response).map(a=>a.playerId);
    assert.equal(saved.length,phase==="partial-vote"?1:c.expected);
    assert.equal(old.events.length,c.offset);
    const requested:string[]=[];
    const restored=new Session("model",undefined,async(p,...args)=>{requested.push(p.player.id);return reply(p,...args);},x=>persist(c.disk,x),undefined,6,c.frames);
    t.after(()=>restored.close());restored.pace=pace;restored.enableRequestBudget(policy);
    await restored.step();assert.equal(restored.error,null);
    assert.equal(requested.length,c.expected-saved.length);
    for(const id of requested)assert.ok(!saved.includes(id));
    assert.equal(restored.game.s.events.filter(e=>e.type==="votes").length,1);
    assert.equal(restored.game.s.audits.filter(a=>a.response).length,c.expected);
    assert.equal(restored.game.s.requestBudget?.calls,old.requestBudget!.calls+requested.length);
  });
});
test("损坏存档与遗留临时文件：忽略不完整临时文件，正式存档损坏时拒绝恢复",async t=>{
  const {s,root,disk}=scene(t,reply);
  const id=s.game.s.id;
  writeFileSync(join(root,id+".json.orphan.tmp"),'{"frames":[');
  assert.equal((await disk.read(id)).at(-1)?.id,id);
  writeFileSync(join(root,id+".json"),'{"frames":[');
  await assert.rejects(disk.read(id));
});
test("两个剧场服务争抢同一存档确认续局时，第二个被真实排他锁拦截且零模型请求",async t=>{
  const root=temp(t),old={...process.env};
  for(const k of Object.keys(process.env)) if(k.startsWith("MODEL_")||k==="WEREWOLF_RESTORE_ID") delete process.env[k];
  t.after(()=>{process.env=old;});
  const fetch=t.mock.method(globalThis,"fetch",()=>{throw Error("禁止联网");});
  const disk=createArchiveStore(root,null);
  const api1=createApi(root,disk),api2=createApi(root,disk);
  async function req(api:ReturnType<typeof createApi>,path:string,input?:object) {
    const request=Object.assign(Readable.from(input?[JSON.stringify(input)]:[]),{url:"/api/"+path,method:input?"POST":"GET",headers:{host:"localhost","content-type":"application/json"}});
    let status=0,body="";
    await api(request as unknown as IncomingMessage,{writeHead(code:number){status=code;},end(data:string){body=data;}} as unknown as ServerResponse);
    return {status,data:JSON.parse(body)};
  }
  const created=await req(api1,"new",{mode:"demo",size:6});assert.equal(created.status,200);
  const id=created.data.id;const preview=await req(api2,"resume",{id});assert.equal(preview.status,200);
  const confirm={id,confirm:true,frameCount:preview.data.frameCount,liveId:null,replacements:{}};
  const rejected=await req(api2,"resume",confirm);assert.equal(rejected.status,400);assert.match(rejected.data.error,/执行锁/);
  assert.equal(fetch.mock.callCount(),0);
  const {data:summary}=await req(api2,"data",{kind:"summary"});
  const op={action:"delete",ids:[id]};
  const planned=await req(api2,"data",{kind:"preview",revision:summary.revision,op});
  assert.equal(planned.status,200);
  const denied=await req(api2,"data",{kind:"apply",revision:summary.revision,op,token:planned.data.token});
  assert.equal(denied.status,400);assert.match(denied.data.error,/执行锁/);assert.ok(existsSync(join(root,id+".json")));
  assert.equal((await req(api1,"state")).data.id,id);
  api1.close();
  const after=await req(api2,"resume",{id});
  const resumed=await req(api2,"resume",{...after.data,confirm:true});
  assert.equal(resumed.status,200);assert.equal((await req(api2,"state")).data.id,id);
  api2.close();
});

test("真实适配器超时：缩短测试用 AbortSignal 时钟，迟到响应不会被采纳，自动重试后只提交一次",async t=>{
  const original=AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal,"timeout",()=>original(15));
  let late!:(response:Response)=>void,oldPacket!:Packet;
  const mock=offline(t,(p,_b,n)=>{
    if(n===1){oldPacket=p;return new Promise<Response>(resolve=>late=resolve);}
    return json(p);
  });
  const {s}=scene(t);
  const timer=setInterval(()=>{},20);t.after(()=>clearInterval(timer));
  await s.step();
  assert.equal(mock.count(),2);assert.equal(s.game.s.requestBudget?.unknown,1);
  assert.equal(s.game.s.audits.filter(a=>a.response).length,1);
  late(json(oldPacket));await pause(30);
  assert.equal(s.game.s.audits.filter(a=>a.response).length,1);
  assert.equal(s.game.s.requestBudget?.calls,2);
});
test("认证、额度或长 Retry-After 故障不自动再次付费",async t=>{
  for(const [status,advice] of [[401,null],[402,null],[429,null],[503,"60"]] as const) await t.test(String(status),async t=>{
    const mock=offline(t,()=>new Response("private-error",{status,headers:advice?{"Retry-After":advice}:{}}));
    const {s}=scene(t);await s.step();
    assert.equal(mock.count(),1);assert.equal(s.game.s.audits.filter(a=>a.response).length,0);
    assert.equal(s.game.s.requestBudget?.unknown,1);assert.ok(s.error);
  });
});

test("三局六人完整离线验收：真实协议适配器 + 三类网络异常 + 中局重启 + 累计批次预算",{timeout:45000},async t=>{
  const batch=new BatchBudget({calls:180,tokens:4_500_000,unknown:10});
  let total=0;
  for(const [index,fault] of ["connection","503","stream"].entries()) await t.test(fault,async t=>{
    const mock=offline(t,(p,_b,n)=>{
      if(n===1) {
        if(fault==="connection")throw Object.assign(new Error("socket"),{code:"ECONNRESET"});
        if(fault==="503")return new Response("",{status:503});
        return sse(p,false);
      }
      return json(p);
    });
    const root=temp(t),disk=createArchiveStore(root,null);
    const limits={rounds:8,calls:60,winRule:"parity" as const};
    let seed=index+1;
    const game=new Game("model",limits,undefined,6,"standard",undefined,undefined,n=>(seed++*17)%n);
    const localPolicy={calls:60,tokens:1_500_000,unknown:5};
    let s=new Session("model",limits,modelProvider,x=>persist(disk,x),undefined,6,[game.s]);
    s.pace=pace;s.captureStore=new ActionStore(root);s.enableRequestBudget(localPolicy,batch);
    let restarted=false;
    for(let i=0;i<100&&!s.game.s.result;i++) {
      await s.step();
      assert.equal(s.error,null,`第${i}步 ${s.game.task()?.kind}`);
      if(!restarted && s.game.s.usage.calls>=8 && !s.game.s.result) {
        const frames=await disk.read(game.s.id),calls=s.game.s.requestBudget!.calls;
        s.close();s=new Session("model",limits,modelProvider,x=>persist(disk,x),undefined,6,frames);
        s.pace=pace;s.captureStore=new ActionStore(root);s.enableRequestBudget(localPolicy,batch);
        assert.equal(s.game.s.requestBudget!.calls,calls);restarted=true;
      }
    }
    t.after(()=>s.close());
    assert.ok(["good","wolves","draw"].includes(s.game.s.result??""),"必须正常结算");
    assert.ok(restarted,"必须实际执行中局恢复");
    assert.equal(s.game.s.requestBudget?.calls,mock.count());
    assert.equal(s.game.s.requestBudget?.unknown,1);
    assert.equal(s.game.s.requestBudget?.pending.length,0);
    const accepted=s.game.s.audits.filter(a=>a.response).map(a=>[a.atEvent,a.playerId,a.kind].join("/"));
    assert.equal(new Set(accepted).size,accepted.length);
    assert.equal((await disk.read(game.s.id)).at(-1)?.result,s.game.s.result);
    assert.equal(s.captureStore?.inventory().length,mock.count());
    total+=mock.count();
  });
  assert.equal(batch.summary().calls,total);
  assert.equal(batch.summary().unknown,3);
});

test("裁判 apply 中途异常：进程内禁止继续，恢复最后成功审计只执行一次，无重复请求",async t=>{
  let calls=0;
  const provider:Provider=async(p,...args)=>{calls++;return reply(p,...args);};
  const {s,disk}=scene(t,provider);
  const apply=s.game.apply.bind(s.game);
  t.mock.method(s.game,"apply",(action:Parameters<typeof apply>[0])=>{
    apply(action);
    throw Error("injected referee exception");
  });
  await assert.rejects(s.step(),/injected referee/);
  assert.equal(s.requiresRecovery,true);assert.match(s.error??"",/工程保护/);
  assert.equal(calls,1);
  // The durable checkpoint contains the decision but not the partially
  // executed mutation. No finally write may overwrite it.
  const frames=await disk.read(s.game.s.id),last=frames.at(-1)!;
  assert.equal(last.audits.filter(a=>a.response).length,1);
  assert.equal(last.events.filter(e=>e.type==="speech").length,0);
  await s.step();s.run();assert.equal(calls,1);
  const next=new Session("model",undefined,provider,x=>persist(disk,x),undefined,6,frames);
  t.after(()=>next.close());next.pace=pace;next.enableRequestBudget(policy);
  await next.step();assert.equal(calls,1);
  assert.equal(next.game.s.events.filter(e=>e.type==="speech").length,1);
  assert.equal(next.game.s.requestBudget?.calls,1);
});

test("并行裁判异常立即冻结兄弟请求的重试，已派发仍保留预算",async t=>{
  const {TransientFailure}=await import("../server/model-transport");
  let calls=0;
  const {s,disk}=scene(t,async()=>{
    calls++;await pause(40);throw new TransientFailure("connection",{timeoutMs:10000});
  },"vote");
  const packet=s.game.packet.bind(s.game);
  t.mock.method(s.game,"packet",(task:Parameters<typeof packet>[0])=>{
    if(task?.playerId==="p2")throw Error("injected packet failure");
    return packet(task);
  });
  await s.step();
  assert.ok(s.requiresRecovery);
  assert.ok(calls>=1&&calls<=5);
  assert.equal(s.game.s.requestBudget?.calls,calls);
  const before=calls;await s.step();s.run();await pause(20);assert.equal(calls,before);
  const diskState=(await disk.read(s.game.s.id)).at(-1)!;
  assert.equal(diskState.audits.filter(a=>a.response).length,0);
  assert.ok(diskState.requestBudget!.calls<=calls);
});
