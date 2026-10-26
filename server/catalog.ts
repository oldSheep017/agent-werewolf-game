import pool from "../models.json";
import { BRANDS, type AgentSpec } from "../shared/agents";
export function validatePool(
  input: readonly AgentSpec[],
  requireModels = true,
): AgentSpec[] {
  if (input.length < 6) throw new Error("模型池至少需要六个不同 Agent");
  const ids = new Set<string>(),
    models = new Set<string>(),
    brands = new Set<string>();
  for (const a of input) {
    if (
      !a ||
      !a.id ||
      !(a.brand in BRANDS) ||
      !a.label ||
      ids.has(a.id) ||
      brands.has(a.brand)
    )
      throw new Error("Agent 标识或品牌重复 / 无对应头像");
    if (requireModels && (!a.modelId || models.has(a.modelId)))
      throw new Error("模型 ID 缺失或重复");
    ids.add(a.id);
    brands.add(a.brand);
    if (a.modelId) models.add(a.modelId);
  }
  return input.map((a) => ({ ...a }));
}
export function modelPool(): AgentSpec[] {
  if (process.env.MODEL_PROVIDER !== "siliconflow") return [];
  return validatePool(pool.agents as AgentSpec[]);
}
