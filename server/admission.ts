import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Game, MAX_SPEECH_CHARS, MAX_MONOLOGUE_CHARS, type Kind, type ValidationPacket, type Task } from "./engine";
import { actionEnvelope, hasDuplicateKeys } from "./action-json";
import { actionContract } from "./action-contract";
import { multipleActionChoices, readCompletion } from "./streaming";
import { actionKinds, admissionLabels, type ActionMatrix, type AdmissionStatus } from "../shared/action-admission";
export type { AdmissionStatus as VoteStatus } from "../shared/action-admission";

// Preserve the original vote file key. A later vote check must not overwrite
// an unrelated skill's isolation, nor grant access to an untested skill.
function pathFor(dir: string, base: string, model: string, kind: Kind) {
  const scope = kind === "vote" ? [base, model] : [base, model, kind];
  const key = createHash("sha256").update(JSON.stringify(scope)).digest("hex");
  return join(dir, ".admission", key + ".json");
}

export function actionStatus(dir: string, base: string, model: string, kind: Kind): AdmissionStatus | undefined {
  const path = pathFor(dir, base, model, kind);
  if (!existsSync(path)) return;
  try {
    const entry = JSON.parse(readFileSync(path, "utf8"));
    if (kind === "vote" && entry.protocol === "vote-v1" && entry.status === "passed") return "strict";
    const matches = kind === "vote" ? entry.protocol === "vote-v2" :
      entry.protocol === "action-v1" && entry.kind === kind;
    if (matches && (entry.status === "strict" || entry.status === "compatible")) return entry.status;
  } catch { /* An unreadable decision cannot lift quarantine. */ }
  return "blocked";
}

export function actionStatuses(dir: string, base: string, model: string): ActionMatrix {
  const matrix: ActionMatrix = {};
  for (const kind of actionKinds) {
    const status = actionStatus(dir, base, model, kind);
    if (status) matrix[kind] = status;
  }
  return matrix;
}

export function recordActionStatus(dir: string, base: string, model: string, kind: Kind, status: AdmissionStatus, evidence: string) {
  if (!actionKinds.includes(kind) || !Object.hasOwn(admissionLabels,status)) throw Error("未知行动或准入状态");
  mkdirSync(join(dir, ".admission"), { recursive: true, mode: 0o700 });
  const path = pathFor(dir, base, model, kind);
  const temp = path + "." + randomUUID();
  const protocol = kind === "vote" ? "vote-v2" : "action-v1";
  writeFileSync(temp, JSON.stringify({protocol, kind, status, evidence, at:new Date().toISOString()}),
    { mode: 0o600, flag: "wx" });
  renameSync(temp, path);
}

export function voteStatus(dir: string, base: string, model: string) {
  return actionStatus(dir, base, model, "vote");
}
export function recordVoteStatus(dir: string, base: string, model: string, status: AdmissionStatus, evidence: string) {
  recordActionStatus(dir, base, model, "vote", status, evidence);
}

export async function verifyVote(game: Game, task: Task, response: Response) {
  if (task.kind !== "vote" && task.kind !== "sheriffVote") throw Error("需要投票任务");
  return verifyAction(game.packet(task), response);
}

// Transport errors and incomplete captures are not model admission evidence.
export async function verifyAction(packet: ValidationPacket, response: Response) {
  if (!response.ok) throw Error("接口响应不可用于准入");
  const body = await readCompletion(response);
  const choice = body.choices?.[0];
  const count = (n?: number) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
  const usage = { input: count(body.usage?.prompt_tokens), output: count(body.usage?.completion_tokens) };
  const result = (status: AdmissionStatus, reason: string) => ({
    ...usage, status, reason, pass: status !== "blocked",
  });
  if (multipleActionChoices(body)) return result("blocked", "multiple-choices");
  if (!Array.isArray(body.choices) || choice?.finish_reason !== "stop") return result("blocked", "incomplete");
  const envelope = actionEnvelope(choice.message?.content ?? "");
  if (!envelope) return result("blocked", "invalid-json");
  let action: unknown;
  try { action = JSON.parse(envelope.json); }
  catch { return result("blocked", "invalid-json"); }
  if (hasDuplicateKeys(envelope.json)) return result("blocked", "duplicate-key");
  const objectCheck = checkActionObject(packet, action);
  if (objectCheck !== "ok") return { ...result("blocked", objectCheck), objectCheck };
  return { ...result(envelope.format === "ok" ? "strict" : "compatible", envelope.format), objectCheck };
}

const roles: Partial<Record<Kind, string[]>> = {
  wolfDiscuss:["wolf","wolfKing"], wolfVote:["wolf","wolfKing"], inspect:["seer"],
  potion:["witch"], guard:["guard"], hunterShoot:["hunter"], wolfBomb:["wolfKing"],
};

// Use the actual action contract and referee. Never infer wire formatting
// from a saved, normalized action. Return only safe, fixed diagnostics.
export function checkActionObject(packet: ValidationPacket, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "invalid-action";
  const action = value as Record<string, unknown>;
  const kind = packet.task.type;
  if (!actionKinds.includes(kind) || action.type !== kind) return "invalid-action";
  if (roles[kind] && !roles[kind].includes(packet.player.role)) return "wrong-role";
  if ((kind === "vote" || kind === "sheriffVote") && action.targetId === packet.player.id) return "self-vote";
  if (action.monologue !== undefined && (typeof action.monologue !== "string" ||
    [...action.monologue].length > MAX_MONOLOGUE_CHARS)) return "invalid-monologue";
  if (!action.assessment) return "missing-assessment";
  if (typeof action.text === "string" && (!action.text.trim() || [...action.text].length > MAX_SPEECH_CHARS))
    return "speech-length";
  const contract = actionContract(packet);
  if (contract.required.some(k => !Object.hasOwn(action,k))) return "missing-fields";
  if (Object.keys(action).some(k => !Object.hasOwn(contract.properties,k))) return "extra-fields";
  try { Game.validatePacket(action, packet); }
  catch { return "illegal-action"; }
  return "ok";
}
