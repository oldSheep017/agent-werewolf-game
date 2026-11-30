/** Original synthesized discussion loop, 16 bars at 110 BPM. */
import { readFileSync, writeFileSync } from 'node:fs';
const rate = 44100, beat = 60 / 90, bars = 16;
const length = Math.round(bars * 4 * beat * rate);
const left = new Float64Array(length), right = new Float64Array(length);
let seed = 20261029;
const noise = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
function add(sample: number, at: number, pan = 0) {
  const i = (at % length + length) % length;
  left[i] += sample * (1 - pan * .35); right[i] += sample * (1 + pan * .35);
}
// Play the macOS General MIDI sampled instrument bank, instead of synthetic waves.
const bank = readFileSync('/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls');
type Chunk = {id:string; type:string; p:number; size:number};
function chunks(start:number, end:number):Chunk[] {
  const out:Chunk[]=[];
  for(let p=start;p+8<=end;) { const id=bank.toString('ascii',p,p+4), size=bank.readUInt32LE(p+4); if(p+8+size>end) break;
    out.push({id,type:id==='LIST'?bank.toString('ascii',p+8,p+12):'',p,size}); p+=8+size+(size%2); }
  return out;
}
const top=chunks(12,bank.length), instrumentList=top.find(c=>c.type==='lins')!, waveList=top.find(c=>c.type==='wvpl')!;
const instruments=chunks(instrumentList.p+12,instrumentList.p+8+instrumentList.size);
const waves=chunks(waveList.p+12,waveList.p+8+waveList.size);
function sampleNote(program:number, note:number, at:number, duration:number, gain:number, pan:number) {
  const instrument=instruments.find(c=>{ const head=chunks(c.p+12,c.p+8+c.size).find(x=>x.id==='insh'); return head && bank.readUInt32LE(head.p+12)===0 && bank.readUInt32LE(head.p+16)===program; });
  if(!instrument) throw new Error('Missing MIDI instrument '+program);
  const regionsList=chunks(instrument.p+12,instrument.p+8+instrument.size).find(c=>c.type==='lrgn')!;
  const region=chunks(regionsList.p+12,regionsList.p+8+regionsList.size).find(c=>{const h=chunks(c.p+12,c.p+8+c.size).find(x=>x.id==='rgnh')!;return note>=bank.readUInt16LE(h.p+8)&&note<=bank.readUInt16LE(h.p+10);});
  if(!region) throw new Error('No sample for note '+note);
  const rc=chunks(region.p+12,region.p+8+region.size), link=rc.find(c=>c.id==='wlnk')!, ws=rc.find(c=>c.id==='wsmp')!;
  const wave=waves[bank.readUInt32LE(link.p+16)], wc=chunks(wave.p+12,wave.p+8+wave.size), fmt=wc.find(c=>c.id==='fmt ')!, data=wc.find(c=>c.id==='data')!;
  const sampleRate=bank.readUInt32LE(fmt.p+12), bits=bank.readUInt16LE(fmt.p+22), channels=bank.readUInt16LE(fmt.p+10);
  if(channels!==1 || ![8,16].includes(bits)) throw new Error('Unsupported sampled instrument format');
  const bytes=bits/8, frames=Math.floor(data.size/bytes), root=bank.readUInt16LE(ws.p+12), fine=bank.readInt16LE(ws.p+14), loops=bank.readUInt32LE(ws.p+24);
  const loopStart=loops ? bank.readUInt32LE(ws.p+36) : 0, loopLength=loops ? bank.readUInt32LE(ws.p+40) : 0;
  const step=sampleRate/rate * 2**((note-root-fine/100)/12), offset=Math.round(at*rate);
  const read=(i:number)=> bits===8 ? (bank.readUInt8(data.p+8+i)-128)/128 : bank.readInt16LE(data.p+8+i*2)/32768;
  for(let i=0;i<duration*rate;i++) {let pos=i*step;if(loopLength>1 && pos>=loopStart+loopLength)pos=loopStart+(pos-loopStart)%loopLength;if(pos>=frames-1)break;
    const n=Math.floor(pos), frac=pos-n, value=read(n)*(1-frac)+read(n+1)*frac, t=i/rate;
    const env=Math.min(1,t/.04,(duration-t)/.12);
    add(value*Math.max(0,env)*gain,offset+i,pan);
  }
}
function pluck(note:number, at:number, duration:number, gain:number, pan:number) { sampleNote(note < 48 ? 32 : 24,note,at,duration,gain*.55,pan); }
function softMelody(note:number, at:number, duration:number, gain:number) { sampleNote(24,note,at,duration,gain*2,-.2); }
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
      softMelody(melody[bar%4][i]-12,base+step*beat,beat*.65,.016);
    for (let step=0;step<8;step++) drum(base+step*beat/2,'hat',step%2?.008:.011);
  }
  if (bar>=6 && bar%4===3) softMelody(melody[bar%4][3]-12,base+3.2*beat,beat*.7,.012);
}
const wav=Buffer.alloc(44+length*4);wav.write('RIFF');wav.writeUInt32LE(36+length*4,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(length*4,40);
for(let i=0;i<length;i++){wav.writeInt16LE(Math.round(Math.tanh(left[i]*3.6)*28000),44+i*4);wav.writeInt16LE(Math.round(Math.tanh(right[i]*3.6)*28000),46+i*4);}
writeFileSync('assets/audio-wav/day-discussion-sampled-v2.wav',wav);
console.log(`Discussion loop: ${(length/rate).toFixed(1)} seconds, 90 BPM, 16 bars`);
