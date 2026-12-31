/** Extract only the root JSON `text` string; never stream private JSON fields. */
import { StreamInterrupted } from "./model-transport";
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
  multipleChoices?: boolean;
  choices?: {index?: number; message?: {content?: string}; finish_reason?: string}[];
  usage?: {prompt_tokens?: number; completion_tokens?: number; total_tokens?: number};
};
export function multipleActionChoices(body: CompletionBody) {
  return !!body.multipleChoices || (body.choices?.length ?? 0) > 1 ||
    (body.choices?.[0]?.index != null && body.choices[0].index !== 0);
}
// Count decoded HTTP body bytes even when Content-Length is absent or compressed.
// A slow upstream cancellation must never delay an already completed action.
async function* chunks(response: Response, signal?: AbortSignal, onBytes?: (bytes: Uint8Array) => void) {
  if (!response.body) throw new Error("模型响应没有正文");
  const reader = response.body.getReader();
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", abort, { once: true });
  let bytes = 0;
  try {
    signal?.throwIfAborted();
    while (true) {
      const chunk = await reader.read();
      signal?.throwIfAborted();
      if (chunk.done) return;
      onBytes?.(chunk.value);
      bytes += chunk.value.byteLength;
      if (bytes > 8 * 1024 * 1024) throw new Error("模型响应超过安全长度");
      yield chunk.value;
    }
  } finally {
    signal?.removeEventListener("abort", abort);
    abort();
    reader.releaseLock();
  }
}

export async function readModelText(response: Response, signal?: AbortSignal, onBytes?: (bytes: Uint8Array) => void) {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of chunks(response, signal, onBytes))
    text += decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
}

export async function readCompletion(response: Response, onText?: (text: string) => void, onContent?: () => void, signal?: AbortSignal, onBytes?: (bytes: Uint8Array) => void): Promise<CompletionBody> {
  if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/event-stream") {
    const body = JSON.parse(await readModelText(response, signal, onBytes)) as CompletionBody;
    if ("error" in body && isOverflow(JSON.stringify(body.error))) throw new ContextOverflow();
    const content = body.choices?.[0]?.message?.content ?? "";
    if (typeof content !== "string" || content.length > 64000) throw new Error("模型正文格式或长度异常");
    if (content) onContent?.();
    const text = speechText(content);
    if (text && !multipleActionChoices(body)) onText?.(text);
    return body;
  }
  const decoder = new TextDecoder();
  let pending = "", content = "", finish: string | undefined, usage: CompletionBody["usage"], done = false, lastText = "";
  let multipleChoices = false;
  const event = (block: string) => {
    const data = block.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5).trimStart()).join("\n");
    if (!data) return;
    if (data.trim() === "[DONE]") { done = true; return; }
    const x = JSON.parse(data);
    if (x.error && isOverflow(JSON.stringify(x.error))) throw new ContextOverflow();
    if (x.error) throw new Error("流式接口返回异常");
    if (x.usage) usage = x.usage;
    const choice = x.choices?.[0];
    if (x.choices?.length > 1 || (choice?.index != null && choice.index !== 0)) multipleChoices = true;
    if (!multipleChoices && typeof choice?.delta?.content === "string" && choice.delta.content.length) {
      onContent?.();
      content += choice.delta.content;
    }
    if (content.length > 64000) throw new Error("流式正文超过安全长度");
    if (choice?.finish_reason != null && (finish === undefined || finish === "stop"))
      finish = choice.finish_reason;
    // Never let a later stop overwrite an earlier explicit truncation/filter.
    // Keep reasoning_content out of gameplay, captions and game archives.
    const next = speechText(content);
    if (!multipleChoices && next !== lastText) { lastText = next; onText?.(next); }
  };
  for await (const chunk of chunks(response, signal, onBytes)) {
    pending += decoder.decode(chunk, { stream: true });
    pending = pending.replace(/\r\n/g, "\n");
    let end: number;
    while ((end = pending.indexOf("\n\n")) >= 0) {
      if (end > 100000) throw new Error("流式事件超过安全长度");
      event(pending.slice(0, end));
      pending = pending.slice(end + 2);
      if (done) break;
    }
    if (done) break;
    if (pending.length > 100000) throw new Error("流式事件超过安全长度");
  }
  pending += decoder.decode();
  if (pending.trim() && !done) {
    try { event(pending); }
    catch (error) {
      // An unterminated final event may end mid-JSON. Complete malformed
      // events still fail immediately in the loop above.
      if (error instanceof SyntaxError) throw new StreamInterrupted();
      throw error;
    }
  }
  if (!done) throw new StreamInterrupted();
  return {choices: [{message: {content}, finish_reason: finish}], usage, ...(multipleChoices ? {multipleChoices} : {})};
}
