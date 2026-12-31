// Actual subprocess fixture. All requests are in-memory, never a paid provider.
import { join } from "node:path";
import { createArchiveStore } from "../../server/archive-store";
import { durableWrite } from "../../server/durable-file";
import { acquireExecutionLock, gameLockPath } from "../../server/execution-lock";
import { Session } from "../../server/session";
import type { Packet } from "../../server/engine";
const [root,crashAt]=process.argv.slice(2);
const store=createArchiveStore(root,null);
const marker=join(root,"ready.json");
const ballot=crashAt==="partial-vote"||crashAt==="sealed-vote";
const policy={calls:30,tokens:1_500_000,unknown:crashAt==="dispatch"?1:10};
let armed=false,marked=false,offset=0,expected=0;
function mark(s:Session,phase:string,block=false) {
  if(marked)return;
  marked=true;
  durableWrite(marker,JSON.stringify({id:s.game.s.id,phase,offset,expected}));
  if(block) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);
}
function legal(p:Packet) {
  return {type:p.task.type,strategySummary:"离线故障注入",...(p.task.type==="vote"?{targetId:p.task.legalTargets[0]??null}:{text:"我会继续核对公开信息。"})};
}
const session=new Session("model",{rounds:8,calls:30},async(p)=>{
  if(crashAt==="dispatch") {
    mark(session,"dispatch");
    await new Promise(()=>{});
  }
  if(crashAt==="partial-vote"&&p.player.id!=="p1") await new Promise(()=>{});
  return {action:legal(p),elapsedMs:1,inputTokens:200,outputTokens:30};
},s=>{
  const last=s.frames.at(-1)!;
  store.save(last.id,JSON.stringify({schemaVersion:1,frames:s.frames}),{
    createdAt:last.createdAt,mode:last.mode,round:last.round,result:last.result,frameCount:s.frames.length,
  });
  if(!armed)return;
  const saved=last.audits.filter(a=>a.atEvent===offset&&a.response).length;
  if(crashAt==="validated"&&saved===1)mark(s,"validated",true);
  if(crashAt==="partial-vote"&&saved===1)mark(s,"partial-vote");
  if(crashAt==="sealed-vote"&&saved===expected)mark(s,"sealed-vote",true);
},undefined,6);
const lease=acquireExecutionLock(gameLockPath(root,session.game.s.id));
const batchLease=crashAt==="dispatch"?acquireExecutionLock(join(root,".request-budget.lock")):undefined;
session.game.s.stage="day";session.game.s.round=1;
session.game.s.tasks=ballot?session.game.s.players.map(p=>({kind:"vote",playerId:p.id})):
  [{kind:"speak",playerId:"p1"},{kind:"speak",playerId:"p2"}];
session.pace={holdMs:0,actionMs:0,captionSpeed:0,fastNight:true,voice:false,scenes:"off"};
session.commit();session.enableRequestBudget(policy);
offset=session.game.s.events.length;expected=session.game.s.tasks.length;armed=true;
const keepAlive=setInterval(()=>{},1000);
try {await session.step();if(!marked)throw Error("未触发故障注入点");await new Promise(()=>{});}
finally {clearInterval(keepAlive);batchLease?.release();lease.release();}
