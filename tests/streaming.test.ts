import { test } from "node:test";
import assert from "node:assert/strict";
import { render } from "../scripts/generate-music";
import { existsSync, readFileSync } from "node:fs";
import { speechText, readCompletion } from "../server/streaming";
import { Session } from "../server/session";
import type { Action } from "../server/engine";
import type { Provider } from "../server/provider";
function sse(content: string, complete = true) {
  const messages = [
    {choices:[{delta:{reasoning_content:"private reasoning sentinel"}}]},
    ...Array.from(content).map(c=>({choices:[{delta:{content:c}}]})),
    {choices:[{delta:{},finish_reason:"stop"}],usage:{prompt_tokens:12,completion_tokens:34}},
  ];
  const bytes=new TextEncoder().encode(messages.map(x=>`data: ${JSON.stringify(x)}\r\n\r\n`).join("")+(complete?"data: [DONE]\r\n\r\n":""));
  return new Response(new ReadableStream({start(controller){for(let i=0;i<bytes.length;i+=7)controller.enqueue(bytes.slice(i,i+7));controller.close();}}),{headers:{"Content-Type":"text/event-stream"}});
}
test("partial JSON speech extraction never emits nested text, summary, assessment or incomplete escapes",()=>{
  const text='你好，怀疑“谁”？\n反斜线\\与月亮🌙';
  const source=JSON.stringify({assessment:{text:"nested secret",suspects:[]},strategySummary:'secret \\"text\\": leak',text,type:"speak"});
  for(let i=0;i<=source.length;i++){const partial=speechText(source.slice(0,i));assert.ok(text.startsWith(partial));assert.ok(!partial.includes("secret"));}
  assert.equal(speechText(source),text);
  assert.equal(speechText('{"text":"\\u4f60\\u59'),"你");
  assert.equal(speechText('{"text":"first","text":"second"}'),"");
  assert.equal(speechText('{"strategySummary":"text: private"}'),"");
});
test("SSE decodes Chinese across byte boundaries, ignores reasoning and preserves final token usage",async()=>{
  const content=JSON.stringify({type:"speak",text:"我怀疑二号，但证据不足🌙。",strategySummary:"private summary",assessment:{intent:"private plan"}});
  const parts:string[]=[];const result=await readCompletion(sse(content),x=>parts.push(x));
  assert.ok(parts.length>3);assert.equal(parts.at(-1),"我怀疑二号，但证据不足🌙。");
  assert.ok(parts.every(p=>!p.includes("private")));assert.equal(result.choices![0].message!.content,content);
  assert.deepEqual(result.usage,{prompt_tokens:12,completion_tokens:34});
});
test("an interrupted SSE is rejected even if its partial JSON looks complete",async()=>{
  await assert.rejects(readCompletion(sse('{"text":"完整的句子"}',false)),/中断/);
});
test("non-streaming compatible endpoints return their actual whole response without fake chunks",async()=>{
  const parts:string[]=[];const body={choices:[{message:{content:'{"text":"一次性返回"}'}}]};
  await readCompletion(new Response(JSON.stringify(body),{headers:{"Content-Type":"application/json"}}),x=>parts.push(x));
  assert.deepEqual(parts,["一次性返回"]);
});
test("pause holds the validated result, drafts never persist, replay never sees live text and late callbacks expire",async()=>{
  let emit!:(s:string)=>void, release!:(a:Action)=>void, ready!:()=>void;
  const started=new Promise<void>(r=>ready=r);
  const provider:Provider=async (_p,_s,_c,_a,onText)=>{emit=onText!;ready();return{action:await new Promise<Action>(r=>release=r),elapsedMs:1};};
  const session=new Session("demo",{rounds:8,calls:120},provider);
  session.game.begin();session.game.s.stage="day";session.game.s.tasks=[{kind:"speak",playerId:"p1"}];session.commit();
  const step=session.step();await started;emit("正在生成");
  assert.equal(session.inspect().speechDraft!.text,"正在生成");
  assert.equal(session.inspect(true,session.frames.length-1).speechDraft,null);
  assert.ok(!JSON.stringify(session.frames).includes("正在生成"));
  session.pause();emit("请求仍在完成");
  release({type:"speak",text:"已校验发言",strategySummary:"简短依据"});await step;
  assert.equal(session.pending?.text,"已校验发言");assert.equal(session.speechDraft(),null);
  assert.ok(!session.game.s.events.some(e=>e.type==="speech"));
  emit("late stale response");assert.equal(session.speechDraft(),null);
  await session.step();assert.ok(session.game.s.events.some(e=>e.text==="已校验发言"));
  session.close();emit("closed stale response");assert.equal(session.speechDraft(true),null);
});
test("wolf private streaming stays out of public views and closing a session clears it",async()=>{
  let emit!:(s:string)=>void,release!:()=>void,ready!:()=>void;
  const started=new Promise<void>(r=>ready=r);
  const provider:Provider=async (p,_s,_c,_a,onText)=>{emit=onText!;ready();await new Promise<void>(r=>release=r);return{action:{type:p.task.type,text:"今晚的私聊",strategySummary:"依据"},elapsedMs:1};};
  const s=new Session("demo",{rounds:8,calls:120},provider);await s.step();const pending=s.step();await started;emit("private-wolf-sentinel");
  assert.equal(s.speechDraft(),null);assert.equal(s.inspect().speechDraft,null);assert.equal(s.speechDraft(true)?.text,"private-wolf-sentinel");
  s.close();release();await pending;assert.equal(s.speechDraft(true),null);
  assert.equal(new Session().speechDraft(true),null);
});
test("source PCM loops are clean and the published FLAC tracks exist",()=>{
  const files=["day-woodland","night-moonlight"].map(n=>{
    const file=`assets/audio-wav/${n}-v1.wav`;
    return existsSync(file) ? readFileSync(file) : render(n==="night-moonlight");
  });
  assert.notDeepEqual(files[0],files[1]);
  for(const b of files){assert.equal(b.toString("ascii",0,4),"RIFF");assert.equal(b.toString("ascii",8,12),"WAVE");assert.equal(b.readUInt16LE(22),1);assert.equal(b.readUInt32LE(24),22050);
    let peak=0,energy=0;for(let i=44;i<b.length;i+=2){const x=b.readInt16LE(i);peak=Math.max(peak,Math.abs(x));energy+=x*x;}
    assert.ok(peak<32000);assert.ok(energy/(b.length/2)>10000);
    assert.ok(Math.abs(b.readInt16LE(44)-b.readInt16LE(b.length-2))<500,"loop boundary should not click");
  }
  for(const n of ["day-discussion-sampled-v2","night-moonlight-v1"]){
    const flac=readFileSync(`client/public/audio/${n}.flac`);
    assert.equal(flac.toString("ascii",0,4),"fLaC");
    assert.ok(flac.length>100_000,"compressed track should not be empty");
  }
});

