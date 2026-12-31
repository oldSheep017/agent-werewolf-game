import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Game } from "../server/engine";
import { openObservatory, recordVoice, summarize } from "../server/observatory";
import { CharacterBook } from "../server/characters";
import { bailian } from "../server/bailian";
import { createSpeechStore } from "../server/studio-tts";

function setup(t: import("node:test").TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "moon-index-"));
  const db = openObservatory(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, db };
}
test("观测台只取最后一帧，重复刷新、续局、损坏和删除不重计", (t) => {
  const { db, dir } = setup(t);
  const game = new Game();
  const file = join(dir, game.s.id + ".json");
  const save = () =>
    writeFileSync(
      file,
      JSON.stringify({ schemaVersion: 1, frames: [game.s, game.s] })
    );
  game.add("speech", "你好", "public", "p1");
  game.add("speech", "保密", ["p1"], "p1");
  save();
  assert.equal(db.snapshot().games[0].speeches, 1);
  assert.equal(db.snapshot().games.length, 1);
  game.add("lastWords", "再见", "public", "p2");
  save();
  const s = db.snapshot();
  assert.equal(s.games[0].chars, 4);
  assert.doesNotMatch(JSON.stringify(s), /保密|你好|再见|"role"|"packet"/);
  assert.equal(s.games[0].usage, null);
  writeFileSync(file, "{");
  assert.equal(db.snapshot().skipped, 1);
  assert.equal(db.snapshot().games.length, 0);
  save();
  assert.equal(db.snapshot().games.length, 1);
  rmSync(file);
  assert.equal(db.snapshot().games.length, 0);
});
test("个人成绩不泄漏进行中的身份，按人物而非座位累计，弃票与狼人票不算好人投票", () => {
  const g = new Game();
  g.s.mode = "model";
  const [a, b] = g.s.players;
  a.role = "villager";
  b.role = "wolfKing";
  a.personaId = "hero";
  delete b.personaId;
  g.add("votes", "票型", "public", undefined, {
    votes: { [a.id]: b.id, [b.id]: a.id },
  });
  g.add("votes", "重投", "public", undefined, { votes: { [a.id]: null } });
  assert.equal(summarize(g.s).cast[0].won, null);
  assert.equal(summarize(g.s).cast[0].hits, 0);
  g.s.result = "good";
  Object.assign(g.s.usage, {
    calls: 2,
    costAvailable: true,
    estimatedCost: 1.2,
    unknownUsage: 1,
  });
  const r = summarize(g.s);
  assert.equal(r.cost, null);
  assert.equal(r.cast[0].id, "hero");
  assert.equal(r.cast[0].votes, 1);
  assert.equal(r.cast[0].hits, 1);
  assert.equal(r.cast[1].votes, 0);
  assert.equal(r.cast[1].id, null);
  assert.equal(r.cast[0].won, true);
  g.s.usage.unknownUsage = 0;
  assert.equal(summarize(g.s).cost, 1.2);
});
test("配音统计区分合成、命中、失败、回放未命中，不保存台词或密钥", async (t) => {
  const { db, dir } = setup(t);
  const book = new CharacterBook(dir).read();
  const provider = {
    ...bailian,
    key: () => "FAKE_SECRET",
    synthesize: async (text: string) => {
      if (text === "失败台词") throw Error("failed");
      const bytes = Buffer.alloc(48044);
      Buffer.from(
        "52494646bfffff7f57415645666d74201000000001000100c05d000080bb000002001000646174619bffff7f",
        "hex"
      ).copy(bytes);
      return bytes;
    },
  };
  const store = createSpeechStore(dir, provider, fetch, (e) =>
    recordVoice(dir, e)
  );
  const say = () =>
    store.generate(book, "p5", "秘密台词", false, undefined, "现场");
  await store.generate(book, "p5", "秘密台词", true, undefined, "回放");
  await Promise.all([say(), say()]);
  await say();
  await assert.rejects(store.generate(book, "p4", "失败台词"));
  const records = db.snapshot().voices;
  assert.equal(
    records.reduce((n, r) => n + r.count, 0),
    4
  );
  assert.equal(records.find((r) => r.outcome === "合成")?.seconds, 1);
  assert.deepEqual(
    new Set(records.map((r) => r.outcome)),
    new Set(["命中", "未命中", "合成", "失败"])
  );
  assert.doesNotMatch(JSON.stringify(records), /台词|FAKE_SECRET/);
});

test("语音统计区分请求与汇总行，命中、失败和只读未命中不计合成费",async()=>{
  const {voiceEstimate,voiceUsage}=await import("../shared/observatory");
  const common={day:"2026-12-19",persona:"p1",voice:"voice",provider:"demo",model:"test",source:"现场" as const,seconds:1,elapsed:20};
  const usage=voiceUsage([
    {...common,outcome:"合成",count:2,chars:250},
    {...common,outcome:"命中",count:6,chars:610},
    {...common,outcome:"未命中",count:1,chars:100},
    {...common,outcome:"失败",count:1,chars:50},
  ]);
  assert.equal(usage.total,10);
  assert.equal(usage.hitRatio,0.6);
  assert.equal(voiceUsage([]).hitRatio,null);
  assert.equal(voiceEstimate(usage.chars,"2"),.05);
  for(const input of ["","-1","NaN"])assert.equal(voiceEstimate(usage.chars,input),null);
});
