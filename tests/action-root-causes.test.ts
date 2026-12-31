import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { actionCase } from "../scripts/action-cases";
import { rootCauseReport } from "../scripts/action-root-causes";
import { actionInstructions, messages, modelProvider, parseAction } from "../server/provider";
import { verifyAction } from "../server/admission";
import { LENGTH_FAILURE, JSON_FAILURE, DUPLICATE_FAILURE, CHOICE_FAILURE, FINISH_FAILURE } from "../server/action-json";
import { Session } from "../server/session";
import { Game, type Packet, type Kind } from "../server/engine";
import { priorityKinds, safePriorityFeedback } from "../server/action-failures";
import { ballotFeedback } from "../server/ballot-repair";

function mockProvider(t: TestContext, produce:(packet:Packet,body:{max_tokens:number;messages:{content:string}[]})=>Response) {
  const before={...process.env};
  Object.assign(process.env,{MODEL_PROVIDER:"generic",MODEL_BASE_URL:"https://offline.invalid/v1",MODEL_ID:"offline",MODEL_API_KEY:"test-only"});
  t.after(()=>{process.env=before;});
  return t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    return produce(JSON.parse(body.messages[1].content),body);
  });
}
const response=(content:string,finish:string|undefined="stop")=>Response.json({
  choices:[{finish_reason:finish,message:{content,reasoning_content:"private-reasoning"}}],
  usage:{prompt_tokens:100,completion_tokens:20}
});
const full=(p:Packet)=>({
  type:p.task.type, strategySummary:"根据当前信息判断", assessment:{suspects:[],trusted:[],intent:"继续核对"},
  ...(p.task.type==="vote" ? {targetId:p.task.legalTargets[0]} : {text:"我会结合已知情况再核对。"}),
});
const sse=(choices:unknown[])=>new Response(
  choices.map(c=>"data: "+JSON.stringify(c)+"\n\n").join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}}
);

test("三类行动的 JSON 容错仅修复完整结构，重复键即使带围栏、转义键、尾逗号也拒绝",async t=>{
  let reply:Response;
  const fetch=mockProvider(t,()=>reply);
  for(const kind of priorityKinds) {
    const {packet,valid}=actionCase(kind);
    const raw=JSON.stringify(valid);
    const bad=[
      raw.replace('"type":','"type":"conflicting","type":'),
      raw.replace('"strategySummary":','"strategySummary":"private-marker","strategy\\u0053ummary":'),
      raw.replace('"intent":','"intent":"private-marker","intent":'),
    ];
    for (const duplicate of bad) {
      for(const text of [duplicate,"\x60\x60\x60json\n"+duplicate+"\n\x60\x60\x60",duplicate.slice(0,-1)+",}",duplicate+"\n补充说明"]) {
        assert.equal(parseAction(text),null);
        reply=response(text);
        const r=await modelProvider(packet,new AbortController().signal);
        assert.equal(r.action,null);
        assert.equal(r.outputError,DUPLICATE_FAILURE);
        assert.doesNotMatch(JSON.stringify(r),/private-marker|private-reasoning/);
      }
      assert.equal((await verifyAction(packet,response(duplicate))).reason,"duplicate-key");
    }
    for(const text of [raw,raw+"\n补充说明",raw.slice(0,-1)+",}"]) {
      reply=response(text);
      assert.deepEqual((await modelProvider(packet,new AbortController().signal)).action,valid);
    }
  }
  assert.equal(fetch.mock.callCount(),45);
});

test("多候选、非零候选索引、截断和显式异常结束不会被实际对局采纳",async t=>{
  let reply:Response;
  mockProvider(t,()=>reply);
  for(const kind of priorityKinds) {
    const {packet,valid}=actionCase(kind);
    const content=JSON.stringify(valid), choice={message:{content},finish_reason:"stop"};
    const chunk={delta:{content},finish_reason:"stop",index:0};
    for(const sample of [
      Response.json({choices:[choice,choice]}),
      Response.json({choices:[{...choice,index:1}]}),
      sse([{choices:[chunk,{...chunk,index:1}]}]),
      sse([{choices:[chunk]},{choices:[{...chunk,index:1}]}]),
    ]) {
      reply=sample;
      const copy=reply.clone();
      assert.equal((await modelProvider(packet,new AbortController().signal)).outputError,CHOICE_FAILURE);
      assert.equal((await verifyAction(packet,copy)).reason,"multiple-choices");
    }
    for(const ending of ["length","content_filter","tool_calls","error",""]) {
      reply=response(content,ending);
      const r=await modelProvider(packet,new AbortController().signal);
      assert.equal(r.action,null);
      assert.equal(r.outputError,ending==="length"?LENGTH_FAILURE:FINISH_FAILURE);
    }
    reply=sse([{choices:[{...chunk,finish_reason:"length"}]},{choices:[{delta:{},finish_reason:"stop"}]}]);
    assert.equal((await modelProvider(packet,new AbortController().signal)).outputError,LENGTH_FAILURE);
    // Retain backwards compatibility for a whole, unique JSON response
    // from an older gateway omitting the finish tag. Admission remains strict.
    reply=Response.json({choices:[{message:{content}}]});
    assert.deepEqual((await modelProvider(packet,new AbortController().signal)).action,valid);
    assert.equal((await verifyAction(packet,Response.json({choices:[{message:{content}}]}))).status,"blocked");
  }
});

