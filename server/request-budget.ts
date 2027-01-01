// Local, conservative accounting for model action dispatches. No network or
// provider-specific billing assumptions; all monetary values are integer μCNY.
import type { State } from "./engine";
import type { Reply } from "./provider";
import type { AgentSpec } from "../shared/agents";

export type BudgetPolicy = { calls: number; tokens: number; unknown: number; costMicros?: number };
export type Price = { input: number; output: number };
export type BudgetStop = { code: "calls" | "tokens" | "cost" | "unpriced" | "unknown" | "anomaly"; scope: "game" | "batch" };
type Reservation = { id: number; input: number; output: number; estimate: number; price?: Price; cost: number;
  model?: string; kind?: string };
type Incident = { request:number; model?:string; kind?:string; estimatedInput:number; maxOutput:number;
  input?:number; output?:number; total?:number; invalid:boolean };
export type BudgetLedger = {
  version: 1; policy: BudgetPolicy; calls: number; known: number; uncertain: number;
  unknown: number; reviewedUnknown: number; anomalies: number; reviews: number;
  costMicros: number; unpriced: number; pending: Reservation[]; stop?: BudgetStop; lastAnomaly?:Incident;
};
const valid = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const positive = (n: unknown): n is number => valid(n) && n > 0;
const amount = (v: string | undefined, fallback: number, max = 100_000_000) => {
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!positive(n) || n > max) throw Error("请求预算配置必须是有效正整数");
  return n;
};
export function budgetPolicy(calls: number, scope: "game" | "batch" = "game", env = process.env): BudgetPolicy {
  const prefix = scope === "batch" ? "MODEL_BATCH_" : "MODEL_GAME_";
  const cost = env[prefix+"MAX_CNY"];
  const micros = cost === undefined ? undefined : Math.floor(Number(cost) * 1e6 + 1e-7);
  if (cost !== undefined && (!positive(micros) || micros > 1e12)) throw Error("费用预算必须为有效正数（人民币）");
  return { calls, tokens: amount(env[prefix+"MAX_TOKENS"], scope === "game" ? 1_500_000 : 4_500_000),
    unknown: amount(env[prefix+"MAX_UNKNOWN"], scope === "game" ? 5 : 10, 200), ...(micros === undefined ? {} : {costMicros:micros}) };
}
export function batchPolicy(env = process.env) {
  return budgetPolicy(amount(env.MODEL_BATCH_MAX_CALLS,180,600),"batch",env);
}
function validatePolicy(p: BudgetPolicy) {
  if (!p || !positive(p.calls) || !positive(p.tokens) || !positive(p.unknown) ||
    (p.costMicros !== undefined && !positive(p.costMicros))) throw Error("请求预算策略无效，已停止");
}
function priceValid(p: unknown): p is Price {
  const x = p as Price;
  return !!x && typeof x.input === "number" && Number.isFinite(x.input) && x.input >= 0 && x.input <= 1e6 &&
    typeof x.output === "number" && Number.isFinite(x.output) && x.output >= 0 && x.output <= 1e6;
}
// Explicit price table keyed by connection ID AND model ID. No fallback to
// another model's price. User confirms CNY per million tokens and verification date.
export function budgetPrice(agent?: AgentSpec, env = process.env): Price | undefined {
  let rows: unknown;
  try { rows = JSON.parse(env.MODEL_BUDGET_PRICES ?? "[]"); } catch { throw Error("费用单价表 JSON 格式错误"); }
  if (!Array.isArray(rows) || rows.some(r => !r || typeof r.agentId !== "string" ||
    typeof r.modelId !== "string" || r.currency !== "CNY" || !/^\d{4}-\d{2}-\d{2}$/.test(r.verifiedDate ?? "") ||
    !priceValid(r))) throw Error("费用单价表配置无效");
  const matches = rows.filter(r => r.agentId === agent?.id && r.modelId === agent?.modelId);
  if (matches.length > 1) throw Error("费用单价表存在重复模型");
  if (matches.length) return {input:matches[0].input,output:matches[0].output};
  // Backwards-compatible price for the exact explicitly configured env model.
  // A SiliconFlow or unrelated pool model must have its own table entry.
  const existing={input:Number(env.MODEL_INPUT_PRICE),output:Number(env.MODEL_OUTPUT_PRICE)};
  if (agent?.id==="env-model" && !!agent.modelId && agent.modelId===env.MODEL_ID && env.MODEL_PROVIDER!=="siliconflow" &&
    !!env.MODEL_INPUT_PRICE && !!env.MODEL_OUTPUT_PRICE && env.MODEL_PRICE_CURRENCY==="CNY" &&
    /^\d{4}-\d{2}-\d{2}$/.test(env.MODEL_PRICE_VERIFIED_DATE??"") && priceValid(existing)) return existing;
}
/** Public read-only quote snapshot, with no credentials or raw environment data. */
export function budgetQuotes(agents: readonly AgentSpec[], env = process.env) {
  return agents.filter(agent => agent.modelId).map(agent => {
    let price: Price | null = null;
    try { price = budgetPrice(agent, env) ?? null; } catch { /* fail closed on invalid pricing configuration */ }
    return { agentId: agent.id, modelId: agent.modelId!, price };
  });
}
const sat = (n:number) => Math.min(Number.MAX_SAFE_INTEGER,n);
const costOf = (price: Price, input: number, output: number) => sat(Math.ceil(input*price.input + output*price.output));
export const reservationInput = (estimate: number) => Math.ceil(estimate * 1.25) + 256;
export function usageAnomaly(input: unknown, output: unknown, estimate: number, reserved: number, invalid = false) {
  return invalid || (input !== undefined && (!positive(input) || input > Math.max(estimate*2, estimate+2048))) ||
    (output !== undefined && (!valid(output) || output > reserved));
}
export function budgetMessage(stop: BudgetStop) {
  const names = {calls:"请求次数额度不足",tokens:"Token 额度不足",cost:"预计费用额度不足",unpriced:"缺少已核验的单价或历史费用不完整",
    unknown:"未知用量达到上限",anomaly:"服务商报告异常 Token 用量"};
  return `费用保护：${stop.scope === "batch" ? "批次" : "单局"}${names[stop.code]}，已熔断，停止发出新请求。`;
}
function validateLedger(l: BudgetLedger) {
  validatePolicy(l.policy);
  if (l.version !== 1 || ![l.calls,l.known,l.uncertain,l.unknown,l.reviewedUnknown,l.anomalies,l.reviews,l.costMicros,l.unpriced].every(valid) ||
      l.unknown > l.calls || l.reviewedUnknown > l.unknown || l.unpriced > l.calls || !Array.isArray(l.pending) ||
      l.pending.length + l.unknown > l.calls || l.pending.length + l.unpriced > l.calls || l.pending.some(p => !positive(p.id) || p.id>l.calls || !positive(p.input) || !positive(p.output) ||
      !positive(p.estimate) || !valid(p.cost) || (p.price !== undefined && !priceValid(p.price))) ||
      new Set(l.pending.map(p=>p.id)).size !== l.pending.length ||
      (l.stop && (!["calls","tokens","cost","unpriced","unknown","anomaly"].includes(l.stop.code) || !["game","batch"].includes(l.stop.scope))))
    throw Error("请求预算账本无效，已停止");
}
function settle(l: BudgetLedger, id: number, reply?: Reply) {
  const i = l.pending.findIndex(p=>p.id===id);
  if (i < 0) throw Error("请求预算重复结算");
  const [p] = l.pending.splice(i,1);
  const input = positive(reply?.inputTokens) ? reply.inputTokens : undefined;
  const output = valid(reply?.outputTokens) ? reply.outputTokens : undefined;
  const badTotal=reply?.reportedTotalTokens!==undefined &&
    (!valid(reply.reportedTotalTokens)||(input!==undefined&&output!==undefined&&reply.reportedTotalTokens!==input+output));
  const anomaly = usageAnomaly(reply?.inputTokens,reply?.outputTokens,p.estimate,p.output,reply?.usageInvalid||badTotal);
  const unknown = input === undefined || output === undefined || !!reply?.usageInvalid || badTotal;
  const known = sat((input ?? 0)+(output ?? 0));
  l.known = sat(l.known+known);
  const chargeIn = unknown ? Math.max(input ?? 0,p.input) : input!;
  const chargeOut = unknown ? Math.max(output ?? 0,p.output) : output!;
  // A contradictory total may report additional billed reasoning. Reserve at
  // least that reported total, at the higher configured rate for the excess.
  const extra=valid(reply?.reportedTotalTokens)?Math.max(0,reply.reportedTotalTokens-chargeIn-chargeOut):0;
  l.uncertain = sat(l.uncertain+Math.max(0,chargeIn-(input??0))+Math.max(0,chargeOut-(output??0))+extra);
  if (unknown) l.unknown++;
  if (anomaly) {
    l.anomalies++;
    l.lastAnomaly={request:id,model:p.model,kind:p.kind,estimatedInput:p.estimate,maxOutput:p.output,
      input:valid(reply?.inputTokens)?reply.inputTokens:undefined,output:valid(reply?.outputTokens)?reply.outputTokens:undefined,
      total:valid(reply?.reportedTotalTokens)?reply.reportedTotalTokens:undefined,invalid:!!reply?.usageInvalid||badTotal||input===undefined||output===undefined};
  }
  if (p.price) l.costMicros = sat(l.costMicros+costOf(p.price,chargeIn,chargeOut)+Math.ceil(extra*Math.max(p.price.input,p.price.output)));
  else l.unpriced++;
  if (anomaly) l.stop ??= {code:"anomaly",scope:"game"};
}
export function restoreLedger(s: State, policy: BudgetPolicy): BudgetLedger {
  validatePolicy(policy);
  if (s.requestBudget) {
    const l = structuredClone(s.requestBudget);
    validateLedger(l);
    // An interrupted process may have sent every outstanding request.
    // Charge the full reservations and never issue them for free on resume.
    for (const p of [...l.pending]) settle(l,p.id);
    if (l.calls < s.usage.calls) throw Error("存档请求数与预算账本不一致，已停止");
    return l;
  }
  const u = s.usage;
  if (![u.calls,u.inputTokens,u.outputTokens,u.unknownUsage].every(valid) || u.unknownUsage > u.calls)
    throw Error("历史用量不合法，无法安全恢复");
  const charged = s.audits.filter(a=>!a.context?.blocked);
  const missing = charged.filter(a=>!positive(a.inputTokens)||!valid(a.outputTokens));
  const unknown = Math.max(u.unknownUsage, missing.length + Math.max(0,u.calls - charged.length));
  if (unknown>u.calls) throw Error("历史请求与审计数量不一致，已停止");
  // Older saves have no dispatch reservation; conservatively cover unknown
  // attempts using the recorded context or a documented fallback.
  const uncertain = missing.reduce((n,a)=>n+(a.context && positive(a.context.estimated) && positive(a.context.reserved) ? reservationInput(a.context.estimated)+a.context.reserved : 32768),0)
    + Math.max(0,unknown-missing.length)*32768;
  return {version:1,policy:{...policy},calls:u.calls,known:u.inputTokens+u.outputTokens,uncertain,
    unknown,reviewedUnknown:0,anomalies:0,reviews:0,costMicros:0,unpriced:u.calls,pending:[]};
}
const totals = (l: BudgetLedger) => ({
  calls:l.calls, tokens:l.known+l.uncertain+l.pending.reduce((n,p)=>n+p.input+p.output,0),
  unknown:l.unknown-l.reviewedUnknown, cost:l.costMicros+l.pending.reduce((n,p)=>n+p.cost,0),
  unpriced:l.unpriced+l.pending.filter(p=>!p.price).length,
});
function check(p: BudgetPolicy, t: ReturnType<typeof totals>, scope: BudgetStop["scope"], count=0, tokens=0, cost=0, unpriced=0): BudgetStop | undefined {
  const code = t.unknown >= p.unknown ? "unknown" :
    p.costMicros !== undefined && t.unpriced+unpriced > 0 ? "unpriced" :
    t.calls+count > p.calls ? "calls" : t.tokens+tokens > p.tokens ? "tokens" :
    p.costMicros !== undefined && t.cost+cost > p.costMicros ? "cost" : undefined;
  return code ? {code,scope} : undefined;
}
export class BatchBudget {
  private ledgers = new Map<string,BudgetLedger>();
  constructor(readonly policy: BudgetPolicy) { validatePolicy(policy); }
  attach(id: string, ledger: BudgetLedger) { this.ledgers.set(id,ledger); }
  summary() {
    return [...this.ledgers.values()].map(totals).reduce((a,b)=>({
      calls:a.calls+b.calls,tokens:a.tokens+b.tokens,unknown:a.unknown+b.unknown,cost:a.cost+b.cost,unpriced:a.unpriced+b.unpriced
    }),{calls:0,tokens:0,unknown:0,cost:0,unpriced:0});
  }
  stop(count=0,tokens=0,cost=0,unpriced=0) {
    return [...this.ledgers.values()].find(l=>l.stop?.scope==="batch")?.stop ??
      check(this.policy,this.summary(),"batch",count,tokens,cost,unpriced);
  }
}
export class RequestBudget {
  constructor(readonly ledger: BudgetLedger, private batch?: BatchBudget) {}
  stop(count=0) {
    return this.ledger.stop ?? check(this.ledger.policy,totals(this.ledger),"game",count) ?? this.batch?.stop(count);
  }
  reserve(estimate: number, output: number, price?: Price, meta?:{model?:string;kind?:string}) {
    if (!positive(estimate)||!positive(output)||(price!==undefined&&!priceValid(price))) throw Error("请求 Token 估算无效");
    const input = reservationInput(estimate), cost = price ? costOf(price,input,output) : 0;
    const l = this.ledger;
    const stop = this.stop(1) ?? check(l.policy,totals(l),"game",1,input+output,cost,price?0:1) ??
      this.batch?.stop(1,input+output,cost,price?0:1);
    if (stop) { l.stop ??= stop; return; }
    const id = ++l.calls;
    l.pending.push({id,input,output,estimate,price,cost,...meta});
    return id;
  }
  settle(id:number,reply?:Reply) {
    settle(this.ledger,id,reply);
    this.ledger.stop ??= this.stop();
  }
  raiseLimit(value:number) {
    const l=this.ledger,stop=l.stop;
    if (l.pending.length || stop?.scope!=="game" || (stop.code!=="tokens"&&stop.code!=="cost") || !positive(value))
      throw Error("仅可人工提高已熔断的单局 Token 或金额上限");
    const key=stop.code==="tokens"?"tokens":"costMicros";
    if (value<=(l.policy[key]??0)) throw Error("新额度必须高于原额度");
    l.policy[key]=value;
    l.reviews++;
    delete l.stop;
    l.stop=this.stop();
  }
  // Explicit human review only. Never refund tokens or calls.
  review() {
    const l=this.ledger;
    if (l.pending.length || !l.stop || l.stop.scope !== "game" || !["unknown","anomaly"].includes(l.stop.code))
      throw Error("仅可人工复核异常用量熔断，硬额度不足需另行授权");
    l.reviewedUnknown=l.unknown;
    l.reviews++;
    delete l.stop;
    l.stop=this.stop();
  }
}
export function budgetSummary(l: BudgetLedger) {
  const t=totals(l);
  return {policy:l.policy,calls:t.calls,tokens:t.tokens,known:l.known,uncertain:l.uncertain,
    reserved:l.pending.reduce((n,p)=>n+p.input+p.output,0),inFlight:l.pending.length,unknown:l.unknown,
    anomalies:l.anomalies,reviews:l.reviews,costMicros:t.cost,unpriced:t.unpriced,stop:l.stop};
}
