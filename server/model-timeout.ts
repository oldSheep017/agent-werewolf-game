// Relative milliseconds only. Never keep request headers or partial model output.
export type RequestTiming = {
  timeoutMs: number;
  headersMs?: number;
  firstContentMs?: number;
  lastContentMs?: number;
};
export function timeoutPhase(t: RequestTiming) {
  if (t.headersMs === undefined) return "等待响应头";
  if (t.firstContentMs === undefined) return "等待首段正文";
  return "接收正文或结束标记";
}

// Only an expired local deadline creates this error. Cancellation, HTTP errors
// and unknown network failures must never be mistaken for permission to resend.
export class ModelTimeout extends Error {
  readonly timing: RequestTiming;
  constructor(timing: RequestTiming) {
    const kind = timing.headersMs === undefined ? "请求" : "流式请求";
    super(
      `模型${kind}超时（${timing.timeoutMs / 1000}秒，${timeoutPhase(timing)}）`
    );
    this.name = "ModelTimeout";
    this.timing = { ...timing };
  }
}
