import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { DataCenter } from "../server/data-center";
import { CharacterBook } from "../server/characters";
import { ModelCatalog } from "../server/catalog";
import { createCharacterEngine } from "../server/werewolf-characters";
import { Changes, hash } from "../server/data-files";
import { Game } from "../server/engine";
import type { Change, Package, Section } from "../shared/data-center";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(),"moon-data-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const live = { id:null as string|null,busy:false };
  const book = new CharacterBook(dir);
  const catalog = new ModelCatalog(dir);
  const engine = createCharacterEngine(dir,book);
  const center = new DataCenter(dir,book,catalog,()=>live,()=>{ live.id=null; });
  function apply(op: Change) {
    const revision = center.summary().revision;
    const { token } = center.change(op,revision);
    assert.ok(token);
    return center.change(op,revision,token);
  }
  function restore(bundle: Package,sections: Section[]) {
    return apply({ action:"import",bundle:JSON.parse(JSON.stringify(bundle)),sections });
  }
  function archive() {
    const s = new Game().s;
    const path = join(dir,s.id+".json");
    writeFileSync(path,JSON.stringify({ schemaVersion:1,frames:[s] }));
    writeFileSync(join(dir,s.id+".voices.json"),JSON.stringify({schemaVersion:1,review:{status:"ready"}}));
    return s.id;
  }
  function encounter() {
    engine.recordExperience({source:"other-game",reference:"a",date:new Date().toISOString(),participants:["p5","p6"],
      observations:[{owner:"p5",peer:"p6",kind:"opposed",description:"对方曾反对我",event:1},
        {owner:"p6",peer:"p5",kind:"supported",description:"另一人的回忆",event:2}]});
  }
  return { dir,live,center,book,catalog,engine,apply,restore,archive,encounter };
}

test("单人迁移只携带本人视角，重复导入保留接收方其他人物经历", t => {
  const a=fixture(t), b=fixture(t);
  a.encounter();
  const bundle=a.center.export(["people","history"],undefined,"p5");
  assert.equal(bundle.people!.length,1);
  assert.ok(bundle.artwork?.p5["idle-bust"]);
  assert.doesNotMatch(JSON.stringify(bundle), /另一人的回忆|agentId|modelId/);
  b.restore(bundle,["people","history"]);
  assert.deepEqual(b.engine.history("p5"),a.engine.history("p5"));
  assert.equal(b.engine.history("p6").encounters,0);
  b.restore(bundle,["people","history"]);
  assert.equal(b.engine.history("p5").encounters,1);
  const full=a.center.export(["history"]);
  b.restore(full,["history"]);
  b.restore(bundle,["history"]);
  assert.equal(b.engine.getMemories("p6")[0].description,"另一人的回忆");
});

test("自建人物迁移保留永久编号和立绘，损坏图片或冒名覆盖被拒绝",t=>{
  const a=fixture(t), b=fixture(t);
  const bytes=readFileSync("client/public/cast/wendy-idle.webp");
  const image="data:image/webp;base64,"+bytes.toString("base64");
  const {savedId}=a.book.save({name:"阿风",style:"安静",soul:"聆听",image,revision:0});
  const bundle=a.center.export(["people","history"],undefined,savedId);
  b.restore(bundle,["people"]);
  assert.equal(b.engine.getSoul(savedId),"聆听");
  assert.deepEqual(b.book.image(hash(bytes)),bytes);
  bundle.images![hash(bytes)]="bad";
  assert.throws(()=>b.restore(bundle,["people"]),/立绘/);
  assert.deepEqual(b.book.image(hash(bytes)),bytes);
  const wrong=a.center.export(["people"],undefined,savedId);
  wrong.people![0].name="温蒂";
  assert.throws(()=>b.restore(wrong,["people"]),/同名/);
});

test("记忆删除、关系清零与重算只影响本人，已打开的引擎同步变更",t=>{
  const a=fixture(t); a.encounter();
  a.apply({action:"resetRelations",id:"p5"});
  assert.equal(a.engine.getRelationships("p5").length,0);
  assert.equal(a.engine.getMemories("p5").length,1);
  a.apply({action:"recalculate",id:"p5"});
  assert.equal(a.engine.getRelationships("p5")[0].opposed,1);
  a.apply({action:"forget",id:"p5",reference:"a",source:"other-game",peer:"p6",kind:"opposed",event:1});
  assert.equal(a.engine.getMemories("p5").length,0);
  assert.equal(a.engine.getMemories("p6").length,1);
  a.apply({action:"resetMemory",id:"p6"});
  assert.equal(a.engine.getMemories("p6").length,0);
});

test("模型包排除凭据，导入默认停用，不覆盖本机密钥或修改服务地址",async t=>{
  const a=fixture(t), b=fixture(t);
  const tested=await a.catalog.test({base:"https://example.com/v1",modelId:"vendor/model",key:"never-leak"},async()=>{});
  a.catalog.add(tested.token);
  const bundle=a.center.export(["models"]);
  assert.doesNotMatch(JSON.stringify(bundle),/never-leak/);
  b.restore(bundle,["models"]);
  const entry=b.catalog.info().connections.find(x=>x.agent.modelId==="vendor/model")!;
  assert.equal(entry.enabled,false);
  assert.equal(entry.hasKey,false);
  assert.throws(()=>b.catalog.toggle(entry.agent.id,true),/测试/);
  a.restore(bundle,["models"]);
  assert.equal(a.catalog.entry(entry.agent.id)!.key,"never-leak");
  bundle.models!.find(m=>m.agent.modelId==="vendor/model")!.base="https://other.example/v1";
  assert.throws(()=>a.restore(bundle,["models"]),/地址不同/);
});

