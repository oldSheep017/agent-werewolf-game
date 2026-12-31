import { lstatSync, readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { actionKinds, type ActionKind, type AdmissionStatus } from "../shared/action-admission";
import { emptyCounts, sumCounts, type Cause, type QualityRow, type QualitySnapshot } from "../shared/model-quality";
import { ActionStore } from "./action-capture";
import { archives, readProbes } from "./action-history";
import { ModelCatalog } from "./catalog";
import type { Audit, State } from "./engine";
import { actionQuality } from "../scripts/action-quality";

type Attempt = {
  origin?:Audit["origin"]; pass:boolean|null; cause:Cause;
  status?:AdmissionStatus|null; repair?:boolean;
};
const safeModel = (value:unknown):value is string =>
  typeof value==="string" && /^[\p{L}\p{N}._:/@+-]{1,200}$/u.test(value) && !value.includes("://") && !/^sk-/i.test(value);

function historyCause(a:Audit):Cause {
  const message = typeof a.error==="string" ? a.error : "";
  if (a.transportFailure || /超时|网络|HTTP|连接|流式响应中断/.test(message)) return "transport";
  if (/^(目标非法|不能使用解药|毒药目标|必须选择不用|认知规范|同一快照|不得自投|不用药时)/.test(message)) return "rule";
  if (/JSON|字段|策略摘要|行动类型|发言|assessment|输出达到|格式|行动必须|独白/.test(message)) return "format";
  return "other";
}
function replayCause(reason:string):Cause {
  if (["timeout","connection","http","interrupted"].includes(reason)) return "transport";
  if (["self-vote","wrong-role","illegal-action"].includes(reason)) return "rule";
  if (["cancelled","sensitive","overflow","oversize"].includes(reason)) return "other";
  return "format";
}

// A chain belongs to one seat at one event offset. Never count a retry as a
// new first attempt. Unmatched chains still contribute to attempt diagnostics.
function chain(model:string,kind:ActionKind,steps:Attempt[]):QualityRow {
  const r = {model,kind,...emptyCounts()};
  for (const s of steps) {
    r.requests++;
    if (!s.origin) r.inferred++;
    if (s.origin==="automatic") r.automatic++;
    if (s.origin==="resume") r.resume++;
    if (s.status) r[s.status]++;
    if (s.repair) r.repairs++;
    if (s.pass===null) r.unavailable++;
    if (s.pass===false) { r.failures++; r[s.cause]++; }
  }
  const [first,...later] = steps;
  if ((first.origin && first.origin!=="initial") || later.some(s=>s.origin==="initial") ||
      steps.slice(0,-1).some(s=>s.pass===true && s.status===undefined)) {
    r.unmatched++;
    return r;
  }
  if (first.pass!==null && !first.repair) {
    r.first++;
    if (first.pass) r.firstPass++;
  }
  if (first.pass===false && later.length && later.some(s=>s.pass!==null)) {
    r.retried++;
    if (later.some(s=>s.pass)) {
      r.recovered++;
      if (!later.some(s=>s.pass && !s.repair)) r.recoveredByRepair++;
    }
  }
  return r;
}

function merge(rows:QualityRow[]) {
  const groups = new Map<string,QualityRow[]>();
  for (const r of rows) {
    const key = JSON.stringify([r.model,r.kind]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(r);
  }
  return [...groups.values()].map(items=>({model:items[0].model,kind:items[0].kind,...sumCounts(items)}));
}

class Decisions {
  private groups = new Map<string,{model:string;kind:ActionKind;steps:Attempt[]}>();
  add(game:string, at:number, seat:string, model:string, kind:ActionKind, step:Attempt) {
    const key=JSON.stringify([game,at,seat,model,kind]);
    if (!this.groups.has(key)) this.groups.set(key,{model,kind,steps:[]});
    this.groups.get(key)!.steps.push(step);
  }
  rows() {
    return merge([...this.groups.values()].map(g=>chain(g.model,g.kind,g.steps)));
  }
}

function readHistory(file:string) {
  const state:State = JSON.parse(readFileSync(file,"utf8")).frames?.at(-1);
  if (!state?.id || !Array.isArray(state.audits)) throw Error("archive");
  if (state.mode!=="model") return;
  const decisions=new Decisions();
  let skipped=0;
  for (const a of state.audits) {
    const model = a?.modelId || a?.packet?.player?.modelId;
    if (!a || !safeModel(model) || !actionKinds.includes(a.kind) || !a.playerId ||
        !Number.isSafeInteger(a.atEvent) || a.atEvent<0 || a.context?.blocked ||
        (a.origin && !["initial","automatic","resume"].includes(a.origin))) {
      skipped++;
      continue;
    }
    decisions.add(state.id,a.atEvent,a.playerId,model,a.kind,{
      origin:a.origin,pass:!!a.response,cause:historyCause(a),
    });
  }
  return {id:state.id,rows:decisions.rows(),skipped};
}

// Cache only aggregate counts. Do not persist private packets, labels, error
// text, per-seat data or decrypted captures in the observatory.
export function createQualityReader(root:string, env:()=>NodeJS.ProcessEnv = ()=>process.env) {
  const cache=new Map<string,{stamp:string;data:ReturnType<typeof readHistory>}>();
  async function snapshot():Promise<QualitySnapshot> {
    const sources={games:0,unreadable:0,skipped:0,duplicates:0,unreadableTraces:0,incompleteProbes:0,admissionsUnavailable:false};
    const history:QualityRow[]=[], protocol:QualityRow[]=[];
    const files=new Set(archives(root)), seen=new Set<string>();
    for (const key of cache.keys()) if (!files.has(key)) cache.delete(key);
    for (const file of files) {
      try {
        const stat=lstatSync(file);
        if (!stat.isFile()) throw Error("archive");
        const stamp=[stat.ino,stat.mtimeMs,stat.ctimeMs,stat.size].join("-");
        if (cache.get(file)?.stamp!==stamp) {
          cache.set(file,{stamp,data:readHistory(file)});
          await setImmediate();
        }
        const item=cache.get(file)!.data;
        if (!item) continue;
        if (seen.has(item.id)) { sources.duplicates++; continue; }
        seen.add(item.id);
        if (item.rows.length) sources.games++;
        sources.skipped+=item.skipped;
        history.push(...item.rows);
      } catch { sources.unreadable++; }
    }
    try {
      const traces=await actionQuality(new ActionStore(root));
      sources.unreadableTraces=traces.unreadable;
      const decisions=new Decisions();
      for (const r of traces.samples.sort((a,b)=>a.request-b.request)) {
        if (!safeModel(r.model) || !actionKinds.includes(r.kind)) {sources.unreadableTraces++;continue;}
        decisions.add(r.game,r.atEvent,r.seat,r.model,r.kind,{
          origin:r.origin,pass:r.pass,status:r.status,repair:r.format!=="full",cause:replayCause(r.reason),
        });
      }
      protocol.push(...decisions.rows());
    } catch { sources.unreadableTraces++; }
    // Legacy standalone probes have no link to a first attempt or a recovery.
    const probes=await readProbes(root).catch(()=>({rawResults:[],incomplete:1}));
    sources.incompleteProbes=probes.incomplete;
    for (const p of probes.rawResults) {
      if (!safeModel(p.model)) {sources.incompleteProbes++; continue;}
      const r={...emptyCounts(),model:p.model as string,kind:p.kind,probes:1,requests:1};
      r[p.status]++;
      if (!p.pass) { r.failures++; r[replayCause(p.reason)]++; }
      protocol.push(r);
    }
    let admissions:QualitySnapshot["admissions"]=[];
    try {
      admissions=new ModelCatalog(root).qualityAdmissions(env()).filter(r=>safeModel(r.model));
    } catch { sources.admissionsUnavailable=true; }
    return {updated:new Date().toISOString(),sources,history:merge(history),protocol:merge(protocol),admissions};
  }
  let pending:Promise<QualitySnapshot>|undefined;
  return () => pending ??= snapshot().finally(()=>{ pending=undefined; });
}
