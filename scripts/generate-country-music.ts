/** A mellow, original country-inspired loop using synthesized plucked strings. */
import { writeFileSync } from "node:fs";
const rate = 44100, beat = 60 / 68, bars = 12;
const length = Math.round(rate * beat * 4 * bars);
const left = new Float64Array(length), right = new Float64Array(length);
let seed = 5319;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
function pluck(midi: number, at: number, duration: number, gain: number, pan: number) {
  const hz = 440 * 2 ** ((midi - 69) / 12);
  const n = Math.max(2, Math.round(rate / hz));
  const delay = new Float64Array(n);
  let previous = 0;
  for (let i = 0; i < n; i++) { const v = random(); delay[i] = v * .75 + previous * .25; previous = v; }
  let index = 0, last = 0;
  const offset = Math.round(at * rate), count = Math.round(duration * rate);
  for (let i = 0; i < count; i++) {
    const sample = delay[index];
    delay[index] = (sample + last) * .5 * .9985;
    last = sample; index = (index + 1) % n;
    const t = i / rate;
    const env = Math.min(1, t * 120) * Math.exp(-t * .9) * Math.min(1, (duration - t) * 8);
    const v = sample * env * gain;
    const pos = (offset + i) % length;
    left[pos] += v * (1 - pan * .35); right[pos] += v * (1 + pan * .35);
    const echo = (pos + Math.round(.18 * rate)) % length;
    left[echo] += v * .09; right[echo] += v * .12;
  }
}
// A soft synthesized whistle answers the guitar occasionally.
function whistle(midi: number, at: number, duration: number) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const count = Math.round(duration * rate), offset = Math.round(at * rate);
  let phase = 0;
  for (let i = 0; i < count; i++) {
    const t = i / rate;
    const breath = Math.min(1, t / .13, (duration - t) / .18);
    phase += 2 * Math.PI * frequency * (1 + .002 * Math.sin(2 * Math.PI * 4.2 * t)) / rate;
    const sample = (Math.sin(phase) + .06 * Math.sin(2 * phase)) * Math.max(0, breath) * .038;
    const pos = (offset + i) % length;
    left[pos] += sample * .8; right[pos] += sample;
  }
}
// G, C, G, D: warm alternating bass with a gently buoyant pulse.
const chords = [[43,50,55,59,62,67],[48,52,55,60,64,67],[43,50,55,59,62,67],[50,54,57,62,66,69]];
for (let bar = 0; bar < bars; bar++) {
  const chord = chords[bar % 4], base = bar * 4 * beat;
  const pattern = [0,3,2,4,1,3,2,4];
  for (let i = 0; i < pattern.length; i++) {
    const bass = i === 0 || i === 4;
    pluck(chord[pattern[i]] - (bass ? 2 : 5), base + i * beat / 2, bass ? 1.9 : 1.6, bass ? .24 : (i % 2 ? .16 : .13), bass ? -.12 : .18);
  }
  if (bar % 4 === 1) {
    whistle(67, base + beat, beat * .65);
    whistle(69, base + beat * 1.8, beat * .65);
    whistle(67, base + beat * 2.6, beat * .8);
  } else if (bar % 4 === 3) {
    whistle(66, base + beat * 1.5, beat * .7);
    whistle(62, base + beat * 2.4, beat * .85);
  }
}
const wav = Buffer.alloc(44 + length * 4);
wav.write('RIFF'); wav.writeUInt32LE(36 + length * 4, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 4, 28); wav.writeUInt16LE(4, 32);
wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(length * 4, 40);
for (let i = 0; i < length; i++) {
  wav.writeInt16LE(Math.round(Math.tanh(left[i] * 1.6) * 28000), 44 + i * 4);
  wav.writeInt16LE(Math.round(Math.tanh(right[i] * 1.6) * 28000), 46 + i * 4);
}
writeFileSync('assets/audio-wav/day-country-guitar-v4.wav', wav);
console.log(`Country guitar loop: ${(length / rate).toFixed(1)} seconds`);
