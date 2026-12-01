/**
 * 村庄主题的两段原创循环：白天讨论、夜里月光。
 * 纯本地合成，不用外部歌曲、录音或采样。输出到 assets/audio-wav/。
 */
import { mkdirSync, writeFileSync } from "node:fs";

const rate = 44100;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function render(night: boolean) {
  const bpm = night ? 66 : 96;
  const beat = 60 / bpm;
  const bars = night ? 8 : 16;
  const length = Math.round(bars * 4 * beat * rate);
  const left = new Float64Array(length);
  const right = new Float64Array(length);

  function add(sample: number, at: number, pan = 0) {
    const i = (at % length + length) % length;
    left[i] += sample * (1 - pan * 0.4);
    right[i] += sample * (1 + pan * 0.4);
  }

  function pluck(midi: number, at: number, duration: number, gain: number, pan: number) {
    const freq = hz(midi);
    const offset = Math.round(at * rate);
    const n = Math.floor(duration * rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const env = Math.min(1, t / 0.012) * Math.exp(-t * 4.2);
      const tone = Math.sin(2 * Math.PI * freq * t) + 0.22 * Math.sin(4 * Math.PI * freq * t) * Math.exp(-t * 6);
      add(tone * env * gain, offset + i, pan);
    }
  }

  function flute(midi: number, at: number, duration: number, gain: number) {
    const freq = hz(midi);
    const offset = Math.round(at * rate);
    const n = Math.floor(duration * rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const env = Math.min(1, t / 0.09, (duration - t) / 0.14);
      const phase = 2 * Math.PI * freq * t + 0.015 * Math.sin(2 * Math.PI * 4.6 * t);
      const tone = Math.sin(phase) + 0.06 * Math.sin(2 * phase);
      add(tone * Math.max(0, env) * gain, offset + i, -0.25);
    }
  }

  function bell(midi: number, at: number, duration: number, gain: number) {
    const freq = hz(midi);
    const offset = Math.round(at * rate);
    const n = Math.floor(duration * rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const env = Math.min(1, t / 0.02) * Math.exp(-t * 1.15);
      const tone = Math.sin(2 * Math.PI * freq * t) + 0.18 * Math.sin(2 * Math.PI * freq * 2.01 * t) * Math.exp(-t * 2.4);
      add(tone * env * gain, offset + i, 0.2);
    }
  }

  function pad(midi: number, at: number, duration: number, gain: number) {
    const freq = hz(midi);
    const offset = Math.round(at * rate);
    const n = Math.floor(duration * rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const u = i / n;
      const env = Math.sin(Math.PI * u) ** 2;
      const tone = Math.sin(2 * Math.PI * freq * t) + 0.3 * Math.sin(2 * Math.PI * freq * 1.003 * t);
      add((tone / 1.3) * env * gain, offset + i, 0.15);
    }
  }

  const dayChords = [
    [55, 59, 62, 67],
    [52, 55, 59, 64],
    [48, 52, 55, 60],
    [50, 54, 57, 62],
  ];
  const dayRoots = [43, 40, 36, 38];
  const dayMelody = [
    [74, 71, 67, 69, 71, 74],
    [76, 74, 71, 67, 69, 71],
    [76, 79, 76, 74, 72, 74],
    [78, 76, 74, 71, 69, 67],
    [79, 76, 74, 71, 74, 79],
    [76, 79, 76, 74, 76, 72],
    [71, 74, 76, 74, 71, 67],
    [69, 66, 67, 69, 71, 67],
  ];
  const nightChords = [
    [50, 53, 57, 62],
    [46, 50, 53, 58],
    [41, 45, 48, 53],
    [48, 52, 55, 60],
    [50, 53, 57, 62],
    [43, 46, 50, 55],
    [46, 50, 53, 58],
    [45, 49, 52, 57],
  ];
  const nightMelody: Array<[number, number, number, number]> = [
    [69, 0, 0, 3.6],
    [74, 1, 0, 1.8],
    [72, 1, 2, 1.6],
    [77, 2, 0, 2.6],
    [74, 2, 3, 0.8],
    [76, 3, 0, 3.4],
    [74, 4, 0, 1.8],
    [69, 4, 2, 1.6],
    [70, 5, 0, 3.4],
    [69, 6, 0.5, 1.4],
    [67, 6, 2.2, 1.4],
    [69, 7, 0.2, 2.8],
  ];

  if (!night) {
    for (let bar = 0; bar < bars; bar++) {
      const chord = dayChords[Math.floor(bar / 2) % 4]!;
      const root = dayRoots[Math.floor(bar / 2) % 4]!;
      const start = bar * 4 * beat;
      for (const tone of chord) pad(tone, start, beat * 4, 0.028);
      pluck(root, start, beat * 0.9, 0.11, 0);
      pluck(root + 7, start + beat * 2, beat * 0.7, 0.07, 0);
      const steps: Array<[number, number]> = [
        [0, 0],
        [2, 1.5],
        [1, 2.5],
        [3, 3.5],
      ];
      for (const [index, step] of steps) pluck(chord[index]! + 12, start + step * beat, beat * 0.45, 0.045, 0.35);
      if (bar % 2 === 0) {
        const phrase = dayMelody[bar / 2]!;
        for (let i = 0; i < phrase.length; i++) {
          const step = (i % 3) + (i < 3 ? 0 : 4);
          flute(phrase[i]!, start + step * beat, beat * 0.82, 0.085);
        }
      }
    }
  } else {
    for (let bar = 0; bar < bars; bar++) {
      const chord = nightChords[bar]!;
      const start = bar * 4 * beat;
      for (const tone of chord) pad(tone, start, beat * 4, 0.04);
      pad(chord[0]! - 12, start, beat * 4, 0.055);
      bell(chord[2]! + 12, start + beat * 2.5, beat * 2.2, 0.03);
    }
    for (const [midi, bar, step, dur] of nightMelody) {
      bell(midi, (bar * 4 + step) * beat, dur * beat, 0.1);
    }
  }

  const wav = Buffer.alloc(44 + length * 4);
  wav.write("RIFF");
  wav.writeUInt32LE(36 + length * 4, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(length * 4, 40);
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const gain = peak > 0 ? 0.82 / peak : 1;
  for (let i = 0; i < length; i++) {
    const l = Math.tanh(left[i] * gain);
    const r = Math.tanh(right[i] * gain);
    wav.writeInt16LE(Math.round(l * 30000), 44 + i * 4);
    wav.writeInt16LE(Math.round(r * 30000), 46 + i * 4);
  }
  return { wav, seconds: length / rate, peak };
}

mkdirSync("assets/audio-wav", { recursive: true });
for (const night of [false, true]) {
  const name = night ? "night-village-v1" : "day-village-v1";
  const { wav, seconds, peak } = render(night);
  writeFileSync(`assets/audio-wav/${name}.wav`, wav);
  console.log(`${name}: ${seconds.toFixed(2)}s, peak ${peak.toFixed(3)}`);
}
