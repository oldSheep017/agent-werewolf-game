import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../server/session";
import { defaultPace, letterDelay, parsePace } from "../shared/pace";
import { SpeechClock } from "../server/speech-clock";

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean) {
  for (let i = 0; i < 150; i++) {
    if (check()) return;
    await wait(10);
  }
  throw new Error("字幕超时");
}
function speaking() {
  const calls: string[] = [];
  const session = new Session("model",undefined,async (p,_signal,_c,_a,onText) => {
    calls.push(p.player.id);
    onText?.("先听");
    onText?.("先听我说。");
    return {action:{type:"speak",text:"先听我说。",strategySummary:"提问"},elapsedMs:1};
  });
  session.pace = {...defaultPace, captionSpeed:3, actionMs:0,holdMs:250};
  session.game.s.stage = "day";
  session.game.s.round = 1;
  session.game.s.tasks = ["p1","p2"].map(playerId => ({playerId,kind:"speak"}));
  session.commit();
  return {session,calls};
}
test("字幕以实际时间计速，标点自然停顿，兼容旧客户端", () => {
  assert.equal(letterDelay("字",1),125);
  assert.equal(letterDelay("字",.5),250);
  assert.ok(letterDelay("。",1)>letterDelay("，",1) && letterDelay("，",1)>125);
  assert.deepEqual(parsePace(defaultPace),defaultPace);
  for (const captionSpeed of [-1,NaN,10,"1"]) assert.throws(()=>parsePace({...defaultPace,captionSpeed}));
});
test("连续返回的整段文字依序出字，最后一个字之后才停留、换人", async t => {
  const {session,calls} = speaking();
  t.after(()=>session.close());
  const seen: string[] = [];
  session.onDraftChange = () => {
    const draft=session.speechDraft();
    if (draft && !draft.eventId) seen.push(draft.text);
  };
  session.run();
  assert.deepEqual(seen,[]);
  await until(()=>seen.length > 0);
  assert.ok(!("emotion" in session.speechDraft()!));
  assert.deepEqual(Object.keys(session.speechDraft(true)!.emotion!).sort(),["intensity","mood"]);
  assert.equal(session.game.s.events.some(e=>e.type==="speech"),false);
  await until(()=>!!session.speechDraft()?.eventId);
  assert.deepEqual(seen,["先","先听","先听我","先听我说","先听我说。"]);
  assert.equal(session.game.s.events.filter(e=>e.type==="speech").length,1);
  await wait(100);
  assert.deepEqual(calls,["p1"]);
  assert.equal(session.speechDraft()?.text,"先听我说。");
  await until(()=>calls.length===2);
  assert.equal(session.speechDraft()?.playerId,"p2");
});
test("字幕暂停保留进度，继续时复用已验证发言",async t=>{
  const {session,calls} = speaking();
  t.after(()=>session.close());
  session.run();
  await until(()=>session.speechDraft()?.text==="先听");
  session.pause();
  await until(()=>!!session.pending);
  await wait(100);
  assert.equal(session.speechDraft()?.text,"先听");
  session.run();
  await until(()=>!!session.speechDraft()?.eventId);
  assert.deepEqual(calls,["p1"]);
  assert.equal(session.speechDraft()?.text,"先听我说。");
});
test("发言中切换即时显示，不拆分表情字符，不再发出旧片段",async()=>{
  let speed=1;
  const seen:string[]=[];
  const clock=new SpeechClock(()=>speed,text=>seen.push(text));
  clock.update("😄你好");
  assert.deepEqual(seen,["😄"]);
  speed=0;
  await clock.finish("😄你好啊");
  clock.stop();
  clock.update("迟到的内容");
  assert.deepEqual(seen,["😄","😄你好啊"]);
});

test("现场配音只使用经校验的完整台词，暂停续播不重生成，等播完再落盘",async t=>{
  const {session,calls}=speaking();
  t.after(()=>session.close());
  session.pace.voice=true;
  let generated=0;
  session.narrate=async(person,text)=>{
    generated++;
    assert.equal(person,session.game.s.players[0].personaId);
    assert.equal(text,"先听我说。");
    return {id:"a".repeat(64),seconds:3};
  };
  session.run();
  await until(()=>!!session.speechDraft()?.audio);
  const cue=session.speechDraft()!.audio!.cue;
  session.pause();
  await until(()=>!!session.pending);
  assert.equal(session.speechDraft()!.audio!.paused,true);
  session.run();
  await until(()=>session.speechDraft()?.audio?.paused===false);
  session.finishVoice(cue);
  assert.ok(!session.game.s.events.some(e=>e.type==="speech"));
  session.finishVoice(session.speechDraft()!.audio!.cue);
  await until(()=>!!session.speechDraft()?.eventId);
  assert.equal(calls.length,1);
  assert.equal(generated,1);
  assert.equal(session.game.s.events.filter(e=>e.type==="speech").length,1);
  assert.doesNotMatch(JSON.stringify(session.frames),/aaaaaa{30}/);
});
test("配音平台故障保留字幕及原决策，不额外请求推理模型",async t=>{
  const {session,calls}=speaking();
  t.after(()=>session.close());
  session.pace.voice=true;
  session.narrate=async()=>{throw new Error("连接超时");};
  await session.step();
  assert.equal(calls.length,1);
  assert.equal(session.error,null);
  assert.equal(session.game.s.events.at(-1)?.text,"先听我说。");
});
