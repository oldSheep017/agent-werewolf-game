import { isWinRule } from "../shared/victory";
import type { RecoveryPlan } from "../shared/recovery";
import { connectionFor, type ModelCatalog } from "./catalog";
import { rolesFor, SIZES, type GameSize, type State } from "./engine";

export function validateArchive(frames: State[], id: string) {
  const state = frames.at(-1);
  if (!state || frames.some(f => f?.id !== id || !Array.isArray(f.players) || !Array.isArray(f.events)))
    throw new Error("存档为空或对局编号不一致");
  if (state.result || state.stage === "finished") throw new Error("已结束的对局只能回放");
  const size = state.players.length as GameSize;
  const ids = new Set(state.players.map(p => p.id));
  if (!SIZES.includes(size) || ids.size !== size || !["demo", "model"].includes(state.mode) ||
      !["ready", "day", "night", "tie"].includes(state.stage) ||
      !["standard", "wolfKing"].includes(state.board ?? "standard") ||
      rolesFor(size, state.board).sort().join() !== state.players.map(p => p.role).sort().join() ||
      !state.usage || !state.limits || (state.limits.winRule !== undefined && !isWinRule(state.limits.winRule)) || !state.night || !Array.isArray(state.audits) ||
      !Array.isArray(state.tasks) || state.tasks.some(t => !ids.has(t.playerId)))
    throw new Error("存档缺少完整的裁判状态，不能续局");
  return state;
}

// Only the god view may associate a failure with a particular night action.
export function failedSeats(state: State) {
  const ids = new Set<string>();
  for (const a of state.audits) {
    if (a.atEvent !== state.events.length ||
        !state.tasks.some(t => t.playerId === a.playerId && t.kind === a.kind)) continue;
    if (a.response) ids.delete(a.playerId);
    else if (a.error && (!a.agentId || state.players.find(p => p.id === a.playerId)?.agent?.id === a.agentId))
      ids.add(a.playerId);
  }
  return ids;
}

export function recoveryPlan(state: State, frameCount: number, liveId: string | null,
  catalog: ModelCatalog, god: boolean): RecoveryPlan {
  const failed = god ? failedSeats(state) : undefined;
  const known = catalog.all();
  const models = catalog.active().map(a => ({ id: a.id, label: a.label, modelId: a.modelId! }));
  const seats = state.mode === "demo" ? [] : state.players.map((p, index) => {
    const a = p.agent;
    let missing = !a?.modelId || (!a.id.startsWith("custom-") &&
      !known.some(item => item.id === a.id && item.modelId === a.modelId) && liveId !== state.id);
    if (!missing) {
      try { connectionFor(a); } catch { missing = true; }
    }
    return { id: p.id, name: p.name, seat: p.seat ?? index + 1, model: a?.modelId ?? "未知模型",
      missing, failed: failed?.has(p.id) };
  });
  return { id: state.id, liveId, frameCount, round: state.round, mode: state.mode, seats, models };
}

export function resolveChanges(plan: RecoveryPlan, input: unknown, catalog: ModelCatalog) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("替换名单格式不正确");
  const active = catalog.active();
  const changes = new Map<string, typeof active[number]>();
  for (const [id, agentId] of Object.entries(input)) {
    if (!plan.seats.some(p => p.id === id)) throw new Error("待替换的席位不存在");
    const agent = active.find(a => a.id === agentId);
    if (!agent) throw new Error("请选择已启用的替换模型");
    connectionFor(agent);
    changes.set(id, agent);
  }
  if (plan.seats.some(p => p.missing && !changes.has(p.id))) throw new Error("请为缺失连接的席位选择模型");
  return changes;
}
