import { actionStatuses } from "./admission";
import { actionLabels, summarizeAdmission } from "../shared/action-admission";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pool from "../models.json";
import { BRANDS, WINDOWS, type AgentSpec } from "../shared/agents";

export function validatePool(input: readonly AgentSpec[], requireModels = true): AgentSpec[] {
  if (!input.length) throw new Error("请先启用至少一个模型");
  const ids = new Set<string>(), models = new Set<string>();
  for (const a of input) {
    if (!a || !a.id || !(a.brand in BRANDS) || !a.label || ids.has(a.id))
      throw new Error("Agent 标识重复 / 无对应头像");
    if (requireModels && (!a.modelId || models.has(a.modelId)))
      throw new Error("模型 ID 缺失或重复");
    ids.add(a.id);
    if (a.modelId) models.add(a.modelId);
  }
  return input.map((a) => ({ ...a }));
}

type Entry = { agent: AgentSpec; base: string; key: string | null };
type Health = { ok: boolean; elapsedMs: number; checkedAt: string; error?: string };
function validWindow(value: unknown) {
  if (typeof value !== "number" || !WINDOWS.includes(value)) throw new Error("模型上下文窗口无效");
  return value;
}
type Settings = { windows?: Record<string,number>; entries: Entry[]; disabled: string[]; removed?: string[]; checks?: Record<string, Health> };
type Check = (agent: AgentSpec) => Promise<void>;
type Pending = { entry: Entry; replacing?: string; health: Health };
// Each local API and its asynchronous game/review jobs share one catalog.
// Only public AgentSpec objects are ever copied into game state.
const context = new AsyncLocalStorage<{ catalog: ModelCatalog; probe?: Entry; pinned?: Map<string, Entry> }>();

function normalize(value: unknown) {
  let url: URL;
  try { url = new URL(String(value).trim()); }
  catch { throw new Error("请输入完整的 API 地址"); }
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    throw new Error("远程 API 请使用 HTTPS，本机地址可使用 HTTP");
  if (url.username || url.password || url.search || url.hash)
    throw new Error("地址中不能包含凭据、查询参数或片段");
  return url.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}

function envBase(env = process.env) {
  try { return normalize(env.MODEL_BASE_URL); } catch { return ""; }
}

function defaults(env = process.env): AgentSpec[] {
  if (!envBase(env) || !env.MODEL_API_KEY) return [];
  if (env.MODEL_PROVIDER === "siliconflow") return pool.agents as AgentSpec[];
  const modelId = env.MODEL_ID;
  return modelId ? [{ id: "env-model", label: modelId, brand: "custom", modelId,
    jsonMode: env.MODEL_JSON_MODE === "true" }] : [];
}

