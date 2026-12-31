import test from "node:test";
import assert from "node:assert/strict";
import { Game, type State } from "../server/engine";
import { Session } from "../server/session";
import { BatchBudget, RequestBudget, budgetPolicy, budgetPrice, budgetSummary, restoreLedger, reservationInput } from "../server/request-budget";
import type { Provider, Reply } from "../server/provider";

const fresh = () => new Game("model",{rounds:8,calls:120}).s;
const policy = {calls:120,tokens:1_500_000,unknown:5};
const result = (inputTokens?:number,outputTokens?:number):Reply=>({action:null,elapsedMs:1,inputTokens,outputTokens});
const guard=(p=policy,s=fresh())=>new RequestBudget(restoreLedger(s,p));
const act:Provider=async packet=>({elapsedMs:1,inputTokens:100,outputTokens:20,action:{
  type:packet.task.type,text:"我只依据公开信息进行推理。",targetId:packet.task.legalTargets[0]??null,strategySummary:"测试"
}});
function speech(s:Session) {
  s.game.s.stage="day";s.game.s.round=1;s.game.s.tasks=[{kind:"speak",playerId:"p1"},{kind:"speak",playerId:"p2"}];
  s.pace={holdMs:0,actionMs:0,captionSpeed:0,fastNight:true,voice:false,scenes:"off"};
  s.commit();
}
test("configuration fails closed on invalid caps and prices; verified prices are per connection and exact model",()=>{
  assert.throws(()=>budgetPolicy(60,"game",{MODEL_GAME_MAX_TOKENS:"NaN"}));
  assert.throws(()=>budgetPolicy(60,"game",{MODEL_GAME_MAX_CNY:"0"}));
  assert.equal(budgetPolicy(60,"game",{MODEL_GAME_MAX_CNY:"0.25"}).costMicros,250000);
  const env={MODEL_BUDGET_PRICES:JSON.stringify([{agentId:"a",modelId:"m",input:1,output:4,currency:"CNY",verifiedDate:"2026-12-31"}])};
  const agent={id:"a",modelId:"m"} as Parameters<typeof budgetPrice>[0];
  assert.deepEqual(budgetPrice(agent,env),{input:1,output:4});
  assert.equal(budgetPrice({...agent!,modelId:"other"},env),undefined);
  assert.throws(()=>budgetPrice(agent,{MODEL_BUDGET_PRICES:"{}"}));
  const legacy={MODEL_ID:"m",MODEL_PROVIDER:"generic",MODEL_INPUT_PRICE:"2",MODEL_OUTPUT_PRICE:"3",MODEL_PRICE_CURRENCY:"CNY",MODEL_PRICE_VERIFIED_DATE:"2026-12-31"};
  assert.deepEqual(budgetPrice({id:"env-model",modelId:"m"} as typeof agent,legacy),{input:2,output:3});
  assert.equal(budgetPrice(agent,legacy),undefined);
});
test("budget reserves synchronously, releases unused reservation only after known usage, never exceeds cap by dispatch",()=>{
  const size=reservationInput(1000)+200;
  const g=guard({...policy,tokens:size*2});
  const a=g.reserve(1000,200)!,b=g.reserve(1000,200)!;
  assert.equal(g.ledger.pending.length,2);
  assert.equal(g.reserve(1000,200),undefined);
  assert.equal(g.ledger.stop?.code,"tokens");
  g.settle(a,result(900,100));g.settle(b,result(600,50));
  assert.equal(budgetSummary(g.ledger).tokens,1650);
  assert.equal(g.reserve(1000,200),undefined,"latched even with reclaimed capacity");
});
test("unknown usage and transport failure retain full reservation; no zero-cost retry",()=>{
  const g=guard({...policy,unknown:2});
  const a=g.reserve(1000,500)!,b=g.reserve(1000,500)!;
  g.settle(a,result(600,undefined));g.settle(b);
  assert.equal(g.ledger.known,600);
  assert.equal(budgetSummary(g.ledger).tokens,(reservationInput(1000)+500)*2);
  assert.equal(g.ledger.stop?.code,"unknown");
  assert.equal(g.reserve(1000,500),undefined);
  const before=budgetSummary(g.ledger).tokens;
  g.review();
  assert.equal(g.ledger.reviews,1);assert.equal(budgetSummary(g.ledger).tokens,before);
  assert.ok(g.reserve(1000,500));
});
test("anomalous output, input, malformed usage and inconsistent totals interrupt subsequent dispatch",()=>{
  for (const reply of [result(1000,501),result(4000,100),result(-1,100),result(500,1.2),{...result(500,100),usageInvalid:true}]) {
    const g=guard();
    g.settle(g.reserve(1000,500)!,reply);
    assert.equal(g.ledger.stop?.code,"anomaly");
    assert.equal(g.ledger.anomalies,1);
    assert.equal(g.reserve(1000,500),undefined);
  }
});
test("CNY cap covers reservations, missing price fails closed, and historical unpriced requests cannot be treated as free",()=>{
  const amount=(reservationInput(1000)*2+500*4);
  const p={...policy,costMicros:amount};
  const g=guard(p);
  const id=g.reserve(1000,500,{input:2,output:4})!;
  assert.equal(budgetSummary(g.ledger).costMicros,amount);
  assert.equal(g.reserve(1000,500,{input:2,output:4}),undefined);
  assert.equal(g.ledger.stop?.code,"cost");
  g.settle(id,result(800,50));
  assert.equal(g.ledger.costMicros,1800);
  const missing=guard(p);assert.equal(missing.reserve(1000,500),undefined);assert.equal(missing.ledger.stop?.code,"unpriced");
  const old=fresh();old.usage.calls=1;old.usage.inputTokens=100;old.usage.outputTokens=50;
  const restored=guard(p,old);assert.equal(restored.reserve(1000,500,{input:2,output:4}),undefined);
  assert.equal(restored.ledger.stop?.code,"unpriced");
});
test("lost process-level reservations become uncertain exactly once and survive repeated loads",()=>{
  const s=fresh(),g=guard(policy,s);
  g.reserve(1000,500,{input:2,output:4});g.reserve(1000,500);
  s.requestBudget=g.ledger;
  const l=restoreLedger(s,policy);
  assert.equal(l.pending.length,0);assert.equal(l.unknown,2);assert.equal(l.calls,2);
  assert.equal(l.uncertain,2*(reservationInput(1000)+500));
  s.requestBudget=l;assert.deepEqual(restoreLedger(s,{...policy,tokens:999}),l);
});
test("batch budget aggregates concurrent reservations and completed games across restores",()=>{
  const size=reservationInput(1000)+500;
  const batch=new BatchBudget({...policy,calls:3,tokens:3*size});
  const a=fresh(),b=fresh(),c=fresh();
  const ga=guard(policy,a),gb=guard(policy,b);
  const id=ga.reserve(1000,500)!;ga.settle(id,result(100,20));
  a.requestBudget=ga.ledger;
  const la=restoreLedger(a,policy),lb=gb.ledger,lc=restoreLedger(c,policy);
  batch.attach(a.id,la);batch.attach(b.id,lb);batch.attach(c.id,lc);
  const g2=new RequestBudget(lb,batch),g3=new RequestBudget(lc,batch);
  assert.ok(g2.reserve(1000,500));assert.ok(g3.reserve(1000,500));
  assert.equal(g2.reserve(1000,500),undefined);
  assert.deepEqual(g2.ledger.stop,{scope:"batch",code:"calls"});
  assert.equal(batch.summary().calls,3);
  assert.equal(g3.reserve(1000,500),undefined);
});
test("real Session dispatch persists reservation before calling injected provider and latches abnormal usage across resume",async()=>{
  let calls=0,last:State|undefined;
  const provider:Provider=async (packet,...args)=>{
    calls++;
    assert.equal(last?.requestBudget?.pending.length,1);
    assert.equal(last?.requestBudget?.calls,calls);
    return {...await act(packet,...args),outputTokens:99999};
  };
  const s=new Session("model",undefined,provider,session=>{last=structuredClone(session.frames.at(-1)!);});
  speech(s);s.enableRequestBudget(policy);
  await s.step();
  assert.equal(calls,1);assert.match(s.error??"",/异常 Token/);
  assert.equal(s.game.s.requestBudget?.anomalies,1);
  await s.step();s.run();assert.equal(calls,1);
  const restored=new Session("model",undefined,provider,undefined,undefined,undefined,[last!]);
  restored.enableRequestBudget(policy);
  await restored.step();assert.equal(calls,1);
  assert.equal(restored.game.s.requestBudget?.calls,1);
  restored.close();s.close();
});
test("real Session never invokes injected provider when preflight token allowance is insufficient",async()=>{
  let calls=0;
  const s=new Session("model",undefined,async(...args)=>{calls++;return act(...args);});
  speech(s);s.enableRequestBudget({...policy,tokens:1});
  await s.step();assert.equal(calls,0);assert.equal(s.game.s.usage.calls,0);
  assert.equal(s.game.s.requestBudget?.stop?.code,"tokens");
  s.close();
});
test("parallel votes share token reservations and preserve validated votes without inventing choices",async()=>{
  let calls=0;
  const s=new Session("model",undefined,async(p)=>{
    calls++;
    return {elapsedMs:1,inputTokens:100,outputTokens:20,action:{type:"vote",targetId:p.task.legalTargets[0]??null,strategySummary:"有效票"}};
  });
  s.game.s.stage="day";s.game.s.round=1;s.game.s.tasks=s.game.s.players.map(p=>({kind:"vote",playerId:p.id}));
  s.commit();
  s.enableRequestBudget({...policy,tokens:15000});
  await s.step();
  assert.ok(calls>0 && calls<6,`calls=${calls}`);
  assert.equal(s.game.s.requestBudget?.calls,calls);
  assert.equal(s.game.s.requestBudget?.stop?.code,"tokens");
  assert.ok(s.game.s.audits.some(a=>a.response));
  const count=calls;await s.step();assert.equal(calls,count);
  s.close();
});
test("retry from invalid action consumes new request and unknown-usage fuse prevents second attempt",async()=>{
  let calls=0;
  const s=new Session("model",undefined,async()=>{calls++;return {action:null,elapsedMs:1,outputError:"模型未返回完整 JSON 行动"};});
  speech(s);s.enableRequestBudget({...policy,unknown:1});
  await s.step();assert.equal(calls,1);
  assert.equal(s.game.s.requestBudget?.stop?.code,"unknown");
  await s.step();assert.equal(calls,1);
  s.close();
});
test("budget persistence failure prevents dispatch",async()=>{
  let calls=0,fail=false;
  const s=new Session("model",undefined,async(...args)=>{calls++;return act(...args);},session=>{if(fail && session.game.s.requestBudget?.pending.length)throw Error("disk");});
  speech(s);s.enableRequestBudget(policy);fail=true;
  await assert.rejects(s.step(),/disk/);
  assert.equal(calls,0);
  fail=false;await s.step();assert.equal(calls,0);
  s.close();
});

