import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CharacterBook } from "../server/characters";
import { createSpeechStore, normalizeSpeech, voiceCatalog } from "../server/studio-tts";
import { bailian } from "../server/bailian";
import { makeClips } from "../client/src/studio/timeline";
import { voiceKey, voiceFor } from "../client/src/studio/voice";
import { Game,view } from "../server/engine";

function sample(){
  const b=Buffer.alloc(48044);
  Buffer.from("52494646bfffff7f57415645666d74201000000001000100c05d000080bb000002001000646174619bffff7f","hex").copy(b);
  return b;
}
test("人物改名、换座位或平台，声音设定保持独立，无映射不借用其他角色",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"tts-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const book=new CharacterBook(dir);
  book.save({id:"p5",revision:0,name:"小温",voice:"温和而坚定"});
  book.bindVoice("p5","bailian","Maia",1);
  const other={...bailian,id:"another",defaults:{},options:[{label:"A",value:"a"}]};
  assert.equal(voiceCatalog(book.read(),other).bindings.p5,undefined);
  book.bindVoice("p5",other.id,"a",2);
  const saved=new CharacterBook(dir).read();
  assert.equal(saved.people.find(p=>p.id==="p5")?.voice,"温和而坚定");
  assert.equal(voiceCatalog(saved,other).bindings.p5,"a");
  const g=new Game("demo",undefined,undefined,6,"standard",saved.people,["p5","p1","p3","p2","p9","p6"].map(person=>({person,model:""})));
  g.add("speech","有意思。","public","p1");
  const clip=makeClips(view(g.s)).at(-1)!;
  assert.equal(voiceKey(clip),"p5");
  assert.equal(voiceFor(clip,voiceCatalog(saved)),"Maia");
  assert.doesNotMatch(JSON.stringify(g.s),/温和而坚定|Maia/);
  assert.throws(()=>book.bindVoice("p5","bailian","Cherry",0),/已更新/);
});
test("同一人物只合成一次，缓存隔离音色、平台与人物，回放只读",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"tts-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let count=0;
  const demo={...bailian,key:()=>"test",synthesize:async()=>{count++;return sample();}};
  const book=new CharacterBook(dir);
  const store=createSpeechStore(dir,demo);
  const say=(id:string)=>store.generate(book.read(),id,"**你好**");
  assert.equal(await store.generate(book.read(),"p5","你好",true),null);
  const [a,b]=await Promise.all([say("p5"),say("p5")]);
  assert.equal(a?.id,b?.id);
  assert.equal(a?.seconds,1);
  assert.equal(count,1);
  assert.equal((await store.generate(book.read(),"p5","你好",true))?.cached,true);
  assert.equal((await store.read(a!.id)).readUInt32LE(40),48000);
  book.bindVoice("p5","bailian","Maia",0);
  const c=await say("p5");
  assert.notEqual(c?.id,a?.id);
  assert.notEqual((await say("p7"))?.id,c?.id);
  assert.notEqual((await createSpeechStore(dir,{...demo,id:"other"}).generate(book.read(),"p7","你好"))?.id,c?.id);
  assert.equal(count,4);
  await assert.rejects(say("none"));
  await assert.rejects(store.read("../.characters"));
  await assert.rejects(store.generate(book.read(),"p5","字".repeat(601)));
  assert.throws(()=>normalizeSpeech(Buffer.alloc(300)));
});
test("百炼凭据不随音频下载发送，拒绝异常地址",async()=>{
  const request:typeof fetch=async (url,options)=>{
    if(String(url).includes("/generation")){
      assert.equal(new Headers(options?.headers).get("authorization"),"Bearer test");
      assert.deepEqual(JSON.parse(String(options?.body)).input,{text:"你好",voice:"Cherry",language_type:"Chinese"});
      return Response.json({output:{audio:{url:"http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a"}}});
    }
    assert.equal(new Headers(options?.headers).has("authorization"),false);
    assert.match(String(url),/^https:/);
    return new Response(new Uint8Array(sample()));
  };
  assert.equal((await bailian.synthesize("你好","Cherry","test",request)).length,48044);
  await assert.rejects(bailian.synthesize("你好","Cherry","test",async()=>Response.json({output:{audio:{url:"http://localhost/a"}}})),/来源/);
});

test("短期限流仅重试一次，下载重试不重复提交配音",async()=>{
  const methods:string[]=[];
  const res=await bailian.synthesize("晚上好","Cherry","test",async (_,init)=>{
    methods.push(init?.method??"GET");
    if(methods.length===1)return new Response(null,{status:429,headers:{"Retry-After":"0"}});
    if(methods.length===2)return Response.json({output:{audio:{url:"https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/sample.wav"}}});
    if(methods.length===3)return new Response(null,{status:503});
    return new Response(new Uint8Array(sample()));
  });
  assert.equal(normalizeSpeech(res),1);
  assert.deepEqual(methods,["POST","POST","GET","GET"]);
});
test("鉴权失败、额度不足、长时间限流和合成状态未知时不重复提交",async()=>{
  for(const status of [401,403,429,503,0]){
    let n=0;
    await assert.rejects(bailian.synthesize("早上好","Cherry","test",async()=>{
      n++;
      if(!status)throw new TypeError("连接中断");
      return new Response(null,{status,headers:status===503?{"Retry-After":"60"}:{}});
    }));
    assert.equal(n,1);
  }
});
