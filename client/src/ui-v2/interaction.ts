import type { Setup } from "../../../shared/lineup";
import { validSetup } from "../../../shared/lineup";
import type { Config } from "../api";
import { setupBudget } from "./setup";

/** A rendered historical frame is never an authority for editing the live session. */
export function isLiveContext(view: {id:string;liveId?:string|null}|null, recordId:string|null, cursor:number|null) {
  return !!view && recordId === null && cursor === null && view.id === view.liveId;
}
export function confirmStart(setup:Setup, confirmReplacement:boolean, replacesLive:boolean) {
  return setup.mode === "model" || (confirmReplacement && replacesLive);
}
export function startBlocker(setup:Setup, config:Config|null) {
  if (!validSetup(setup)) return "请检查对局配置和预算。";
  if (setup.mode === "demo") return "";
  if (!config?.ready) return "暂无可用模型，请先配置模型连接。";
  if (setup.seats.some(s=>s.model&&!config.agents?.some(a=>a.modelId===s.model))) return "指定模型已失效，请重新配置阵容。";
  const policy=config.requestBudgetDefaults;
  if (policy && setup.maxTokens!==undefined && setup.maxTokens>policy.tokens) return "Token 预算超出服务端上限。";
  if (policy?.costMicros!==undefined && setup.maxCny!==undefined && Math.floor(setup.maxCny*1e6+1e-7)>policy.costMicros) return "金额预算超出服务端上限。";
  return setupBudget(setup,config).priceProblem;
}
export function replayTarget(cursor:number, frameCount:number, direction:-1|1) {
  return Math.max(0,Math.min(Math.max(0,frameCount-1),cursor+direction));
}
