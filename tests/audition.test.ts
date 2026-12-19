import {test} from "node:test";
import assert from "node:assert/strict";
import {auditionFrame,auditionLook} from "../client/src/audition";

test("试听按音频进度取字，静音和播放结束时闭嘴",()=>{
  const pcm=new Float32Array(24000);
  pcm.fill(.15,12000);
  assert.equal(auditionFrame("我啊",.1,1,pcm).mouth,0);
  assert.equal(auditionFrame("我啊",.6,1,pcm).mouth,3);
  assert.equal(auditionFrame("我啊",1,1,pcm).mouth,0);
  assert.equal(auditionFrame("我啊",0,NaN).mouth,0);
  assert.equal(auditionFrame("我啊",.1,1).mouth,4);
});
test("试听结束的反应随台词变化",()=>{
  assert.equal(auditionLook("这件事，你亲眼见过吗？"),"怀疑");
  assert.equal(auditionLook("太好了！"),"微笑");
  assert.equal(auditionLook("怎么可能！"),"惊讶");
});
