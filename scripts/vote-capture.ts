import { closeSync, openSync, writeFileSync } from "node:fs";

// Persist the decoded HTTP body before parsing, including malformed or partial SSE.
export async function captureResponse(response: Response, path: string, signal: AbortSignal) {
  const fd = openSync(path, "wx", 0o600);
  const reader = response.body?.getReader();
  const cancel = () => { void reader?.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    let bytes = 0;
    signal.throwIfAborted();
    while (reader) {
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 8 * 1024 * 1024) throw Error("response-limit");
      writeFileSync(fd, chunk.value);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader?.releaseLock();
    closeSync(fd);
  }
}