test("档案含复盘可恢复，批量删除保护现场、锁定确认范围并拒绝过期请求", t=>{
  const a=fixture(t),b=fixture(t);
  const id=a.archive(), other=a.archive();
  const bundle=a.center.export(["games"],[id]);
  b.restore(bundle,["games"]);
  assert.equal(b.center.summary().games.length,1);
  assert.ok(existsSync(join(b.dir,id+".voices.json")));
  a.live.id=id;
  assert.throws(()=>a.apply({action:"delete",ids:[other,id]}),/现场/);
  assert.equal(a.center.summary().games.length,2);
  const rev=a.center.summary().revision;
  const op:Change={action:"delete",ids:[other]};
  const token=a.center.change(op,rev).token!;
  assert.throws(()=>a.center.change({action:"factory"},rev,token),/失效/);
  a.archive();
  assert.throws(()=>a.center.change(op,rev,token),/刷新/);
  b.apply({action:"delete",ids:[id]});
  assert.equal(b.center.summary().games.length,0);
  assert.ok(!existsSync(join(b.dir,id+".voices.json")));
});

test("损坏检查与孤立资源清理，出厂重置仅处理应用所有的本机文件", t=>{
  const a=fixture(t); const id=a.archive(); a.encounter();
  writeFileSync(join(a.dir,"private.txt"),"unrelated");
  const orphan=join(a.dir,randomUUID()+".voices.json");
  writeFileSync(orphan,"{}");
  const damaged=randomUUID();
  writeFileSync(join(a.dir,damaged+".json"),"bad");
  const art=join(a.dir,"portraits","1".repeat(64));
  mkdirSync(join(a.dir,"portraits")); writeFileSync(art,"x");
  assert.equal(a.center.summary(true).damaged,1);
  a.apply({action:"clean"});
  assert.ok(!existsSync(orphan) && existsSync(art));
  a.apply({action:"delete",ids:[damaged]});
  a.apply({action:"clean"});
  assert.ok(!existsSync(art));
  a.live.id=id;a.live.busy=true;
  assert.throws(()=>a.apply({action:"factory"}),/暂停/);
  a.live.busy=false;a.apply({action:"factory"});
  assert.equal(a.live.id,null);
  assert.equal(a.center.summary().games.length,0);
  assert.equal(a.engine.history("p5").encounters,0);
  assert.ok(existsSync(join(a.dir,"private.txt")));
});

test("文件切换失败时回滚已替换的文件",t=>{
  const {dir}=fixture(t);
  writeFileSync(join(dir,"old"),"before");
  writeFileSync(join(dir,"obstacle"),"file");
  const changes=new Changes();
  changes.set("old","after");
  changes.set("obstacle/child","cannot write");
  assert.throws(()=>changes.commit(dir));
  assert.equal(readFileSync(join(dir,"old"),"utf8"),"before");
});

test("单人迁移保留未同行的旧识姓名，不创建旧识人物", t => {
  const a = fixture(t), b = fixture(t);
  const {savedId} = a.book.save({name:"阿风",style:"安静",soul:"聆听",revision:0});
  a.engine.recordExperience({source:"other-game",reference:"b",date:new Date().toISOString(),
    participants:["p5",savedId],observations:[]});
  b.restore(a.center.export(["people","history"],undefined,"p5"),["people","history"]);
  assert.equal(b.engine.history("p5").peerNames?.[savedId],"阿风");
  assert.throws(() => b.engine.getCharacter(savedId), /不存在/);
});

test("迁移人物时带走独立声音设定和映射，导入旧包不清除已设置声音", t=>{
  const a=fixture(t), b=fixture(t);
  a.book.save({id:"p5",voice:"安静克制",revision:0});
  a.book.bindVoice("p5","bailian","Serena",1);
  a.book.bindVoice("p1","bailian","Kai",2);
  const file=a.center.export(["people"],undefined,"p5");
  assert.deepEqual(file.voiceBindings,{p5:{bailian:"Serena"}});
  b.restore(file,["people"]);
  delete file.voiceBindings;
  Reflect.deleteProperty(file.people![0],"voice");
  b.restore(file,["people"]);
  assert.equal(b.book.read().people.find(p=>p.id==="p5")?.voice,"安静克制");
  assert.equal(b.book.read().voiceBindings?.p5.bailian,"Serena");
});

test("旧模型存档导入不得回退已消费请求或解除预算熔断",async t=>{
  const {restoreLedger,RequestBudget}=await import("../server/request-budget");
  const a=fixture(t);
  const state=new Game("model").s;
  const file=join(a.dir,state.id+".json");
  const save=()=>writeFileSync(file,JSON.stringify({schemaVersion:1,frames:[state]}));
  const policy={calls:120,tokens:1_500_000,unknown:1};
  state.requestBudget=restoreLedger(state,policy);save();
  const older=a.center.export(["games"],[state.id]);
  const guard=new RequestBudget(state.requestBudget);
  guard.settle(guard.reserve(1000,500)!);
  state.usage.calls=1;state.usage.unknownUsage=1;save();
  assert.equal(state.requestBudget.stop?.code,"unknown");
  const bytes=readFileSync(file);
  assert.throws(()=>a.restore(older,["games"]),/禁止.*覆盖|禁止回退/);
  assert.deepEqual(readFileSync(file),bytes);
});
