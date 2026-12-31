import { acquireExecutionLock } from "../server/execution-lock";
import { durableWrite } from "../server/durable-file";
import { BatchBudget, batchPolicy, budgetPolicy, budgetMessage, budgetPrice, restoreLedger } from "../server/request-budget";
import { ActionStore } from "../server/action-capture";
// Run from the project root. Only --run makes paid requests. Reuse the same batch on restart.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ModelCatalog } from "../server/catalog";
import { CharacterBook } from "../server/characters";
import { createCharacterEngine, openingMemories } from "../server/werewolf-characters";
import { actionLabels, actionKinds, summarizeAdmission } from "../shared/action-admission";
import { defaultAI } from "../shared/ai-settings";
import { profile } from "./p0-stability-report";
import { Session } from "../server/session";
import type { State } from "../server/engine";
import { modelProvider } from "../server/provider";
import { ballotCheckpoint } from "./ballot-checkpoint";
import { BatchTimeouts } from "./p01-timeouts";
import { validateArchive } from "../server/recovery";
import { openObservatory, summarize } from "../server/observatory";
import { battleSeats } from "../server/competition";

const args = process.argv.slice(2);
const live = args[0] === "--run";
if (live) args.shift();
const release = args[0]==="--release";
if(release)args.shift();
const retryVote = live && release && args[0] === "--retry-vote";
if (retryVote) args.shift();
if ((release || args.length) && (args.length !== 2 || args[0] !== "--batch" || !/^[a-z0-9-]{1,32}$/.test(args[1])))
  throw Error("用法：scripts/p01-six.ts [--run] [--release [--retry-vote]] [--batch 批次名]");
const dir = "data", output = join(dir, args.length ? (release ? "p0-stability-" : "p01-six-") + args[1] : "p01-six");
if (existsSync(".env")) process.loadEnvFile(".env");
const catalog = new ModelCatalog(dir), book = new CharacterBook(dir);
const people = createCharacterEngine(dir, book);
const connections = catalog.info().connections;
const pool = connections.filter(c => c.enabled).map(c => c.agent);
const lineup = [
  ["p1","deepseek-v41"], ["p2","qwen-38"], ["p6","glm"],
  ["p7","kimi"], ["p8","deepseek-v32"], ["p12","glm-52"],
];
const seats: { person: string; model: string }[] = [];
const limits = {rounds: 8, calls: 60, winRule: "parity" as const};

function save(file: string, value: unknown) {
  durableWrite(file,JSON.stringify(value));
}
function plans() {
  const db = openObservatory(dir);
  try {
    return db.levels().filter(l => l.focus.length && seats.some(s => s.model === l.model))
      .map(({model,focus}) => ({model,focus}));
  } finally {db.close();}
}
function report(frames:State[], elapsedMs:number) {
  const state = frames.at(-1)!;
  const stats = summarize(state,frames);
  return {
    id:state.id, result:state.result, rounds:state.round, elapsedMs, usage:stats.usage,
    cost:stats.cost, speeches:stats.speeches, awareness:stats.awareness,
    seats:state.players.map(p=>({seat:p.seat,name:p.name,role:p.role,model:p.agent?.modelId})),
    performance:battleSeats(state),
    events:state.events.filter(e=>e.audience==="public").map(({id,round,type,playerId,text})=>
      ({id,round,type,playerId,text})),
  };
}

function printReview(performance: ReturnType<typeof battleSeats>) {
  const reviewed = performance.reduce((n,x)=>n+(x.reviewedHits??0),0);
  if (!reviewed) return;
  const flagged = performance.reduce((n,x)=>n+(x.flaggedHits??0),0);
  console.log("好人投狼命中票中，依据待复核", flagged, "/", reviewed);
}