test("explicit increase releases hard token fuse only without refunding prior usage",()=>{
  const g=guard({...policy,tokens:5000});
  g.settle(g.reserve(1000,500)!,result(900,100));
  assert.equal(g.reserve(4000,500),undefined);
  assert.equal(g.ledger.stop?.code,"tokens");
  assert.throws(()=>g.raiseLimit(4999));
  const before=budgetSummary(g.ledger).tokens;
  g.raiseLimit(8000);
  assert.equal(budgetSummary(g.ledger).tokens,before);
  assert.equal(g.ledger.calls,1);
  assert.ok(g.reserve(4000,500));
});
test("contradictory total is retained as an abnormal estimate, not ignored",()=>{
  const g=guard();
  g.settle(g.reserve(1000,500,{input:1,output:2},{model:"test",kind:"vote"})!,
    {...result(900,50),reportedTotalTokens:100000});
  assert.equal(g.ledger.stop?.code,"anomaly");
  assert.equal(budgetSummary(g.ledger).tokens,100000);
  assert.equal(g.ledger.lastAnomaly?.total,100000);
  assert.equal(g.ledger.lastAnomaly?.model,"test");
});
test("adapter forwards malformed and inconsistent real HTTP usage to the guard",async t=>{
  const {modelProvider}=await import("../server/provider");
  const {actionCase}=await import("../scripts/action-cases");
  const old={...process.env};
  Object.assign(process.env,{MODEL_PROVIDER:"generic",MODEL_BASE_URL:"https://offline.invalid/v1",MODEL_ID:"offline",MODEL_API_KEY:"test-only"});
  t.after(()=>{process.env=old;});
  const {packet,valid}=actionCase("vote");
  for(const usage of [
    {prompt_tokens:100,completion_tokens:20,total_tokens:100000},
    {prompt_tokens:"100",completion_tokens:20},
    {prompt_tokens:-1,completion_tokens:20},
  ]) {
    const fetch=t.mock.method(globalThis,"fetch",async()=>Response.json({
      choices:[{finish_reason:"stop",message:{content:JSON.stringify(valid)}}],usage,
    }));
    const r=await modelProvider(packet,new AbortController().signal,undefined,undefined,undefined,undefined,500);
    assert.equal(r.usageInvalid,true);
    assert.equal(fetch.mock.callCount(),1);
    const g=guard();
    g.settle(g.reserve(1000,500)!,r);
    assert.equal(g.ledger.stop?.code,"anomaly");
    fetch.mock.restore();
  }
});
async function until(ok:()=>boolean) {
  for(let i=0;i<200;i++) {if(ok())return;await new Promise(r=>setTimeout(r,5));}
  assert.fail("condition timed out");
}
test("speech prefetch settlement stays charged even when closing discards it",async t=>{
  let calls=0;
  const s=new Session("model",undefined,async(...args)=>{calls++;return act(...args);});
  t.after(()=>s.close());
  speech(s);s.enableRequestBudget(policy);
  s.pace={holdMs:0,actionMs:0,captionSpeed:3,fastNight:false,voice:true,pipeline:true,scenes:"off"};
  s.narrate=async()=>({id:"a".repeat(64),seconds:4});
  s.run();await until(()=>!!s.speechDraft()?.audio);
  assert.equal(calls,2);
  await until(()=>s.game.s.requestBudget?.pending.length===0);
  assert.equal(s.game.s.requestBudget!.known,240);
  assert.equal(s.game.s.requestBudget!.calls,2);
  // A discarded preview must not refund actual model usage.
  s.close();await until(()=>!s.inFlight);
  assert.equal(s.game.s.requestBudget!.known,240);
  assert.equal(s.game.s.requestBudget!.calls,2);
});

