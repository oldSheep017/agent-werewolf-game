/** Extract only the root JSON `text` string; never stream private JSON fields. */
import { ContextOverflow, isOverflow } from "./context-window";
import { MAX_SPEECH_CHARS } from "./engine";
export function speechText(source: string): string {
  const s = source.trimStart().replace(/^```(?:json)?\s*/i, "");
  if (s[0] !== "{") return "";
  function stringAt(start: number) {
    let end = start + 1;
    for (; end < s.length; end++) {
      if (s[end] === '"') {
        try { return {value: JSON.parse(s.slice(start, end + 1)) as string, end: end + 1, complete: true}; }
        catch { return null; }
      }
      if (s[end] === "\\") {
        const escape = end;
        if (end + 1 >= s.length) { end = escape; break; }
        if (s[++end] === "u") {
          if (s.length < end + 5) { end = escape; break; }
          end += 4;
        }
      }
    }
    try { return {value: (JSON.parse(s.slice(start, end) + '"') as string).replace(/[\uD800-\uDBFF]$/, ""), end, complete: false}; }
    catch { return null; }
  }
  const ws = (i: number) => { while (/\s/.test(s[i] ?? "") && i < s.length) i++; return i; };
  let i = 1, result = "", found = false;
  while (i < s.length) {
    i = ws(i); if (s[i] === "}") break;
    if (s[i] !== '"') break;
    const key = stringAt(i); if (!key?.complete) break;
    i = ws(key.end); if (s[i++] !== ":") break; i = ws(i);
    if (s[i] === '"') {
      const value = stringAt(i); if (!value) break;
      if (key.value === "text") { if (found) return ""; found = true; result = value.value; }
      if (!value.complete) break; i = value.end;
    } else {
      // Skip arbitrary nested values while respecting their quoted strings.
      let depth = 0;
      for (; i < s.length; i++) {
        if (s[i] === '"') { const v = stringAt(i); if (!v?.complete) return result; i = v.end - 1; continue; }
        if ((s[i] === "," || s[i] === "}") && depth === 0) break;
        if (s[i] === "{" || s[i] === "[") depth++;
        if (s[i] === "}" || s[i] === "]") depth--;
      }
    }
    i = ws(i); if (s[i] !== ",") break; i++;
  }
  return [...result].slice(0, MAX_SPEECH_CHARS).join("");
}
export type CompletionBody = {
  choices?: {message?: {content?: string}; finish_reason?: string}[];
  usage?: {prompt_tokens?: number; completion_tokens?: number};
};
export async function readCompletion(response: Response, onText?: (text: string) => void): Promise<CompletionBody> {
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    const body = await response.json() as CompletionBody;
    if ("error" in body && isOverflow(JSON.stringify(body.error))) throw new ContextOverflow();
    const text = speechText(body.choices?.[0]?.message?.content ?? "");
    if (text) onText?.(text);
    return body;
  }
  if (!response.body) throw new Error("流式响应没有正文");
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let pending = "", content = "", finish: string | undefined, usage: CompletionBody["usage"], done = false, lastText = "";
  const event = (block: string) => {
    const data = block.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5).trimStart()).join("\n");
    if (!data) return;
    if (data.trim() === "[DONE]") { done = true; return; }
    const x = JSON.parse(data);
    if (x.error && isOverflow(JSON.stringify(x.error))) throw new ContextOverflow();
    if (x.error) throw new Error("流式接口返回异常");
    if (x.usage) usage = x.usage;
    const choice = x.choices?.[0];
    if (typeof choice?.delta?.content === "string") content += choice.delta.content;
    if (content.length > 64000) throw new Error("流式正文超过安全长度");
    if (choice?.finish_reason) finish = choice.finish_reason;
    // reasoning_content is intentionally neither emitted nor stored.
    const next = speechText(content);
    if (next !== lastText) { lastText = next; onText?.(next); }
  };
  try {
    while (!done) {
      const chunk = await reader.read();
      if (chunk.done) { pending += decoder.decode(); break; }
      pending += decoder.decode(chunk.value, {stream: true});
      pending = pending.replace(/\r\n/g, "\n");
      if (pending.length > 100000) throw new Error("流式事件超过安全长度");
      let end: number;
      while ((end = pending.indexOf("\n\n")) >= 0) { const block = pending.slice(0, end); pending = pending.slice(end + 2); event(block); if (done) break; }
    }
    if (pending.trim() && !done) event(pending);
    if (!done) throw new Error("流式响应中断，未完成行动");
    return {choices: [{message: {content}, finish_reason: finish}], usage};
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
