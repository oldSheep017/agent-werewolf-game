import type { ServerResponse } from "node:http";

// Bailian HTTP SSE returns 24 kHz mono signed little-endian PCM, then a final URL.
export async function collectPcm(
  response: Response,
  publish: (pcm: Buffer) => void,
  limit: number
) {
  if (!response.body) throw Error("没有语音流");
  const parts: Buffer[] = [];
  let size = 0,
    buffer = "",
    done = false;
  function line(raw: string) {
    if (!raw.startsWith("data:")) return;
    const json = raw.slice(5).trim();
    if (!json || json === "[DONE]") return;
    const { output, code } = JSON.parse(json);
    if (code || !output) throw Error("语音合成中断");
    const data = output.audio?.data;
    if (data) {
      const pcm = Buffer.from(data, "base64");
      size += pcm.length;
      if (!pcm.length || size + 44 > limit) throw Error("语音片段异常");
      parts.push(pcm);
      publish(pcm);
    }
    if (output.finish_reason === "stop" || output.audio?.url) done = true;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    while (!done) {
      const result = await reader.read();
      if (result.done) break;
      const lines = (buffer + result.value).split("\n");
      buffer = lines.pop()!;
      if (buffer.length > limit * 2) throw Error("语音片段过长");
      for (const raw of lines) line(raw);
    }
    if (!done) line(buffer);
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!done || !size || size % 2) throw Error("语音流不完整");
  const header = Buffer.from(
    "524946460000000057415645666d74201000000001000100c05d000080bb0000020010006461746100000000",
    "hex"
  );
  header.writeUInt32LE(size + 36, 4);
  header.writeUInt32LE(size, 40);
  return Buffer.concat([header, ...parts]);
}

// A viewer joining after the first packet receives the prefix too. Never let a
// stalled viewer block the provider or grow the response queue indefinitely.
export class PcmFeed {
  private parts: Buffer[] = [];
  private viewers = new Set<ServerResponse>();
  attach(res: ServerResponse) {
    for (const part of this.parts) res.write(part);
    this.viewers.add(res);
    res.once("close", () => this.viewers.delete(res));
  }
  push(part: Buffer) {
    this.parts.push(part);
    for (const res of this.viewers) res.write(part);
  }
  close(ok: boolean) {
    for (const res of this.viewers) ok ? res.end() : res.destroy();
    this.viewers.clear();
  }
}
