import { createHash } from "node:crypto";
import { ActionStore } from "../server/action-capture";
import { verifyAction } from "../server/admission";
import { explicitBallot } from "../server/ballot-repair";
import { actionEnvelope, hasDuplicateKeys } from "../server/action-json";
import { multipleActionChoices, readCompletion } from "../server/streaming";
import type { ValidationPacket, Kind } from "../server/engine";

type Filter = {model?: string; kind?: Kind; id?: string; game?: string};

// A deliberately shortened ballot is evidence about recovery only. Never certify
// a full action (or count a missing assessment) from that different contract.
async function verifyRepair(packet: ValidationPacket, response: Response, format: "minimal" | "short") {
  const body = await readCompletion(response);
  const choice = body.choices?.[0];
  if (multipleActionChoices(body) || body.choices?.length !== 1 || choice?.finish_reason !== "stop") return false;
  const text = choice.message?.content ?? "";
  if (format === "minimal" && explicitBallot(packet,text)) return true;
  const envelope = actionEnvelope(text);
  if (!envelope) return false;
  try {
    const a = JSON.parse(envelope.json);
    if (hasDuplicateKeys(envelope.json) || !Object.hasOwn(a,"targetId")) return false;
    const legal = a.targetId === null ? packet.task.allowAbstain :
      a.targetId !== packet.player.id && packet.task.legalTargets.includes(a.targetId);
    if (!legal) return false;
    if (format === "minimal") return Object.keys(a).length === 1;
    return Object.keys(a).length === 3 && a.type === packet.task.type &&
      typeof a.strategySummary === "string" && [...a.strategySummary].length <= 80;
  } catch { return false; }
}

async function replay(store: ActionStore, id: string, filter: Filter) {
  const {meta,body} = store.read(id);
  const {model,packet,format,origin,atEvent,request,round,prefetch,elapsedMs,outcome,at} = meta;
  const game = createHash("sha256").update(meta.gameId).digest("hex").slice(0,16);
  const kind = packet.task.type;
  if ((filter.model && filter.model !== model) || (filter.kind && filter.kind !== kind) ||
      (filter.game && filter.game !== game)) return;
  const info = {id,game,at,round,atEvent,seat:packet.player.id,kind,model,request,origin,prefetch,format,
    elapsedMs,bytes:body.length,http:meta.status,stream:meta.stream,outcome};
  if (outcome !== "complete") return {...info,status:null,pass:null,reason:outcome};
  const response = new Response(body,{headers:{"content-type":meta.stream ? "text/event-stream" : "application/json"}});
  if (format !== "full") {
    const pass = await verifyRepair(packet,response,format);
    return {...info,status:null,pass,reason:pass ? "repair-valid" : "repair-invalid"};
  }
  return {...info,...await verifyAction(packet,response)};
}
type Sample = NonNullable<Awaited<ReturnType<typeof replay>>>;

function summarize(rows: Sample[]) {
  let strict=0, compatible=0, blocked=0, repairValid=0, repairInvalid=0, unavailable=0;
  const reasons: Record<string,number> = {};
  for (const r of rows) {
    reasons[r.reason] = (reasons[r.reason] ?? 0)+1;
    if (r.status==="strict") strict++;
    else if (r.status==="compatible") compatible++;
    else if (r.status==="blocked") blocked++;
    else if (r.pass===null) unavailable++;
    else if (r.pass) repairValid++;
    else repairInvalid++;
  }
  const graded = strict+compatible+blocked;
  return {attempts:rows.length,graded,strict,compatible,blocked,repairValid,repairInvalid,unavailable,
    strictRate:graded ? strict/graded : null, passRate:graded ? (strict+compatible)/graded : null,reasons};
}

// Only compare attempts for the same decision. A retained retry can have lost
// its initial response to rotation, a model change or a filtered replay.
function retrySummary(samples: Sample[]) {
  const actions = new Map<string,Sample[]>();
  let retried = 0, fullPass = 0, repairPass = 0, missingInitial = 0, unavailable = 0, failed = 0;
  for (const r of samples) {
    const key = JSON.stringify([r.game,r.atEvent,r.seat,r.kind,r.model]);
    if (!actions.has(key)) actions.set(key,[]);
    actions.get(key)!.push(r);
  }
  for (const rows of actions.values()) {
    const retries = rows.filter(r=>r.origin!=="initial");
    if (!retries.length) continue;
    if (rows[0].origin!=="initial" || rows.filter(r=>r.origin==="initial").length!==1) {
      missingInitial++;
      continue;
    }
    retried++;
    if (retries.some(r=>r.pass && r.format==="full")) fullPass++;
    else if (retries.some(r=>r.pass)) repairPass++;
    else if (retries.some(r=>r.pass===null)) unavailable++;
    else failed++;
  }
  return {retried,fullPass,repairPass,failed,unavailable,missingInitial};
}

export async function actionQuality(store: ActionStore, filter: Filter = {}) {
  const files = store.inventory().filter(f=>!f.temp && (!filter.id || f.id===filter.id));
  const samples: Sample[] = [];
  let unreadable = 0;
  for (const file of files) {
    try {
      const result = await replay(store,file.id,filter);
      if (result) samples.push(result);
    } catch { unreadable++; }
  }
  samples.sort((a,b)=>a.at-b.at || a.request-b.request);
  const groups = new Map<string, Sample[]>();
  for (const r of samples) {
    const key = JSON.stringify([r.model,r.kind,r.origin]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(r);
  }
  const breakdown = Array.from(groups.values(), rows=>{
    const {model,kind,origin} = rows[0];
    return {model,kind,origin,...summarize(rows)};
  });
  return {networkRequests:0,admissionWrites:0,unreadable,total:summarize(samples),retries:retrySummary(samples),breakdown,samples};
}