export class ModelCatalog {
  private readonly file: string;
  private settings: Settings;
  private pending = new Map<string, Pending>();
  private checking = new Map<string, Promise<Health>>();
  constructor(private dir: string) {
    this.file = join(dir, ".model-connections");
    this.settings = existsSync(this.file)
      ? JSON.parse(readFileSync(this.file, "utf8")) : { entries: [], disabled: [] };
  }
  reload() {
    this.settings = new ModelCatalog(this.dir).settings;
    this.pending.clear();
  }
  portable() {
    const { connections } = this.info();
    return { models: connections.map(({ agent, base, enabled, builtin }) => ({ agent, base, enabled, builtin })),
      removed: this.settings.removed ?? [] };
  }
  planRestore(items: import("../shared/data-center").PortableModel[], removed: string[]) {
    if (this.checking.size) throw new Error("请等待连接检测完成");
    const current = structuredClone(this.settings);
    const builtins = defaults();
    const disabled = new Set(current.disabled);
    const hidden = new Set(current.removed);
    for (const id of removed) if (builtins.some(a => a.id === id)) hidden.add(id);
    for (const item of items) {
      const a = item.agent;
      if (typeof a.modelId !== "string" || !a.modelId || a.modelId.length > 200 ||
          /[\s\x00-\x1f]/.test(a.modelId) || Object.hasOwn(Object.prototype,a.modelId) ||
          typeof item.enabled !== "boolean" || typeof item.builtin !== "boolean") throw new Error("模型配置无效");
      const base = normalize(item.base);
      const builtin = builtins.find(b => b.id === a.id && b.modelId === a.modelId);
      if (item.builtin && builtin && base === envBase()) {
        if (a.contextWindow !== undefined) (current.windows ??= {})[a.id] = validWindow(a.contextWindow);
        hidden.delete(a.id);
        if (item.enabled) disabled.delete(a.id); else disabled.add(a.id);
        continue;
      }
      const old = current.entries.find(e => e.agent.modelId === a.modelId);
      if (old) {
        if (a.contextWindow !== undefined) (current.windows ??= {})[old.agent.id] = validWindow(a.contextWindow);
        if (old.base !== base) throw new Error("同名模型的 API 地址不同，请先在模型接入中处理");
        if (item.enabled && old.agent.verifiedAt) disabled.delete(old.agent.id); else disabled.add(old.agent.id);
        continue;
      }
      if (builtins.some(b => b.modelId === a.modelId && !hidden.has(b.id))) throw new Error("与本机内置模型冲突");
      const id = typeof a.id === "string" && /^custom-[a-f0-9-]{36}$/.test(a.id) ? a.id : "custom-" + randomUUID();
      const agent: AgentSpec = { id, modelId: a.modelId, label: a.modelId.split("/").pop() || a.modelId,
        brand: "custom", jsonMode: a.jsonMode === true, enableThinking: a.enableThinking === true };
      if (a.contextWindow !== undefined) agent.contextWindow = validWindow(a.contextWindow);
      current.entries.push({ agent, base, key: "" });
      disabled.add(id);
    }
    const all = [...builtins.filter(a => !hidden.has(a.id)), ...current.entries.map(e => e.agent)];
    if (all.length) validatePool(all);
    return { ...current, disabled: [...disabled], removed: [...hidden] };
  }
  run<T>(fn: () => T) { return context.run({ catalog: this }, fn); }
  // Old credentials live only as long as the game or review that needs them.
  pin(ids: string[]) {
    const pinned = new Map(context.getStore()?.pinned);
    for (const id of ids) {
      const entry = this.entry(id);
      if (entry) pinned.set(id, entry);
    }
    return <T>(fn: () => T) => context.run({ catalog: this, pinned }, fn);
  }
  private save(settings: Settings) {
    mkdirSync(this.dir, { recursive: true });
    const tmp = this.file + "." + randomUUID();
    writeFileSync(tmp, JSON.stringify(settings), { mode: 0o600, flag: "wx" });
    renameSync(tmp, this.file);
    this.settings = settings;
  }
  entry(id: string) { return this.settings.entries.find(e => e.agent.id === id); }
  // The observatory needs only current, endpoint-scoped decisions, never credentials or health text.
  qualityAdmissions(env = process.env) {
    return this.all(defaults(env)).flatMap(agent => {
      if (!agent.modelId) return [];
      const base = this.entry(agent.id)?.base ?? envBase(env);
      return [{model:agent.modelId, actions:actionStatuses(this.dir,base,agent.modelId)}];
    });
  }
  all(builtins = defaults()) { return [...builtins.filter(a => !this.settings.removed?.includes(a.id)), ...this.settings.entries.map(e => e.agent)]
    .map(a => this.settings.windows?.[a.id] ? {...a, contextWindow: this.settings.windows[a.id]} : a); }
  setWindow(id: unknown, value: unknown) {
    const agent = this.requireAgent(id);
    this.save({...this.settings, windows: {...this.settings.windows, [agent.id]: validWindow(value)}});
  }
  private admission(a: AgentSpec) {
    const actions = actionStatuses(this.dir, this.entry(a.id)?.base ?? envBase(), a.modelId ?? "");
    return { actions, ...summarizeAdmission(actions) };
  }
  active() { return this.all().filter(a => !this.settings.disabled.includes(a.id) && this.admission(a).status !== "blocked"); }
  info() {
    return {
      defaultBase: envBase(), hasDefaultKey: !!envBase() && !!process.env.MODEL_API_KEY,
      removedDefaults: defaults().filter(a => this.settings.removed?.includes(a.id)),
      connections: this.all().map(agent => {
        const entry = this.entry(agent.id);
        const {actions, status} = this.admission(agent);
        return {
          agent, base: entry?.base ?? envBase(),
          admission: actions.vote, actionAdmissions: actions,
          enabled: !this.settings.disabled.includes(agent.id) && status !== "blocked",
          builtin: !entry,
          hasKey: !!(entry?.key ?? process.env.MODEL_API_KEY),
          health: this.settings.checks?.[agent.id],
        };
      }),
    };
  }
  toggle(id: unknown, enabled: unknown) {
    if (typeof id !== "string" || typeof enabled !== "boolean" || !this.all().some(a => a.id === id))
      throw new Error("模型不存在或状态无效");
    if (enabled) {
      const {blocked} = this.admission(this.requireAgent(id));
      if (blocked.length) throw new Error(blocked.map(k => actionLabels[k]).join("、") + "协议未通过，暂不可入席");
    }
    if (enabled && this.entry(id) && !this.entry(id)?.agent.verifiedAt && !this.settings.checks?.[id]?.ok) throw new Error("请先编辑连接并通过测试");
    const disabled = new Set(this.settings.disabled);
    if (enabled) disabled.delete(id);
    else disabled.add(id);
    this.save({ ...this.settings, disabled: [...disabled] });
  }
  private requireAgent(id: unknown) {
    const agent = this.all().find(a => a.id === id);
    if (!agent) throw new Error("模型已变更，请刷新列表后重试");
    return agent;
  }
  probe(id: unknown, check: Check) {
    const agent = this.requireAgent(id);
    const running = this.checking.get(agent.id);
    if (running) return running;
    const task = this.measure(agent, check).finally(() => this.checking.delete(agent.id));
    this.checking.set(agent.id, task);
    return task;
  }
  private async measure(agent: AgentSpec, check: Check): Promise<Health> {
    const start = performance.now();
    let error: string | undefined;
    try { await this.run(() => check(agent)); }
    catch (e) { error = e instanceof Error ? e.message : "连接测试失败"; }
    const health = { ok: !error, elapsedMs: Math.round(performance.now() - start),
      checkedAt: new Date().toISOString(), error };
    this.requireAgent(agent.id);
    this.save({ ...this.settings, checks: { ...this.settings.checks, [agent.id]: health } });
    return health;
  }
  remove(id: unknown) {
    this.replace(this.requireAgent(id).id);
  }
  restore(id: unknown) {
    const original = defaults().find(a => a.id === id);
    if (!original || !this.settings.removed?.includes(original.id)) throw new Error("未找到可恢复的默认模型");
    validatePool([...this.all(), original]);
    this.save({ ...this.settings, removed: this.settings.removed.filter(item => item !== id),
      disabled: [...this.settings.disabled, original.id] });
  }
  private replace(id: string, next?: Pending) {
    this.requireAgent(id);
    const entries = this.settings.entries.filter(e => e.agent.id !== id);
    const removed = [...(this.settings.removed ?? [])];
    if (!this.entry(id)) removed.push(id);
    const disabled = this.settings.disabled.filter(item => item !== id);
    const checks = { ...this.settings.checks };
    delete checks[id];
    if (next) {
      validatePool([...this.all().filter(a => a.id !== id), next.entry.agent]);
      entries.push(next.entry);
      if (this.settings.disabled.includes(id)) disabled.push(next.entry.agent.id);
      checks[next.entry.agent.id] = next.health;
    }
    this.save({ ...this.settings, entries, removed, disabled, checks });
    for (const [token, item] of this.pending) if (item.replacing === id) this.pending.delete(token);
  }
  async test(input: Record<string, unknown>, check: Check) {
    const previous = input.editId === undefined ? undefined : this.requireAgent(input.editId);
    const base = normalize(input.base);
    const key = typeof input.key === "string" ? input.key.trim() : "";
    const modelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
    if (!modelId || modelId.length > 200 || /[\s\x00-\x1f]/.test(modelId) || Object.hasOwn(Object.prototype, modelId)) throw new Error("请填写有效的模型 ID");
    if (this.all().some(a => a.id !== previous?.id && a.modelId === modelId)) throw new Error("模型 ID 已在列表中");
    if (!key && input.useDefault === true && (!process.env.MODEL_API_KEY || base !== envBase()))
      throw new Error("本机默认密钥仅限原 API 地址使用");
    if (/[^\x21-\x7e]/.test(key)) throw new Error("密钥格式不正确");
    const sameModel = previous?.modelId === modelId;
    const agent: AgentSpec = {
      id: "custom-" + randomUUID(), modelId,
      label: sameModel ? previous.label : modelId.split("/").pop() || modelId,
      brand: sameModel ? previous.brand : "custom", jsonMode: input.jsonMode === true,
      contextWindow: input.contextWindow === undefined ? (sameModel ? previous.contextWindow : undefined) : validWindow(input.contextWindow),
      enableThinking: sameModel ? previous.enableThinking : undefined,
    };
    let credential: string | null = !key && input.useDefault === true ? null : key;
    if (!key && input.keepKey === true) {
      if (!previous) throw new Error("未选择待编辑模型");
      const old = this.entry(previous.id);
      if (base !== (old?.base ?? envBase())) throw new Error("更换 API 地址后必须重新填写密钥");
      credential = old ? old.key : null;
    }
    const entry = { agent, base, key: credential };
    const start = performance.now();
    await context.run({ catalog: this, probe: entry }, () => check(agent));
    agent.verifiedAt = new Date().toISOString();
    const token = randomUUID();
    if (previous) this.requireAgent(previous.id);
    const health = { ok: true, checkedAt: agent.verifiedAt, elapsedMs: Math.round(performance.now() - start) };
    this.pending.set(token, { entry, health, replacing: previous?.id });
    setTimeout(() => this.pending.delete(token), 300_000).unref();
    return { token, health };
  }
  add(token: unknown) {
    const pending = typeof token === "string" && this.pending.get(token);
    if (!pending) throw new Error("连接测试已过期，请重新测试");
    const { entry, health, replacing } = pending;
    if (replacing) this.replace(replacing, pending);
    else {
      validatePool([...this.all(), entry.agent]);
      this.save({ ...this.settings, entries: [...this.settings.entries, entry],
        checks: { ...this.settings.checks, [entry.agent.id]: health } });
    }
    this.pending.delete(String(token));
  }
}

