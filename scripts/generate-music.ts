/** Original locally synthesized, seamless score loops. No external samples. */
import { mkdirSync, writeFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
const rate = 22050;
export function render(night: boolean) {
  const beat = 60 / (night ? 72 : 96), length = Math.round(32 * beat * rate);
  const track = new Float64Array(length);
  const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
  function note(m: number, start: number, duration: number, gain: number, pad = false) {
    const freq = hz(m), n = Math.ceil(duration * rate), offset = Math.round(start * rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate, u = i / n;
      const envelope = pad ? Math.sin(Math.PI * u) ** 2 : (1 - Math.exp(-t * 70)) * Math.exp(-t * 3.6) * (1 - u) ** 2;
      const tone = pad ? (Math.sin(2*Math.PI*freq*t) + .25*Math.sin(2*Math.PI*(freq*1.002)*t)) / 1.25 :
        Math.sin(2*Math.PI*freq*t) + .23*Math.sin(4*Math.PI*freq*t)*Math.exp(-t*4) + .08*Math.sin(6*Math.PI*freq*t)*Math.exp(-t*7);
      const sample = tone * envelope * gain;
      track[(offset+i)%length] += sample;
      track[(offset+i+Math.round(rate*.19))%length] += sample*.13;
      track[(offset+i+Math.round(rate*.37))%length] += sample*.07;
    }
  }
  const chords = night ? [[50,57,60,64],[46,53,57,60],[43,50,53,57],[45,52,55,62]] :
    [[48,55,59,64],[45,52,55,60],[41,48,52,57],[43,50,55,59]];
  const tune = night ? [74,69,72,76,72,69,67,69] : [76,79,83,79,76,74,72,74];
  for(let bar=0;bar<8;bar++) {
    const chord=chords[bar%4], start=bar*4*beat;
    for(const m of chord) note(m,start,4*beat,.035,true);
    note(chord[0]-12,start,3.8*beat,.045,true);
    for(let step=0;step<8;step++) note(chord[[0,2,1,3,1,2,3,2][step]]+12,start+step*beat/2,beat*1.8,night?.026:.045);
    note(tune[bar],start+beat,beat*2,night?.032:.06);
    if(!night) note(tune[(bar+2)%8],start+3*beat,beat*1.3,.035);
  }
  const wav=Buffer.alloc(44+length*2);wav.write("RIFF");wav.writeUInt32LE(36+length*2,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(length*2,40);
  for(let i=0;i<length;i++)wav.writeInt16LE(Math.round(Math.tanh(track[i])*.72*32767),44+i*2);
  return wav;
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync("assets/audio-wav", { recursive: true });
  for (const night of [false, true]) {
    writeFileSync(`assets/audio-wav/${night ? "night-moonlight" : "day-woodland"}-v1.wav`, render(night));
  }
  console.log("Generated original day/night music loops locally.");
}
