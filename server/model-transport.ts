import type { RequestTiming } from "./model-timeout";

// Only the HTTP adapter can identify a transport failure. Do not decide to
// resend from an arbitrary error string or a provider's response body.
export class StreamInterrupted extends Error {
  constructor() {
    super("流式响应中断，未完成行动");
  }
}

export type TransientKind =
  | "connection"
  | "stream"
  | "http408"
  | "http502"
  | "http503"
  | "http504";

export class TransientFailure extends Error {
  constructor(
    readonly kind: TransientKind,
    readonly timing: RequestTiming,
    readonly delayMs = 0
  ) {
    super(
      kind === "stream"
        ? "流式响应中断，未完成行动"
        : kind === "connection"
        ? "模型网络连接暂时中断"
        : `模型接口返回 HTTP ${kind.slice(4)}，服务暂时不可用`
    );
    this.name = "TransientFailure";
  }
}

export function interruptedConnection(error: unknown) {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return [
    "ECONNRESET",
    "ETIMEDOUT",
    "EPIPE",
    "EAI_AGAIN",
    "UND_ERR_SOCKET",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
  ].includes(e?.cause?.code ?? e?.code ?? "");
}

// Never retry earlier than the server asked. Long or unparseable advice
// requires a pause rather than leaving a table waiting indefinitely.
export function temporaryHttpFailure(
  response: Response,
  timing: RequestTiming
) {
  const status = response.status;
  if (status !== 408 && status !== 502 && status !== 503 && status !== 504)
    return;
  const advice = response.headers.get("retry-after")?.trim();
  const delayMs =
    advice === undefined
      ? 0
      : /^\d+$/.test(advice)
      ? Number(advice) * 1000
      : /GMT$/i.test(advice)
      ? Math.max(0, Date.parse(advice) - Date.now())
      : NaN;
  if (!Number.isFinite(delayMs) || delayMs > 5000) return;
  return new TransientFailure(`http${status}`, timing, delayMs);
}

// Aborting fetch asks the transport to stop. Bound the caller's wait too:
// a stream reader or a proxy can settle later than the abort notification.
export async function waitForTransport<T>(
  signal: AbortSignal,
  pending: Promise<T>
): Promise<T> {
  let abort!: () => void;
  const deadline = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([deadline, pending]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

// Some gateways resolve fetch after cancellation. Dispose of that response
// even though the caller has already stopped waiting for the headers.
export async function fetchModel(url: URL, init: RequestInit & { signal: AbortSignal }) {
  const { signal } = init;
  signal.throwIfAborted();
  const pending = fetch(url, init).then(response => {
    if (signal.aborted) {
      void response.body?.cancel().catch(() => {});
      signal.throwIfAborted();
    }
    return response;
  });
  return waitForTransport(signal, pending);
}
