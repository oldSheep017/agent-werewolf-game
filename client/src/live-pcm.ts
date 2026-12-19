import { speechTempo } from "./voice-tempo";
import { speechUrl } from "../../shared/voices";

// Fetch boundaries can split a 16-bit sample. Schedule buffers on the audio
// clock, independently of the UI timer, and don't advance subtitles in gaps.
export function livePcm(
  id: string,
  estimate: number,
  progress: (fraction: number, seconds: number, level:number) => void,
  ended: () => void,
  failed: () => void,
  rate = 1
) {
  const stretch=speechTempo(24000,rate);
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  const request = new AbortController();
  let total = 0,
    end = 0,
    played = 0,
    complete = false,
    closed = false;
  const queue: { start: number; duration: number; samples:Float32Array }[] = [];
  const timer = setInterval(() => {
    const now = ctx.currentTime;
    while (queue.length && now >= queue[0].start + queue[0].duration)
      played += queue.shift()!.duration;
    const elapsed =
      played + (queue.length ? Math.max(0, now - queue[0].start) : 0);
    const current=queue[0];
    const level=current ? sampleLevel(current.samples,now-current.start) : 0;
    if (elapsed > 0)
      progress(
        complete
          ? elapsed / total
          : Math.min(0.92, elapsed / Math.max(estimate/rate, total)),
        elapsed*rate,level
      );
    if (complete && now >= end && !closed) {
      stop();
      ended();
    }
  }, 60);
  function stop() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    request.abort();
    void ctx.close().catch(() => {});
  }
  async function run() {
    if (ctx.state !== "running") {
      const timeout = setTimeout(() => {
        if (!closed) {
          stop();
          failed();
        }
      }, 1000);
      try {
        await ctx.resume();
      } finally {
        clearTimeout(timeout);
      }
    }
    if (closed) return;
    const r = await fetch(speechUrl(id) + "&pcm=1", { signal: request.signal });
    if (!r.ok || !r.body) throw Error();
    const reader = r.body.getReader();
    let tail = new Uint8Array(0);
    while (!closed) {
      const { value, done } = await reader.read();
      if (closed) return;
      const bytes = new Uint8Array(tail.length + (value?.length ?? 0));
      bytes.set(tail);
      if (value) bytes.set(value, tail.length);
      const count = Math.floor(bytes.length / 2);
      if (!done && count < 1200) {
        tail = bytes;
        continue;
      }
      tail = bytes.slice(count * 2);
      const pcm = new DataView(bytes.buffer);
      const raw = new Float32Array(count);
      for (let i = 0; i < count; i++)
        raw[i] = pcm.getInt16(2 * i, true) / 32768;
      const samples=stretch(raw,done);
      if (samples.length) {
        const audio = ctx.createBuffer(1, samples.length, 24000);
        audio.getChannelData(0).set(samples);
        const source = ctx.createBufferSource();
        source.buffer = audio;
        source.connect(gain);
        const start = Math.max(end, ctx.currentTime + (total ? 0.025 : 0.12));
        queue.push({ start, duration: audio.duration, samples });
        source.start(start);
        end = start + audio.duration;
        total += audio.duration;
      }
      if (done) {
        if (!total || tail.length) throw Error();
        complete = true;
        break;
      }
    }
  }
  void run().catch(() => {
    if (!closed) {
      stop();
      failed();
    }
  });
  return {
    stop,
    volume: (value: number) => {
      gain.gain.value = value;
    },
  };
}

// Measure the audible window, not the latest network chunk. Gaps must read as silence.
export function sampleLevel(samples:Float32Array, offset:number) {
  const start=Math.floor(offset*24000);
  if(start<0 || start>=samples.length) return 0;
  const end=Math.min(samples.length,start+960);
  let energy=0;
  for(let i=start;i<end;i++) energy+=samples[i]*samples[i];
  return Math.sqrt(energy/(end-start));
}
