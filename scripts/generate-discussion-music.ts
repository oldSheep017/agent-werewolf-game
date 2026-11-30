/** Original synthesized discussion loop, 16 bars at 110 BPM. */
import { writeFileSync } from 'node:fs';
const rate = 44100, beat = 60 / 110, bars = 16;
const length = Math.round(bars * 4 * beat * rate);
const left = new Float64Array(length), right = new Float64Array(length);
let seed = 20261029;
const noise = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
function add(sample: number, at: number, pan = 0) {
  const i = (at % length + length) % length;
  left[i] += sample * (1 - pan * .35); right[i] += sample * (1 + pan * .35);
}
// Soft electric-piano-like tones with a rounded attack and short decay.
function pluck(note: number, at: number, duration: number, gain: number, pan: number) {
  const f = hz(note), offset = Math.round(at * rate);
  for (let i = 0; i < duration * rate; i++) {
    const t = i / rate;
    const envelope = Math.min(1, t / .045) * Math.exp(-t * 3.1) * Math.min(1, (duration - t) * 9);
    const tone = Math.sin(2 * Math.PI * f * t) + .12 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 4);
    add(tone * envelope * gain * .48, offset + i, pan);
  }
}
// Rounded flute-like lead: gentle onset, mostly fundamental, no sharp transient.
function softFlute(note: number, at: number, duration: number, gain: number) {
  const f = hz(note), offset = Math.round(at * rate);
  for (let i = 0; i < duration * rate; i++) {
    const t = i / rate;
    const env = Math.min(1, t / .10, (duration - t) / .14);
    const phase = 2 * Math.PI * f * t + .012 * Math.sin(2 * Math.PI * 4 * t);
    const tone = Math.sin(phase) + .08 * Math.sin(2 * phase);
    add(tone * Math.max(0, env) * gain, offset + i, -.2);
  }
}
function mallet(note: number, at: number, duration: number, gain: number, bright = false) {
  const f = hz(note), offset = Math.round(at * rate);
  for (let i = 0; i < duration * rate; i++) {
    const t = i / rate;
    const env = Math.min(1, t * 120) * Math.exp(-t * (bright ? 4.5 : 6)) * Math.min(1,(duration-t)*15);
    const tone = Math.sin(2*Math.PI*f*t) + (bright ? .2 : .16)*Math.sin(2*Math.PI*f*(bright ? 2.76 : 3.95)*t)*Math.exp(-t*7);
    add(tone * env * gain, offset + i, bright ? .45 : -.3);
  }
}
function drum(at: number, kind: 'kick'|'hat'|'rim', gain: number) {
  const duration = kind === 'kick' ? .15 : kind === 'rim' ? .055 : .025, offset = Math.round(at*rate);
  let phase = 0, previous = 0;
  for (let i=0; i<duration*rate; i++) {
    const t=i/rate; let v: number;
    if (kind === 'kick') { phase += 2*Math.PI*(70+85*Math.exp(-t*35))/rate; v=Math.sin(phase)*Math.exp(-t*28); }
    else { const n=noise(); v=(n-previous*.8)*Math.exp(-t*(kind==='hat'?170:65)); previous=n; }
    add(v*gain,offset+i,kind==='hat'?.25:0);
  }
}
// D minor with bright F and C major chords; leave generous gaps for speech.
const chords = [[50,57,62,65],[46,53,58,62],[48,55,60,64],[45,52,57,60]];
const melody = [[74,77,76,74],[77,74,72,74],[76,72,74,76],[72,69,72,74]];
for (let bar=0; bar<bars; bar++) {
  const base=bar*4*beat, chord=chords[bar%4], layer=bar<2?.65:1;
  for (let k=0;k<4;k++) {
    pluck(chord[k%2]-12,base+k*beat,beat*.7,.11*layer,-.15);
    if (k%2===0) drum(base+k*beat,'kick',.045*layer);
    if (k%2===1) drum(base+k*beat,'rim',.016*layer);
  }
  for (const [index,step] of [[2,.5],[1,1.5],[3,2.5],[1,3.5]] as const)
    pluck(chord[index],base+step*beat,beat*.72,.105*layer,.3);
  if (bar>=2) {
    for (const [i,step] of [[0,.75],[1,1.75],[2,2.75]] as const)
      softFlute(melody[bar%4][i]-12,base+step*beat,beat*.65,.016);
    for (let step=0;step<8;step++) drum(base+step*beat/2,'hat',step%2?.008:.011);
  }
  if (bar>=6 && bar%4===3) softFlute(melody[bar%4][3]-12,base+3.2*beat,beat*.7,.012);
}
const wav=Buffer.alloc(44+length*4);wav.write('RIFF');wav.writeUInt32LE(36+length*4,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(length*4,40);
for(let i=0;i<length;i++){wav.writeInt16LE(Math.round(Math.tanh(left[i]*1.5)*28000),44+i*4);wav.writeInt16LE(Math.round(Math.tanh(right[i]*1.5)*28000),46+i*4);}
writeFileSync('assets/audio-wav/day-discussion-v3.wav',wav);
console.log(`Discussion loop: ${(length/rate).toFixed(1)} seconds, 110 BPM, 16 bars`);
