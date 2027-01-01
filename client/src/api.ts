import type { ActionMatrix } from "../../shared/action-admission";
import type { AgentSpec, VoteStatus } from "../../shared/agents";

export type Health = { ok: boolean; elapsedMs: number; checkedAt: string; error?: string };
export type Connection = {
  admission?: VoteStatus;
  actionAdmissions?: ActionMatrix;
  agent: AgentSpec; base: string; enabled: boolean; health?: Health; builtin?: boolean; hasKey?: boolean;
};

export type Config = {
  provider?: string;
  agents?: AgentSpec[];
  defaultBase: string;
  hasDefaultKey: boolean;
  connections: Connection[];
  removedDefaults?: AgentSpec[];
  ready: boolean;
  model: string;
  priced: boolean;
  priceDate: string | null;
  rules: string[][];
  budgetPrices?: { agentId: string; modelId: string; price: { input: number; output: number } | null }[];
  requestBudgetDefaults?: import("../../server/request-budget").BudgetPolicy;
};

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  let r: Response;
  try {
    r = await fetch("/api/" + path, options);
  } catch {
    // Never retry automatically: this may be a paid or state-changing action
    // whose response was lost after the server accepted it.
    throw new Error("未收到本地服务响应，请检查服务连接；操作结果请以当前对局状态为准。");
  }
  let d: unknown;
  try { d = await r.json(); }
  catch {
    throw new Error(r.ok ? "本地服务响应格式异常，请检查服务状态。" : `本地服务请求失败（HTTP ${r.status}）`);
  }
  if (!r.ok) {
    const message = d && typeof d === "object" && "error" in d && typeof d.error === "string" ? d.error : null;
    throw new Error(message || `本地服务请求失败（HTTP ${r.status}）`);
  }
  return d as T;
}
