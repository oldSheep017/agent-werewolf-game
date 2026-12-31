import { lstatSync, readFileSync } from "node:fs";
import { archives, readProbes } from "../server/action-history";
import { failureCode, historicalTarget, priorityKinds, type FailureCode } from "../server/action-failures";
import { ActionStore } from "../server/action-capture";
import { actionQuality } from "./action-quality";
import type { State } from "../server/engine";

const increment = (counts: Record<string,number>, key: string) => {counts[key]=(counts[key]??0)+1;};
const row = () => ({
  attempts:0,accepted:0,failed:0,oldFailures:0,
  reasons:{} as Partial<Record<FailureCode,number>>,
  targets:{} as Record<string,number>,
});

export async function rootCauseReport(root: string) {
  const data = Object.fromEntries(priorityKinds.map(k=>[k,row()])) as Record<typeof priorityKinds[number],ReturnType<typeof row>>;
  const sources = { games:0, duplicates:0, unreadable:0, skipped:0, incompleteRaw:0 };
  const seen = new Set<string>();
  for (const file of archives(root)) {
    try {
      if (!lstatSync(file).isFile()) throw Error();
      const s:State = JSON.parse(readFileSync(file,"utf8")).frames?.at(-1);
      if (!s?.id || !Array.isArray(s.audits)) throw Error();
      if (s.mode !== "model") continue;
      if (seen.has(s.id)) {sources.duplicates++;continue;}
      seen.add(s.id);
      if (!s.audits.length) continue;
      sources.games++;
      for (const a of s.audits) {
        if (!Object.hasOwn(data,a?.kind)) continue;
        if (a.context?.blocked) {sources.skipped++;continue;}
        const r = data[a.kind as keyof typeof data];
        r.attempts++;
        if (a.response) {r.accepted++;continue;}
        r.failed++;
        if (!a.origin) r.oldFailures++;
        const code = failureCode(typeof a.error==="string" ? a.error : "",a.transportFailure);
        increment(r.reasons,code);
        if (a.kind==="vote" && code==="target") increment(r.targets,historicalTarget(a));
      }
    } catch {sources.unreadable++;}
  }
  // Only complete, replayable wire samples establish a protocol grade.
  // A legacy normalized action or historical error cannot recover the wire.
  const probes = await readProbes(root).catch(()=>({rawResults:[],incomplete:1}));
  const raw = probes.rawResults.filter(r=>Object.hasOwn(data,r.kind)).map(r=>({source:"probe",kind:r.kind,status:r.status,reason:r.reason}));
  sources.incompleteRaw += probes.incomplete;
  try {
    const captures = await actionQuality(new ActionStore(root));
    sources.incompleteRaw += captures.unreadable;
    for (const r of captures.samples) {
      if (!Object.hasOwn(data,r.kind)) continue;
      if (r.status) raw.push({source:"capture",kind:r.kind,status:r.status,reason:r.reason});
      else if (r.pass===null) sources.incompleteRaw++;
    }
  } catch { sources.incompleteRaw++; }
  return {networkRequests:0,admissionWrites:0,sources,history:data,raw};
}
