import { ActionStore } from "../server/action-capture";
import { actionQuality } from "./action-quality";
import { readFileSync } from "node:fs";
import { archives, readProbes, usable } from "../server/action-history";
import { actionKinds, type AdmissionStatus } from "../shared/action-admission";
import type { Kind, State } from "../server/engine";
import { checkActionObject } from "../server/admission";
import { simulateProtocols } from "./action-cases";

const read = (file:string) => JSON.parse(readFileSync(file,"utf8"));
function row() {
  return {
    accepted:0, valid:0, incompatible:0, unavailable:0, unaccepted:0,
    reasons:{} as Record<string,number>,
    raw:{strict:0,compatible:0,blocked:0} as Record<AdmissionStatus,number>,
  };
}
const matrix = () => Object.fromEntries(actionKinds.map(k=>[k,row()])) as Record<Kind,ReturnType<typeof row>>;

// Read-only. No credentials, model provider, network dispatch or admission writes.
export async function offlineMatrix(root:string, modelFilter?:string) {
  const models = new Map<string,ReturnType<typeof matrix>>();
  const total = matrix();
  const seen = new Set<string>();
  const sources = { games:0, empty:0, demos:0, duplicates:0, unreadable:0, incompleteCaptures:0, unknownActions:0 };
  const rawResults = [];
  function rows(model:string, kind:Kind) {
    if (!models.has(model)) models.set(model,matrix());
    return [total[kind],models.get(model)![kind]];
  }
  for (const file of archives(root)) {
    let state:State;
    try {
      state = read(file).frames?.at(-1);
      if (!state?.id || !Array.isArray(state.audits)) throw Error("archive");
    } catch { sources.unreadable++; continue; }
    if (state.mode !== "model") { sources.demos++; continue; }
    if (seen.has(state.id)) { sources.duplicates++; continue; }
    seen.add(state.id);
    if (!state.audits.length) { sources.empty++; continue; }
    let included = false;
    // The final audit ledger is cumulative. Reading every frame would multiply counts.
    for (const a of state.audits) {
      const model = a.modelId || a.packet?.player?.modelId || "未记录模型";
      if (modelFilter && modelFilter !== model) continue;
      if (!actionKinds.includes(a.kind)) { sources.unknownActions++; continue; }
      included = true;
      let reason = "unavailable";
      if (a.response && usable(a.packet,a.kind) && a.packet.player.id === a.playerId) {
        try { reason = checkActionObject(a.packet,a.response); }
        catch { reason = "unavailable"; }
      }
      for (const r of rows(model,a.kind)) {
        if (!a.response) { r.unaccepted++; continue; }
        r.accepted++;
        if (reason === "ok") r.valid++;
        else if (reason === "unavailable") r.unavailable++;
        else {
          r.incompatible++;
          r.reasons[reason] = (r.reasons[reason] ?? 0)+1;
        }
      }
    }
    if (included) sources.games++;
  }
  const probes = await readProbes(root,modelFilter);
  sources.incompleteCaptures += probes.incomplete;
  for (const sample of probes.rawResults) {
    for (const r of rows(sample.model,sample.kind)) r.raw[sample.status]++;
    rawResults.push(sample);
  }
  const traces = await actionQuality(new ActionStore(root), {model:modelFilter});
  sources.incompleteCaptures += traces.unreadable + traces.total.unavailable;
  for (const r of traces.samples) {
    if (!r.status) continue;
    for (const item of rows(r.model,r.kind)) item.raw[r.status]++;
    rawResults.push(r);
  }
  const simulated = await simulateProtocols();
  return {networkRequests:0, admissionWrites:0, sources, total, models:Object.fromEntries(models),rawResults,simulated};
}
