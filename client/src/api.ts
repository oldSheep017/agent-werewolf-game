import type { AgentSpec } from "../../shared/agents";

export type Health = { ok: boolean; elapsedMs: number; checkedAt: string; error?: string };
export type Connection = {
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
};

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "本地服务请求失败");
  return d;
}
