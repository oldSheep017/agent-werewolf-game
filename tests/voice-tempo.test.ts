import { test } from "node:test";
import assert from "node:assert/strict";
import { voiceRate } from "../shared/voices";
import { speechTempo } from "../client/src/voice-tempo";
test("十二位玩家按人物校准，慢句按实际时长提速，保留主持人节奏",()=>{
  const text="说".repeat(94);
  for(let i=1;i<=12;i++){
    const persona="p"+i;
    assert.ok(voiceRate(persona)>=1 && voiceRate(persona)<=1.55);
    assert.equal(voiceRate(persona,text,30),1.5);
    assert.equal(voiceRate(persona,text,16),1);
    assert.equal(voiceRate(persona,text,60),1.55);
    assert.equal(voiceRate(persona,text,0),voiceRate(persona));
  }
  assert.equal(voiceRate("p3"),1.48);
  assert.equal(voiceRate("p9"),1.38);
  assert.equal(voiceRate("p4"),1);
  assert.equal(voiceRate("narrator",text,40),1);
  assert.equal(voiceRate(undefined,text,40),1);
  assert.equal(voiceRate("p3","**"+text+"**",30),1.5);
});
test("流式和整段变速保持一致，不改变基频", () => {
  for (const hz of [24000, 48000]) {
    const raw = Float32Array.from({ length: hz * 2 + 59 }, (_, i) =>
      Math.sin((i * 2 * Math.PI * 200) / hz)
    );
    const rate = voiceRate("p3");
    const out = speechTempo(hz, rate)(raw, true);
    assert.equal(out.length, Math.round(raw.length / rate));
    const stream = speechTempo(hz, rate);
    let offset = 0;
    for (let i = 0; i < raw.length; i += 1597) {
      const part = stream(raw.subarray(i, i + 1597));
      assert.deepEqual(part, out.subarray(offset, offset + part.length));
      offset += part.length;
    }
    assert.deepEqual(stream(new Float32Array(), true), out.subarray(offset));
    let n = 0;
    for (let j = 1; j < out.length; j++) if (out[j - 1] <= 0 && out[j] > 0) n++;
    assert.ok(Math.abs((n * hz) / out.length - 200) < 2);
    assert.equal(speechTempo(hz, 1)(raw, true), raw);
  }
});