function scene(kind:Kind, provider=modelProvider) {
  const s=new Session("model",{rounds:8,calls:40},provider,undefined,undefined,6);
  s.game.begin();
  const state=s.game.s;
  state.stage=kind==="wolfDiscuss"?"night":"day";
  state.round=1;
  const actor=kind==="wolfDiscuss"?state.players.find(p=>p.role==="wolf")!:state.players[2];
  state.tasks=[{kind,playerId:actor.id},{kind:kind==="wolfDiscuss"?"wolfVote":"speak",playerId:actor.id}];
  s.commit();
  return s;
}

for(const kind of ["speak","wolfDiscuss"] as const) {
  test(kind+"：长度与字段错误重试提示聚焦当前发言，续跑只剩一次机会，原始截断不提交",async t=>{
    const corrections:string[]=[];
    let succeed=false;
    const fetch=mockProvider(t,(packet,body)=>{
      corrections.push(body.messages[2]?.content??"");
      return succeed ? response(JSON.stringify(full(packet))) :
        response(JSON.stringify(full(packet)), "length");
    });
    const first=scene(kind);
    await first.step();
    assert.equal(fetch.mock.callCount(),3);
    assert.equal(first.game.s.audits.filter(a=>a.response).length,0);
    assert.equal(first.game.s.usage.calls,3);
    assert.equal(first.game.s.events.filter(e=>e.type===kind || (kind==="speak"&&e.type==="speech")).length,0);
    assert.equal(corrections[0],"");
    for(const c of corrections.slice(1)) {
      assert.match(c,/单行 JSON/);
      assert.match(c,/省略可选独白/);
      assert.match(c,kind==="speak"?/60—100字/:/一两句完整短句/);
      assert.match(c,/"assessment"/);
    }
    const resumed=new Session("model",undefined,modelProvider,undefined,undefined,6,first.frames);
    await resumed.step();
    assert.equal(fetch.mock.callCount(),4);
    assert.match(resumed.error!,/续跑仍为非法输出/);
    succeed=true;
    await resumed.step();
    assert.equal(fetch.mock.callCount(),5);
    assert.equal(resumed.error,null);
    assert.equal(resumed.game.s.audits.filter(a=>a.response).length,1);
    assert.equal(resumed.game.s.events.filter(e=>e.type===(kind==="speak"?"speech":"wolfDiscuss")).length,1);
    first.close();resumed.close();
  });
}

test("并发放逐：拒绝把狼人袭击目标当选票，拒绝自投，简票降预算并仅重试失败席",async t=>{
  let bad=0;
  const limits:number[]=[];
  const packets:Packet[]=[];
  const fetch=mockProvider(t,(p,body)=>{
    if(p.player.id!=="p3")return response(JSON.stringify(full(p)));
    limits.push(body.max_tokens);packets.push(p);
    if(++bad===1)return response(JSON.stringify({...full(p),type:"wolfVote"}));
    if(bad===2)return response(JSON.stringify({targetId:p.player.id}));
    return response(JSON.stringify({targetId:p.task.legalTargets.at(-1)}));
  });
  const s=new Session("model",{rounds:8,calls:20},undefined,undefined,undefined,6);
  const state=s.game.s;
  state.stage="day";state.round=1;
  state.tasks=state.players.map(p=>({kind:"vote",playerId:p.id}));
  s.commit();
  await s.step();
  assert.equal(s.error,null);
  assert.equal(fetch.mock.callCount(),8);
  assert.deepEqual(limits,[2400,768,512]);
  assert.deepEqual(state.audits.filter(a=>a.playerId==="p3").map(a=>a.context?.reserved),limits);
  const votes=state.audits.filter(a=>a.playerId==="p3");
  assert.match(votes[0].error!,/行动类型不属于/);
  assert.match(votes[1].error!,/目标非法/);
  assert.deepEqual(votes[2].response?.targetId,packets[2].task.legalTargets.at(-1));
  assert.equal(state.audits.filter(a=>a.response).length,6);
  assert.equal(state.events.filter(e=>e.type==="votes").length,1);
  assert.ok(packets.every(p=>!p.memory.some(e=>e.type==="sealedVote")));
  s.close();
});