async function main() {
  const unavailable: string[] = [];
  for (const [person, id] of lineup) {
    const connection = connections.find(c => c.agent.id === id);
    const model = connection?.agent.modelId;
    if (!model) throw Error("固定阵容缺少模型 " + id + "，请检查模型池与连接配置。");
    seats.push({ person, model });
    const {blocked} = summarizeAdmission(connection.actionAdmissions);
    if (blocked.length) {
      unavailable.push(model + " " + blocked.map(k => actionLabels[k]).join("、") + "协议未通过，已隔离。" +
        (id === "glm" && blocked.includes("vote") ? "可用 npm run verify:vote 离线核查投票。" : ""));
    } else if (!connection.enabled) unavailable.push(model + " 未启用，请检查模型池。");
  }
  if (!live) console.log("离线预检，不请求模型。");
  if (live && unavailable.length) throw Error(unavailable.join("\n") + " 本次没有请求模型。");
  console.log("批次路径",output);
  console.table(seats.map(s => {
    const matrix = connections.find(c => c.agent.modelId === s.model)!.actionAdmissions;
    const {tested,blocked} = summarizeAdmission(matrix);
    return { name: book.read().people.find(p => p.id === s.person)?.name, model: s.model,
      已验证: tested + "/" + actionKinds.length, 拒绝准入: blocked.map(k => actionLabels[k]).join("、") || "无" };
  }));
  if(live && !retryVote) mkdirSync(output,{recursive:true,mode:0o700});
  // Read every game before the first paid request, so a resumed first game
  // cannot hide spending already present in a later archive.
  const configured = batchPolicy();
  const metadata = join(output,"request-budget.json");
  const policy = existsSync(metadata) ? JSON.parse(readFileSync(metadata,"utf8")) : configured;
  const batch = new BatchBudget(policy);
  if (live && JSON.stringify(policy)!==JSON.stringify(configured))
    throw Error("批次预算已锁定，环境配置与原批次不一致；请先人工核对费用");
  const seen = new Set<string>();
  let finishedCount=0;
  for (let i=1;i<=3;i++) {
    const file=join(output,"game-"+i+".json");
    if (!existsSync(file)) continue;
    const saved=JSON.parse(readFileSync(file,"utf8"));
    const frames:State[]=saved.frames;
    const last=frames?.at(-1);
    if (!last || last.mode!=="model" || seen.has(last.id) || last.players.length!==6 ||
      last.players.some((p,j)=>p.personaId!==seats[j].person || p.agent?.modelId!==seats[j].model))
      throw Error("批次存档缺失、重复或阵容不匹配，已停止");
    if (release && (saved.stability?.profile!==profile || !Number.isSafeInteger(saved.stability.resumes) || saved.stability.resumes<0))
      throw Error("历史验收批次配置不匹配，已停止");
    if (last.result) {
      if (last.stage!=="finished" || !["good","wolves","draw"].includes(last.result) ||
        frames.some(f=>f?.id!==last.id||!Array.isArray(f.players)||!Array.isArray(f.events)))
        throw Error("已结束批次存档不完整或中止，已停止");
      finishedCount++;
    } else validateArchive(frames,last.id);
    seen.add(last.id);
    batch.attach(last.id,restoreLedger(last,budgetPolicy(last.limits.calls)));
  }
  if (live && finishedCount<3 && (policy.costMicros!==undefined || budgetPolicy(limits.calls).costMicros!==undefined)
    && seats.some(s=>!budgetPrice(pool.find(p=>p.modelId===s.model))))
    throw Error("费用保护：阵容存在未核价模型，整个批次禁止请求");
  if (live && !existsSync(metadata)) save(metadata,configured);
  const batchUsage=()=> {
    const {cost,unpriced,...other}=batch.summary();
    return {...other,unpriced,estimatedCny:unpriced?"未完整核价":cost/1e6};
  };
  console.log("批次请求预算",batchUsage(),"上限",policy);
  if (finishedCount<3 && batch.stop(1)) {
    const message=budgetMessage(batch.stop(1)!);
    if (live) throw Error(message);
    console.warn(message);
  }
  const completed = [];
  const timeouts = new BatchTimeouts();
  const captures = new ActionStore(dir);
  const request = release ? modelProvider : timeouts.wrap(modelProvider);
  const deadline = (id?:string|null,configured?:number) =>
    release ? defaultAI.timeoutMs : timeouts.deadline(id,configured);
  if (release && live) console.log("P0 上线验收，单次时限",defaultAI.timeoutMs/1000,"秒，按产品默认策略重试。每次请求均可能计费。");
  else if (live) console.log("本批次单次请求默认上限 90 秒，出现过超时的模型上限 120 秒，有剩余额度时同一行动因临时连接故障最多自动重试一次，重试计入请求数，可能产生费用。");
  let retryPending = retryVote;
  for (let i=1;i<=3;i++) {
    const path = join(output, "game-"+i+".json");
    const saved = existsSync(path) ? JSON.parse(readFileSync(path,"utf8")) : undefined;
    if(release && saved && (saved.stability?.profile!==profile || !Number.isSafeInteger(saved.stability.resumes) || saved.stability.resumes<0))
      throw Error("验收批次配置不匹配，已停止");
    const frames: State[] | undefined = saved?.frames;
    const last = frames?.at(-1);
    if (existsSync(path) && (!last || last.mode !== "model" || last.players.length!==6 ||
        last.players.some((p,j)=>p.personaId!==seats[j].person || p.agent?.modelId!==seats[j].model)))
      throw Error("批次配置不匹配，已停止");
    if (last?.result) {
      if (last.result === "aborted") throw Error("对局已中止，未计为完赛");
      console.log("第",i,"局",last.id.slice(0,6),"已完成",last.result,"跳过请求");
      timeouts.observe(last.audits);
      const row = report(frames!,saved.elapsedMs);
      printReview(row.performance);
      if (live) completed.push(row);
      continue;
    }
    if (retryPending && !last) throw Error("没有待补的续跑选票，未开始新对局。");
    if (last) {
      validateArchive(frames!,last.id);
      timeouts.observe(last.audits);
      const ballot = ballotCheckpoint(last);
      const next = ballot ? ballot.missing[0] : last.tasks[0];
      if (ballot) console.log("已保存选票",ballot.sealed,"张，待补",ballot.missing.length,"张");
      const player = last.players.find(p=>p.id===next?.playerId);
      console.log("第",i,"局",last.id.slice(0,6),"断点",next?.kind ?? "结算",
        "累计请求",last.usage.calls,"已采纳",last.audits.filter(a=>a.response).length);
      if (player) console.log("当前席位",player.id,player.name,player.agent?.modelId,
        "超时上限",deadline(player.agent?.modelId,last.limits.ai?.timeoutMs)/1000,"秒");
      for (const f of ballot?.failures ?? []) {
        console.log(f.playerId, "无效选票", f.invalid, "次，其中自投", f.selfVotes, "次，JSON 无效", f.malformed, "次。");
      }
      const failedResume = ballot?.failures.some(f => f.failedResume);
      if (retryPending && !failedResume) throw Error("断点没有续跑失败的选票，未发出请求。");
      if (release && failedResume) {
        const warning = "这张票在续跑时仍未通过，重复运行不会补票。本批次已有人工重试，不能用于无人干预验收。";
        if (live && !retryPending) throw Error(warning + " 如需继续复盘，请在 --release 后显式加 --retry-vote，可能计费。");
        if (!live) console.warn(warning);
        retryPending = false;
      }
    } else if (!live) console.log("第",i,"局","未开始");
    if (!live) continue;
    const stability=release ? {profile,resumes:saved ? saved.stability.resumes+1 : 0} : undefined;
    const started = performance.now();
    let elapsedMs = saved?.elapsedMs ?? 0;
    const persist = (session:Session) => {
      if (!session.game.s.usage.calls) return;
      elapsedMs = (saved?.elapsedMs ?? 0) + Math.round(performance.now() - started);
      save(path,{schemaVersion:1,elapsedMs,frames:session.frames,stability});
    };
    const session = new Session("model",limits,request,persist,pool,6,frames,
      "standard",book.read().people,seats,s=>openingMemories(people,s),frames ? undefined : plans());
    session.enableRequestBudget(budgetPolicy(session.game.s.limits.calls),batch);
    session.captureStore = captures;
    session.pace = {holdMs:0,actionMs:0,captionSpeed:0,fastNight:true,voice:false,scenes:"off"};
    session.onTransportRetry = a => console.warn("准备自动重试",a.playerId,a.modelId,a.kind,
      a.error,"下次上限",deadline(a.modelId,session.game.s.limits.ai?.timeoutMs)/1000,"秒");
    const state = session.game.s;
    if (session.error && state.requestBudget?.stop) throw Error(session.error);
    console.log("第",i,"局",state.id.slice(0,6));
    while (!state.result) {
      const task = session.game.task();
      const previousAudits = state.audits.length;
      await session.step();
      if (task) console.log("轮次",state.round,task.kind,"累计请求",state.usage.calls,
        "已采纳",state.audits.filter(a=>a.response).length);
      const recent = state.audits.slice(previousAudits);
      if (session.error) {
        if (state.requestBudget?.stop) console.error("费用保护",state.requestBudget.stop,state.requestBudget.lastAnomaly??"",batchUsage());
        for (const a of recent) {
          if (a.response || !a.error) continue;
          const player = state.players.find(p=>p.id===a.playerId);
          console.error("未采纳",a.playerId,player?.name,a.modelId,a.kind,
            "耗时",(a.elapsedMs/1000).toFixed(2),"秒，请求上限",
            (a.timing?.timeoutMs ?? deadline(a.modelId,state.limits.ai?.timeoutMs))/1000,"秒",
            a.error, ...(a.ballotShape ? ["正文类型",a.ballotShape] : []),
            "输出 token",a.outputTokens ?? "未知");
        }
        throw Error(session.error);
      }
      timeouts.observe(recent);
    }
    if (state.result==="aborted") throw Error("对局已中止，未计为完赛");
    const row = report(session.frames,elapsedMs);
    completed.push(row);
    printReview(row.performance);
    if (i < 3) save(join(output,"results.json"),completed);
    console.log(row.result, "发言及遗言", row.speeches,"认知提示",row.awareness.length,
      "输入",row.usage?.inputTokens,"输出",row.usage?.outputTokens);
  }
  if (!live) {
    if (unavailable.length) throw Error(unavailable.join("\n"));
    return;
  }
  save(join(output,"results.json"),completed);
  console.log("三局已完成",join(output,"results.json"));
}
async function lockedMain() {
  if (!live) return main();
  if (!retryVote) mkdirSync(output,{recursive:true,mode:0o700});
  const lock=join(output,".request-budget.lock");
  const lease=acquireExecutionLock(lock);
  try {await main();}
  finally {lease.release();}
}
catalog.run(lockedMain).catch(e=>{console.error("批次停止",e.message);process.exitCode=1;});
