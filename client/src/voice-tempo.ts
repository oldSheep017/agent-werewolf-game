// Waveform-similarity overlap-add for mono PCM. Choose a matching splice near
// each absolute source position, so network chunk boundaries never set the pace.
export function speechTempo(sampleRate: number, rate: number) {
  const hop = Math.round(sampleRate * 0.015);
  const radius = Math.round(sampleRate * 0.006);
  const stride = Math.max(1, Math.round(sampleRate / 8000));
  let buffer = new Float32Array(0);
  let base = 0,
    emitted = 0;
  let tail: Float32Array | undefined;
  return (samples: Float32Array, final = false) => {
    if (rate === 1) return samples;
    const input = new Float32Array(buffer.length + samples.length);
    input.set(buffer);
    input.set(samples, buffer.length);
    const total = base + input.length;
    const target = Math.round(total / rate);
    const out = new Float32Array(Math.max(0, target - emitted));
    let written = 0;
    while (written < out.length) {
      const center = Math.round(emitted * rate) - base;
      if (!final && center + radius + 2 * hop > input.length) break;
      const count = Math.min(hop, out.length - written);
      let start = Math.min(center, input.length - count);
      if (tail && count === hop && center + hop * 2 <= input.length) {
        let best = Infinity;
        const hi = Math.min(center + radius, input.length - hop * 2);
        for (let k = Math.max(0, center - radius); k <= hi; k++) {
          let diff = 0;
          for (let j = 0; j < hop; j += stride) {
            const d = tail[j] - input[k + j];
            diff += d * d;
            if (diff >= best) break;
          }
          if (diff < best) {
            best = diff;
            start = k;
          }
        }
      }
      for (let j = 0; j < count; j++) {
        const mix = tail ? j / count : 1;
        out[written + j] =
          (tail?.[j] ?? 0) * (1 - mix) + input[start + j] * mix;
      }
      tail = input.slice(start + hop, start + hop * 2);
      emitted += count;
      written += count;
    }
    const discard = Math.max(0, Math.round(emitted * rate) - base - radius);
    buffer = input.slice(discard);
    base += discard;
    return out.subarray(0, written);
  };
}