test("speech prefetch is not charged twice when the next validated speech reuses it",async t=>{
  let calls=0;
  const s=new Session("model",undefined,async(...args)=>{calls++;return act(...args);});
  t.after(()=>s.close());
  speech(s);s.enableRequestBudget(policy);
  s.pace={holdMs:0,actionMs:0,captionSpeed:3,fastNight:false,voice:true,pipeline:true,scenes:"off"};
  s.narrate=async()=>({id:"a".repeat(64),seconds:4});
  s.run();await until(()=>!!s.speechDraft()?.audio);
  assert.equal(calls,2);
  s.finishVoice(s.speechDraft()?.audio?.cue);
  await until(()=>s.speechDraft()?.playerId==="p2"&&!!s.speechDraft()?.audio);
  assert.equal(calls,2);
  assert.equal(s.game.s.requestBudget!.known,240);
  assert.equal(s.game.s.requestBudget!.calls,2);
});

test("legacy usage reserves missing audit and unaudited crash request independently",()=>{
  const s=fresh();
  s.usage.calls=2;s.usage.unknownUsage=1;
  s.audits=[{playerId:"p1",kind:"vote",packet:{} as never,atEvent:0,elapsedMs:1,error:"timeout"}];
  const l=restoreLedger(s,policy);
  assert.equal(l.unknown,2);
  assert.equal(l.uncertain,2*32768);
});
test("configured real session CNY cap blocks the complete lineup before the first dispatch if no verified prices",async t=>{
  const old=process.env.MODEL_BUDGET_PRICES;
  delete process.env.MODEL_BUDGET_PRICES;
  t.after(()=>{if(old===undefined)delete process.env.MODEL_BUDGET_PRICES;else process.env.MODEL_BUDGET_PRICES=old;});
  let calls=0;
  const s=new Session("model",undefined,async(...args)=>{calls++;return act(...args);});
  speech(s);s.enableRequestBudget({...policy,costMicros:1000000});
  assert.equal(s.game.s.requestBudget?.stop?.code,"unpriced");
  await s.step();assert.equal(calls,0);s.close();
});
test("batch money and unknown-usage limits include all games before a new dispatch",()=>{
  const a=fresh(),b=fresh(),size=reservationInput(1000)+500;
  const batch=new BatchBudget({...policy,costMicros:size,unknown:1});
  const la=restoreLedger(a,policy),lb=restoreLedger(b,policy);
  batch.attach(a.id,la);batch.attach(b.id,lb);
  const first=new RequestBudget(la,batch),second=new RequestBudget(lb,batch);
  const id=first.reserve(1000,500,{input:1,output:1})!;
  assert.equal(second.reserve(1000,500,{input:1,output:1}),undefined);
  assert.deepEqual(second.ledger.stop,{scope:"batch",code:"cost"});
  first.settle(id);
  assert.equal(batch.summary().unknown,1);
  // Separate batch with no monetary cap to distinguish the unknown fuse.
  const other=new BatchBudget({...policy,unknown:1});
  const previous=fresh(),lp=restoreLedger(previous,policy);
  const previousGuard=new RequestBudget(lp);previousGuard.settle(previousGuard.reserve(1000,500)!);
  other.attach(previous.id,lp);
  const next=fresh(),ln=restoreLedger(next,policy);other.attach(next.id,ln);
  assert.equal(new RequestBudget(ln,other).reserve(1000,500),undefined);
  assert.deepEqual(ln.stop,{scope:"batch",code:"unknown"});
});
