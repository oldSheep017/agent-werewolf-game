export const CALL_LIMIT_ERROR = "本局剩余模型请求不足，已暂停。未发出超额请求。";
// Only fixed options reach the model prompt. Old saves omit this entire block.
export const defaultAI = {
  timeoutMs: 45000, retries: 2, speechLength: "natural", speechFocus: "persona",
};
export type AISettings = typeof defaultAI;

export function parseAI(input: unknown): AISettings {
  if (input === undefined) return { ...defaultAI };
  const a = input as AISettings;
  if (!a || !Number.isInteger(a.timeoutMs) || a.timeoutMs < 10000 || a.timeoutMs > 120000 ||
      a.timeoutMs % 1000 || !Number.isInteger(a.retries) || a.retries < 0 || a.retries > 3 ||
      !["natural", "brief", "detailed"].includes(a.speechLength) ||
      !["persona", "evidence", "dialogue"].includes(a.speechFocus))
    throw new Error("AI 行为设置无效");
  const { timeoutMs, retries, speechLength, speechFocus } = a;
  return { timeoutMs, retries, speechLength, speechFocus };
}
