/** 容错解析模型输出：去代码围栏、抽取唯一完整 JSON 对象、解包单层包装、兼容单元素数组。只整理结构，不改写内容。 */
function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
function firstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0,
    inStr = false,
    esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        // Never choose between competing actions or extract from a broken array.
        if (
          /[{}\[\]]/.test(text.slice(i + 1)) ||
          /[\[\]]/.test(text.slice(0, start))
        )
          return null;
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}
// Admission permits only unambiguous changes outside a complete object.
// Do not reuse in-game syntax repair or unwrap arrays/objects here.
export function actionEnvelope(raw: string) {
  const text = raw.trim();
  const fence = /^```(?:json)?\s*(\{[\s\S]*\})\s*```$/i.exec(text);
  if (fence) return { json: fence[1], format: "markdown-fence" } as const;
  if (!text.startsWith("{")) return;
  const json = firstJsonObject(text);
  if (!json) return;
  const suffix = text.slice(json.length);
  if (suffix.includes("```")) return;
  return { json, format: suffix ? "trailing-text" : "ok" } as const;
}

// JSON.parse silently overwrites duplicate keys. Scan only after successful
// parsing, decoding escaped names and tracking each nested object separately.
export function hasDuplicateKeys(json: string) {
  const stack: Set<string>[] = [];
  for (const match of json.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    const token = match[0];
    if (token === "{") stack.push(new Set());
    else if (token === "}") stack.pop();
    else {
      let i = match.index! + token.length;
      while (/\s/.test(json[i] ?? "")) i++;
      if (json[i] !== ":") continue;
      const key = JSON.parse(token);
      const keys = stack.at(-1)!;
      if (keys.has(key)) return true;
      keys.add(key);
    }
  }
  return false;
}

function unwrapAction(value: unknown): Record<string, unknown> | null {
  let current: unknown = value;
  for (let i = 0; i < 3; i++) {
    if (!current || typeof current !== "object" || Array.isArray(current))
      return null;
    const obj = current as Record<string, unknown>;
    if (
      [
        "type",
        "targetId",
        "text",
        "potion",
        "agree",
        "direction",
        "strategySummary",
        "assessment",
      ].some((k) => k in obj)
    )
      return obj;
    const keys = Object.keys(obj);
    if (keys.length === 1) {
      current = obj[keys[0]];
      continue;
    }
    return obj;
  }
  return current && typeof current === "object" && !Array.isArray(current)
    ? (current as Record<string, unknown>)
    : null;
}

// Repair only unescaped whitespace in strings and a single trailing comma.
// Do not close strings/braces, infer keys, or take a partial action.
function normalizeSyntax(text: string) {
  let result = "",
    quoted = false,
    previous = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted && ch === "\\" && i + 1 < text.length) {
      result += ch + text[++i];
      continue;
    }
    if (ch === '"') quoted = !quoted;
    if (quoted && /[\r\n\t]/.test(ch)) {
      result += JSON.stringify(ch).slice(1, -1);
      continue;
    }
    if (!quoted && ch === "," && previous && !/[,{\[:]/.test(previous)) {
      let j = i + 1;
      while (j < text.length && /[ \r\n\t]/.test(text[j])) j++;
      if (text[j] === "}" || text[j] === "]") continue;
    }
    if (!quoted && !/\s/.test(ch)) previous = ch;
    result += ch;
  }
  return result;
}

export const JSON_FAILURE = "模型未返回完整 JSON 行动";

export function parseActionResult(raw: string): {action: Record<string, unknown> | null; duplicate: boolean} {
  let text = raw
    .trim()
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1")
    .trim();
  let value = tryJson(text);
  if (value === undefined) {
    const candidate = text.startsWith("[") ? text : firstJsonObject(text);
    if (!candidate) return {action:null,duplicate:false};
    text = normalizeSyntax(candidate);
    value = tryJson(text);
  }
  // Check the exact parsed candidate, including repaired syntax, nested objects
  // and escaped key names. JSON.parse alone silently chooses the last value.
  if (value === undefined) return {action:null,duplicate:false};
  if (hasDuplicateKeys(text)) return {action:null,duplicate:true};
  if (Array.isArray(value) && value.length === 1) value = value[0];
  return {action:unwrapAction(value),duplicate:false};
}

export function parseAction(raw: string): Record<string, unknown> | null {
  return parseActionResult(raw).action;
}

export const LENGTH_FAILURE = "输出达到正文长度上限，未形成完整 JSON；未采纳任何行动";
export const CHOICE_FAILURE = JSON_FAILURE + "（多个候选响应）；未采纳任何选择";
export const DUPLICATE_FAILURE = JSON_FAILURE + "（存在重复 JSON 键）；未采纳任何选择";
export const FINISH_FAILURE = JSON_FAILURE + "（非正常结束）；未采纳任何选择";

export function isJsonOutputFailure(reason: string) {
  return reason.startsWith(JSON_FAILURE) || reason.startsWith("输出达到正文长度上限");
}

// Only fixed categories reach the audit log and any later correction prompt.
export function jsonFailure(raw: string, finish?: string) {
  const reason = !raw.trim()
    ? "正文为空"
    : !raw.includes("{")
    ? "缺少行动对象"
    : !firstJsonObject(raw)
    ? "缺少完整的单一对象"
    : "语法或结构错误";
  const ending =
    finish === "stop"
      ? "stop"
      : finish === "content_filter"
      ? "content_filter"
      : finish
      ? "其他"
      : "未提供";
  return (
    JSON_FAILURE + "（" + reason + "，结束标记 " + ending + "）；未采纳任何选择"
  );
}
