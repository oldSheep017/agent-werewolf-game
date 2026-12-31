import { actionKinds, type ActionKind, type ActionMatrix } from "./action-admission";

export const causes = {
  format:"格式与字段", rule:"规则与目标", transport:"超时与网络", other:"其他",
};
export type Cause = keyof typeof causes;
export const causeKeys = Object.keys(causes) as Cause[];
export const emptyCounts = () => ({
  requests:0, first:0, firstPass:0, retried:0, recovered:0, recoveredByRepair:0,
  failures:0, format:0, rule:0, transport:0, other:0,
  strict:0, compatible:0, blocked:0, unavailable:0, probes:0, repairs:0,
  automatic:0, resume:0, inferred:0, unmatched:0,
});
export type QualityCounts = ReturnType<typeof emptyCounts>;
export type QualityRow = QualityCounts & {model:string; kind:ActionKind};
export type QualitySnapshot = {
  updated:string;
  history:QualityRow[];
  protocol:QualityRow[];
  admissions:{model:string; actions:ActionMatrix}[];
  sources:{games:number; unreadable:number; skipped:number; duplicates:number;
    unreadableTraces:number; incompleteProbes:number; admissionsUnavailable:boolean};
};

export function sumCounts(rows:QualityCounts[]) {
  const total = emptyCounts();
  for (const key of Object.keys(total) as (keyof QualityCounts)[])
    for (const row of rows) total[key] += row[key];
  return total;
}

// These are review thresholds, independent of the model pool's formal gate.
export const thresholds = {first:20, firstRate:0.9, retries:5, recoveryRate:0.8};
export function qualityWarnings(data:QualitySnapshot, rows:QualityRow[], model:string, kind:string) {
  const entries = new Map<string,{model:string;kind:ActionKind;level:"blocked"|"review";reasons:string[]}>();
  function add(m:string,k:ActionKind,reason:string,blocked=false) {
    const key = JSON.stringify([m,k]);
    if (!entries.has(key)) entries.set(key,{model:m,kind:k,level:blocked?"blocked":"review",reasons:[]});
    entries.get(key)!.reasons.push(reason);
  }
  for (const item of data.admissions) {
    if (model && item.model!==model) continue;
    for (const k of actionKinds)
      if ((!kind || kind===k) && item.actions[k]==="blocked") add(item.model,k,"正式准入已拒绝",true);
  }
  for (const r of rows) {
    if (r.first>=thresholds.first && r.firstPass/r.first<thresholds.firstRate)
      add(r.model,r.kind,`首次成功 ${r.firstPass}/${r.first}`);
    if (r.retried>=thresholds.retries && r.recovered/r.retried<thresholds.recoveryRate)
      add(r.model,r.kind,`重试恢复 ${r.recovered}/${r.retried}`);
    if (r.blocked) add(r.model,r.kind,`完整协议拒绝 ${r.blocked} 次`);
  }
  return [...entries.values()].sort((a,b)=>Number(b.level==="blocked")-Number(a.level==="blocked") ||
    b.reasons.length-a.reasons.length || a.model.localeCompare(b.model));
}

export function qualityView(data:QualitySnapshot, source:"protocol"|"history", model="", kind="") {
  const rows = data[source].filter(r=>(!model || r.model===model) && (!kind || r.kind===kind));
  const totals = sumCounts(rows);
  const warnings = qualityWarnings(data,rows,model,kind);
  const models = [...new Set([...data.history,...data.protocol,...data.admissions].map(r=>r.model))].sort();
  const actions = actionKinds.filter(k=>!kind || k===kind).map(k=>({
    kind:k,...sumCounts(rows.filter(r=>r.kind===k)),
  })).sort((a,b)=>b.failures-a.failures || b.requests-a.requests);
  const byModel = models.filter(m=>!model || m===model).map(m=>({
    model:m, ...sumCounts(rows.filter(r=>r.model===m)),
    actions:data.admissions.find(a=>a.model===m)?.actions,
    warnings:warnings.filter(w=>w.model===m),
  })).filter(m=>m.requests || m.warnings.length || model===m.model)
    .sort((a,b)=>b.failures-a.failures || b.requests-a.requests);
  return {totals,models,actions,byModel,warnings};
}
