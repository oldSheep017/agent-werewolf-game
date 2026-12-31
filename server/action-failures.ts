import { JSON_FAILURE, isJsonOutputFailure } from "./action-json";
import { awarenessRules } from "../shared/awareness";
import type { Audit, Kind } from "./engine";

export const priorityKinds = ["speak", "vote", "wolfDiscuss"] as const;
export const failureLabels = {
  json: "JSON 缺失或不完整",
  duplicate: "重复 JSON 键",
  choices: "多个候选响应",
  ending: "非正常结束",
  length: "输出 Token 截断",
  target: "非法目标",
  summary: "策略摘要",
  fields: "多余或缺失字段",
  speech: "发言字段或长度",
  type: "行动类型",
  cognition: "认知规范",
  styleLength: "发言明显过长",
  styleLanguage: "发言夹杂外语",
  timeout: "模型超时",
  http: "HTTP 错误",
  network: "连接或断流",
  envelope: "响应外层不可解析",
  context: "上下文",
  other: "其他",
} as const;
export type FailureCode = keyof typeof failureLabels;

export function failureCode(error: string, transport?: Audit["transportFailure"]): FailureCode {
  if (transport === "timeout" || /^模型(?:流式)?请求超时/.test(error)) return "timeout";
  if (transport?.startsWith("http") || /^(?:模型接口返回 )?HTTP\s*\d{3}/.test(error)) return "http";
  if (/^模型响应无法解析/.test(error)) return "envelope";
  if (transport || /^(模型网络|流式响应中断|模型请求已取消|请求失败)/.test(error)) return "network";
  if (/^模型上下文/.test(error)) return "context";
  if (error.startsWith("输出达到正文长度上限")) return "length";
  if (error.startsWith(JSON_FAILURE)) {
    if (error.includes("重复 JSON 键")) return "duplicate";
    if (error.includes("多个候选响应")) return "choices";
    if (error.includes("非正常结束")) return "ending";
    return "json";
  }
  if (/^目标非法/.test(error)) return "target";
  if (/^策略摘要必须/.test(error)) return "summary";
  if (/^(未允许字段|出现未允许的|intent 属于|缺少 assessment|assessment|同一快照)/.test(error)) return "fields";
  if (/^发言必须为/.test(error)) return "speech";
  if (/^(行动类型不属于|行动必须是 JSON 对象)/.test(error)) return "type";
  if (/^认知规范/.test(error)) return "cognition";
  if (/^发言明显过长/.test(error)) return "styleLength";
  if (/^发言夹杂外语/.test(error)) return "styleLanguage";
  return "other";
}

// Reconstruct only what an old audit explicitly recorded. Never guess an
// omitted target or recover strings from surrounding private dialogue.
export function historicalTarget(a: Pick<Audit,"error"|"packet"|"playerId">) {
  const match = a.error?.match(/^目标非法：targetId收到("(?:[^"\\]|\\.)*"|\w+)/);
  if (!match) return "unknown";
  let value: unknown;
  try { value = JSON.parse(match[1]); }
  catch { return "invalid-format"; }
  if (value === a.playerId) return "self";
  if (typeof value !== "string") return "invalid-format";
  if (a.packet?.roster?.some(p => p.id === value && !p.alive)) return "dead";
  if (a.packet?.task?.legalTargets?.includes(value)) return "context-mismatch";
  return /^p\d+$/.test(value) ? "outside-candidates" : "non-seat";
}

// Feedback travels back to a model. Convert arbitrary field names, targets
// and old archive errors into fixed messages; preserve only known rule IDs.
export function safePriorityFeedback(kind: Kind, error: string) {
  if (kind !== "speak" && kind !== "lastWords" && kind !== "wolfDiscuss" && kind !== "vote" && kind !== "sheriffVote")
    return error;
  const code = failureCode(error);
  if (isJsonOutputFailure(error))
    return code === "length" ? "输出达到正文长度上限，未形成完整 JSON；请缩短行动" :
      JSON_FAILURE + "（" + failureLabels[code] + "）；请重新提交唯一完整对象";
  switch (code) {
    case "target": return "目标非法：只使用本次合法候选范围内的实际座位ID；禁止自投，仅主动弃票且规则允许时填写 null。";
    case "summary": return "策略摘要必须为 0—80 字的字符串。";
    case "speech": return "发言必须为非空且符合长度限制的完整字符串。";
    case "type": return "行动类型不属于当前阶段；只填写当前行动及实际决策值。";
    case "fields": return "未允许字段或私有判断结构不符合当前行动协议；核对必填字段与可选字段。";
    case "styleLength": return "发言明显过长，请保留关键立场和依据。";
    case "styleLanguage": return "发言夹杂外语，请使用自然中文口语。";
    case "cognition": {
      const id = error.match(/^认知规范 (\d+)(?:：|$)/)?.[1];
      if (id && Object.hasOwn(awarenessRules,id))
        return "认知规范 " + id + "：" + awarenessRules[id as keyof typeof awarenessRules] + "。请核对当时可见的事件，重新判断。";
      return "认知规范：仅根据当时可见事实重新判断。";
    }
    default: return "行动格式不合法，请核对当前行动的合法字段和规则。";
  }
}
