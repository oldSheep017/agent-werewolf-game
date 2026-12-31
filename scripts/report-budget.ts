// Offline: reads existing archive summaries only, never calls a provider.
import { readFileSync } from "node:fs";
import { archives } from "../server/action-history";
import { budgetPolicy, budgetSummary, restoreLedger, usageAnomaly } from "../server/request-budget";
import type { State } from "../server/engine";

const seen=new Map<string,State>();
let unreadable=0,duplicates=0;
for (const file of archives("data")) {
  try {
    const s:State=JSON.parse(readFileSync(file,"utf8")).frames?.at(-1);
    if (!s?.id || !Array.isArray(s.audits)) throw Error("archive");
    if (s.mode!=="model") continue;
    const prior=seen.get(s.id);
    if (prior) duplicates++;
    if (!prior || s.usage.calls>prior.usage.calls || (s.usage.calls===prior.usage.calls && !!s.requestBudget)) seen.set(s.id,s);
  } catch { unreadable++; }
}
const rows=[];
let candidates=0,contextSamples=0,legacyUnknown=0;
for (const s of seen.values()) {
  try {
    const ledger=restoreLedger(s,budgetPolicy(s.limits.calls,"game",{}));
    const sum=budgetSummary(ledger);
    rows.push({id:s.id.slice(0,8),calls:sum.calls,known:sum.known,uncertain:sum.uncertain,
      unknown:sum.unknown,tokens:sum.tokens,unpriced:sum.unpriced,costMicros:sum.costMicros});
    legacyUnknown+=sum.unknown;
    for (const a of s.audits) {
      if (!a.context || a.context.blocked) continue;
      contextSamples++;
      if (usageAnomaly(a.inputTokens,a.outputTokens,a.context.estimated,a.context.reserved)) candidates++;
    }
  } catch {unreadable++;}
}
const sum=rows.reduce((a,r)=>({calls:a.calls+r.calls,known:a.known+r.known,uncertain:a.uncertain+r.uncertain}),
  {calls:0,known:0,uncertain:0});
const ordered=rows.map(r=>r.tokens).sort((a,b)=>a-b);
const report={networkRequests:0,games:rows.length,duplicates,unreadable,...sum,
  unknown:legacyUnknown,contextSamples,historicalAnomalyCandidates:candidates,
  maxGameTokens:ordered.at(-1)??0,p95GameTokens:ordered[Math.max(0,Math.ceil(ordered.length*.95)-1)]??0,
  rows};
if (process.argv.slice(2).join(" ")==="--json") console.log(JSON.stringify(report,null,2));
else {
  console.log("P0-S1.6 请求预算历史预检（离线，只读）");
  console.log({...report,rows:undefined});
  console.table([...rows].sort((a,b)=>b.tokens-a.tokens).slice(0,8).map(({costMicros,unpriced,...r})=>({...r,unpriced,estimatedCny:unpriced?"未完整核价":costMicros/1e6})));
  console.log("历史异常候选需人工核对供应商账单；未知预留不是实际费用。未发出任何模型请求。");
}
if (unreadable) process.exitCode=1;