export function modelPool(): AgentSpec[] {
  const agents = context.getStore()?.catalog.active() ?? defaults();
  return agents.length ? validatePool(agents) : [];
}

export function connectionFor(agent?: AgentSpec) {
  // Archived seats and postgame interviews can retain a model outside the active pool.
  const modelId = agent?.modelId ?? process.env.MODEL_ID;
  if (pool.excluded.some(item => item.blockRequests && item.modelId === modelId))
    throw new Error(`模型配置已暂停使用 ${modelId}，请更换模型`);
  const ctx = context.getStore();
  if (agent?.id.startsWith("custom-")) {
    const entry = ctx?.probe?.agent.id === agent.id ? ctx.probe : ctx?.pinned?.get(agent.id) ?? ctx?.catalog.entry(agent.id);
    if (!entry || entry.agent.modelId !== agent.modelId) throw new Error("找不到该席位的模型接入配置");
    if (entry.key === null && (entry.base !== envBase() || !process.env.MODEL_API_KEY))
      throw new Error("默认接口已更改，不能复用原密钥");
    return { base: entry.base, key: entry.key ?? process.env.MODEL_API_KEY,
      silicon: new URL(entry.base).hostname === "api.siliconflow.cn" };
  }
  if (!envBase() || !process.env.MODEL_API_KEY) throw new Error("请先在模型接入中配置接口");
  return { base: envBase(), key: process.env.MODEL_API_KEY, silicon: process.env.MODEL_PROVIDER === "siliconflow" };
}