test("票型验证防止畸形合法列表放行自投，纠错不回显旧目标和字段，禁用将纯 null 当票",async t=>{
  const {packet,valid}=actionCase("vote");
  packet.task.legalTargets.push(packet.player.id);
  assert.throws(()=>Game.validatePacket({...valid,targetId:packet.player.id},packet),/目标非法/);
  const feedback=safePriorityFeedback("vote",'目标非法：targetId收到"private-prompt"');
  assert.doesNotMatch(feedback,/private-prompt/);
  assert.doesNotMatch(safePriorityFeedback("speak","未允许字段：private-prompt"),/private-prompt/);
  const reason=safePriorityFeedback("speak","认知规范 41：private-prompt");
  assert.match(reason,/认知规范 41/);
  assert.doesNotMatch(reason,/private-prompt/);
  const mock=mockProvider(t,()=>response("null"));
  const repair=ballotFeedback(["目标非法","目标非法"],undefined);
  assert.equal((await modelProvider(packet,new AbortController().signal,repair)).action,null);
  assert.equal(mock.mock.callCount(),1);
});

test("首次提示词保持完整协议、独白和狼计划为可选，纠错不改变可见信息包",()=>{
  for(const kind of priorityKinds) {
    const {packet}=actionCase(kind);
    const prompt=actionInstructions(packet);
    assert.match(prompt,/必须填写 assessment/);
    assert.match(prompt,/monologue 可省略/);
    assert.match(prompt,/键不重复/);
    assert.match(prompt,/最外层右花括号立即结束/);
    if(kind==="vote")assert.doesNotMatch(prompt,/"targetId":"p\d+"/);
    if(kind==="wolfDiscuss")assert.match(prompt,/wolfPlan 可省略/);
    const retry=messages(packet,JSON_FAILURE);
    assert.equal(retry[1].content,messages(packet)[1].content);
  }
});

test("根因报表按局去重，只使用历史错误分类，不把旧审计或不完整探针伪造为原始通过率",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"action-root-causes-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const mock=t.mock.method(globalThis,"fetch",()=>{throw Error("no network");});
  const {packet,valid}=actionCase("vote");
  const audit={kind:"vote",packet,playerId:packet.player.id};
  const s={id:"private-game",mode:"model",audits:[
    {...audit,error:'目标非法：targetId收到"'+packet.player.id+'" private-marker'},
    {...audit,error:'目标非法',origin:"automatic"},
    {...audit,response:valid,origin:"resume"},
    {...audit,error:"模型上下文配置不足",context:{blocked:true}},
    {kind:"speak",error:"模型未返回完整 JSON 行动"},
    {kind:"wolfDiscuss",error:"发言必须为 1—500 字"}
  ]};
  const folder=join(dir,"p0-stability-root-test");
  mkdirSync(folder);
  for(const i of [1,2])writeFileSync(join(folder,"game-"+i+".json"),JSON.stringify({frames:[s,s]}));
  const r=await rootCauseReport(dir);
  assert.equal(r.sources.games,1);
  assert.equal(r.sources.duplicates,1);
  assert.equal(r.sources.skipped,1);
  assert.equal(r.history.vote.failed,2);
  assert.deepEqual(r.history.vote.targets,{self:1,unknown:1});
  assert.equal(r.history.speak.reasons.json,1);
  assert.equal(r.history.wolfDiscuss.reasons.speech,1);
  assert.equal(r.raw.length,0);
  assert.doesNotMatch(JSON.stringify(r),/private-marker|private-game|strategySummary|playerId/);
  assert.equal(mock.mock.callCount(),0);
});

test("暂停在仅剩一次纠错机会时恢复存档，不重新开启整轮预算",async t=>{
  let calls=0;
  const provider=async()=>{calls++;return {action:null,elapsedMs:1,outputError:LENGTH_FAILURE};};
  const s=scene("speak",provider);
  // Rebuild a checkpoint after two malformed responses, e.g. the user
  // paused before dispatching the third.
  const state=s.game.s;
  const packet=s.game.packet();
  state.audits.push(...["initial","automatic"].map(origin=>({
    origin:origin as "initial"|"automatic",atEvent:state.events.length,playerId:packet.player.id,
    kind:packet.task.type,packet,elapsedMs:1,error:LENGTH_FAILURE,
  })));
  state.usage.calls=2;
  state.usage.failures=2;
  s.commit();
  const resumed=new Session("model",undefined,provider,undefined,undefined,6,s.frames);
  await resumed.step();
  assert.equal(calls,1);
  assert.equal(resumed.game.s.usage.calls,3);
  assert.ok(resumed.error);
  s.close();resumed.close();
});

test("真实适配器接收模型顶层 intent，合法归一后的判断能够保留，完整协议仍判不通过",async t=>{
  let raw="";
  const mock=mockProvider(t,p=>{
    const {assessment,...decision}=full(p);
    raw=JSON.stringify({...decision,intent:assessment.intent});
    return response(raw);
  });
  const s=scene("speak");
  await s.step();
  assert.equal(mock.mock.callCount(),1);
  const audit=s.game.s.audits.at(-1)!;
  assert.equal(audit.response?.assessment?.intent,"继续核对");
  assert.equal(audit.error,undefined);
  assert.equal((await verifyAction(audit.packet,response(raw))).status,"blocked");
  s.close();
});