test("actual HTTP adapter asks for SSE and emits speech before the full action resolves",async()=>{
  const {createServer}=await import("node:http");
  const {modelProvider}=await import("../server/provider");
  const {Game}=await import("../server/engine");
  const keys=["MODEL_PROVIDER","MODEL_BASE_URL","MODEL_ID","MODEL_API_KEY"] as const;
  const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  const server=createServer(async(req,res)=>{
    let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.stream,true);
    const packet=JSON.parse(body.messages[1].content);
    const content=JSON.stringify({type:packet.task.type,text:"我认为仍需核对证据。",strategySummary:"private strategy",assessment:{suspects:[],trusted:[],intent:"private intent"}});
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    for(const part of [content.slice(0,20),content.slice(20,40),content.slice(40)])res.write(`data: ${JSON.stringify({choices:[{delta:{content:part}}]})}\n\n`);
    res.end(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:"stop"}],usage:{prompt_tokens:7,completion_tokens:9}})}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
  try {
    process.env.MODEL_PROVIDER="generic";process.env.MODEL_BASE_URL=`http://127.0.0.1:${(server.address() as {port:number}).port}/v1`;process.env.MODEL_ID="local-stream-mock";process.env.MODEL_API_KEY="fake-test-only";
    const g=new Game();g.begin();const parts:string[]=[];let resolved=false;
    const reply=await modelProvider(g.packet(),new AbortController().signal,undefined,undefined,text=>{assert.equal(resolved,false);parts.push(text);});resolved=true;
    g.validate(reply.action);assert.equal(reply.outputError,undefined);assert.equal(parts.at(-1),"我认为仍需核对证据。");assert.ok(parts.every(p=>!p.includes("private")));assert.equal(reply.inputTokens,7);assert.equal(reply.outputTokens,9);
  } finally {for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}await new Promise<void>(r=>server.close(()=>r()));}
});
