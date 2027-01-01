import type { Config } from "../api";
import type { Character } from "../../../shared/characters";
import { rosterFor } from "../../../shared/boards";
import { validSetup, type Setup } from "../../../shared/lineup";
import { DEFAULT_WIN_RULE, victory } from "../../../shared/victory";

export const boardOptions = [
  { value: "6", label: "6 人 · 入门局" },
  { value: "9", label: "9 人 · 进阶局" },
  { value: "12", label: "12 人 · 标准局" },
  { value: "wolfKing", label: "12 人 · 白狼王局" },
];

export function setupProblem(draft: Setup, config: Config | null, people: Character[]) {
  const demo = draft.mode === "demo";
  const missing = draft.seats.some(s => (s.person && !people.some(p => p.id === s.person)) ||
    (s.model && !config?.agents?.some(a => a.modelId === s.model)));
  return !demo && !config?.ready ? "请切换到演示，或先在模型接入中启用模型" :
    missing ? "标红的席位已失效，请重新选择或改为随机" :
    !validSetup(draft) ? "请检查轮数、请求次数及 Token / 金额预算" :
    !demo && draft.maxTokens !== undefined && config?.requestBudgetDefaults && draft.maxTokens > config.requestBudgetDefaults.tokens ? "Token 预算超出服务端上限" :
    !demo && draft.maxCny !== undefined && config?.requestBudgetDefaults?.costMicros !== undefined && Math.floor(draft.maxCny * 1e6 + 1e-7) > config.requestBudgetDefaults.costMicros ? "金额预算超出服务端上限" : "";
}

export function boardLabel(draft: Setup) {
  return boardOptions.find(o => o.value === (draft.board === "wolfKing" ? draft.board : String(draft.size)))?.label ?? "未知板型";
}
export function rosterSummary(draft: Setup) {
  const roster = rosterFor(draft.size, draft.board);
  const wolves = roster.filter(r => r.role === "wolf" || r.role === "wolfKing").reduce((a, r) => a + r.count, 0);
  const villagers = roster.find(r => r.role === "villager")?.count ?? 0;
  return `${wolves} 狼 / ${draft.size - wolves - villagers} 神 / ${villagers} 民`;
}

export function setupSummary(draft: Setup) {
  return `${draft.mode === "demo" ? "演示局" : "AI 对局"} · ${boardLabel(draft)} · ${victory[draft.winRule ?? DEFAULT_WIN_RULE].label}`;
}

export function setupBudget(draft: Setup, config: Config | null) {
  const demo = draft.mode === "demo";
  const policy = config?.requestBudgetDefaults;
  const tokens = draft.maxTokens ?? policy?.tokens ?? 1_500_000;
  const amount = draft.maxCny ?? (policy?.costMicros === undefined ? undefined : policy.costMicros / 1e6);
  const fixed = new Map<string, number>();
  for (const s of draft.seats) if (s.model) fixed.set(s.model, (fixed.get(s.model) ?? 0) + 1);
  const random = draft.seats.filter(s => !s.model).length;
  const agents = demo ? [] : (config?.agents ?? []).filter(a => a.modelId &&
    (random > 0 || fixed.has(a.modelId)));
  const rows = agents.map(agent => ({
    agent, fixed: fixed.get(agent.modelId!) ?? 0,
    price: config?.budgetPrices?.find(q => q.agentId === agent.id && q.modelId === agent.modelId)?.price ?? null,
  }));
  const unknown = !demo && (!rows.length || rows.some(r => !r.price));
  // The server uses the exact same price table to stop before an unpriced request.
  // Avoid starting a game which could immediately hit the monetary circuit breaker.
  const priceProblem = !demo && amount !== undefined && unknown
    ? "启用了费用上限，请先核验所用模型（含随机池）的单价" : "";
  return { demo, tokens, amount, random, rows, unknown, priceProblem, unknownLimit: policy?.unknown };
}

export function tablePosition(index: number, size: number) {
  const angle = -Math.PI / 2 + index * 2 * Math.PI / size;
  return { x: 50 + 37 * Math.cos(angle), y: 55 + 23 * Math.sin(angle), front: Math.sin(angle) > 0 };
}

/** Explain a disabled final action using the same authoritative validation data.
 * No unpriced model bypass, silent cap removal or request dispatch. */
export function setupBlocker(draft: Setup, config: Config | null, people: Character[], problem = setupProblem(draft, config, people)) {
  const budget = setupBudget(draft, config);
  if (!problem && !budget.priceProblem) return null;
  if (draft.mode === "model" && !config?.ready)
    return {step:0 as const, kind:"mode" as const, message:problem, detail:"AI 对局需要至少一个已启用、未被准入规则阻止的模型。可前往模型接入，或改为演示局。"};
  const invalidSeats = draft.seats.flatMap((s,i) => (s.person && !people.some(p=>p.id===s.person)) ||
    (s.model && !config?.agents?.some(a=>a.modelId===s.model)) ? [i+1] : []);
  const duplicate = draft.seats.map(s=>s.person).filter(Boolean);
  if (invalidSeats.length || new Set(duplicate).size !== duplicate.length || draft.seats.length !== draft.size ||
      (draft.mode==="demo" && draft.seats.some(s=>s.model))) {
    return {step:1 as const, kind:"lineup" as const, message:problem,
      detail:invalidSeats.length ? `${invalidSeats.join("、")} 号席的人物或模型已失效，请重新选择或改为随机。` : "请检查席位数量、人物是否重复，以及演示模式是否保留真实模型。"};
  }
  if (problem) {
    const issues:string[]=[];
    if (!Number.isInteger(draft.rounds)||draft.rounds<1||draft.rounds>12) issues.push("最长轮数须为 1–12 的整数");
    if (!Number.isInteger(draft.calls)||draft.calls<1||draft.calls>200) issues.push("请求上限须为 1–200 的整数");
    if (draft.maxTokens!==undefined && (!Number.isSafeInteger(draft.maxTokens)||draft.maxTokens<1||draft.maxTokens>(config?.requestBudgetDefaults?.tokens??100_000_000))) issues.push("Token 上限应为不超过服务端上限的正整数");
    if (draft.maxCny!==undefined && (!Number.isFinite(draft.maxCny)||draft.maxCny<0.000001||draft.maxCny>(config?.requestBudgetDefaults?.costMicros!==undefined?config.requestBudgetDefaults.costMicros/1e6:1_000_000))) issues.push("金额上限应为有效正数且不超过服务端上限");
    return {step:2 as const, kind:"budget" as const, message:problem, detail:issues.join("；") || "请检查板型、胜负规则和各项预算。"};
  }
  const names=budget.rows.filter(row=>!row.price).map(row=>row.agent.label);
  return {step:2 as const, kind:"pricing" as const, message:budget.priceProblem,
    detail:`当前金额上限 ¥${budget.amount?.toLocaleString("zh-CN",{maximumFractionDigits:6})}（${draft.maxCny===undefined?"服务端默认":"本局设置"}）。${names.length?"未核价："+names.join("、")+"。":"未取得可用模型报价。"}${config?.budgetPrices===undefined?"当前接口未提供核价数据，请刷新配置；若仍缺失，请重启本地服务。":"请核验单价或在阵容中选择已核价模型。"}`};
}
