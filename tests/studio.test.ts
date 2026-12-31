import test from "node:test";
import assert from "node:assert/strict";
import { Game, view } from "../server/engine";
import { captionRows, cueAt, editClip, highlights, makeClips, pages, restoreDraft, srt, timeline } from "../client/src/studio/timeline";
import { dimensions } from "../client/src/studio/film";

test("画面字幕换行保留整句标点和座位编号",()=>{
  for(const text of ["先把公开事实和猜测分开。我的疑问在6号玩家。","4号玩家，你最怀疑谁？先说你自己的依据。","我现在只想问12号这一票怎么投。"]){
    const rows=captionRows(text,true);
    assert.equal(rows.join(""),text);
    assert.doesNotMatch(rows[1],/^[。？！，号]/);
    assert.doesNotMatch(rows.join("|"),/1\|2号/);
  }
  const parts=pages("甲".repeat(25)+"，再听听大家怎么说。",true);
  assert.ok(!parts[1].startsWith("，"));
});

function match() {
  const g=new Game();
  g.begin();
  g.s.stage="day";
  g.add("strategy","不准进入成片",["p1"],"p1");
  g.add("speech","我是守卫。","public","p6");
  g.add("speech","6号，你**怎么解释**？","public","p1");
  g.add("speech","我记错了。","public","p6");
  g.add("votes","1号 → 6号");
  g.add("exile","6号出局。");
  return g;
}
test("制作室即使收到上帝视图也只剪公开事件，不复制私有字段",()=>{
  const g=match();
  const clips=makeClips(view(g.s,true));
  assert.deepEqual(clips,makeClips(view(g.s)));
  assert.doesNotMatch(JSON.stringify(clips),/不准进入成片|strategy|"role"|"agent"/);
  assert.ok(!clips.some(c=>c.type==="reveal"));
  g.finish("good");
  assert.equal(makeClips(view(g.s)).at(-1)?.type,"reveal");
});
test("高光保留被反驳的原话、相邻回应与放逐票",()=>{
  const clips=makeClips(view(match().s));
  assert.equal(clips.find(c=>c.highlight==="交锋")?.listener?.id,"p6");
  const ids=highlights(clips);
  assert.deepEqual(clips.filter(c=>ids.has(c.id)).map(c=>c.type),["intro","speech","speech","speech","votes","exile"]);
});
test("字幕分页、字幕时间和成片切点一致，编辑不改变档案",()=>{
  const clips=makeClips(view(match().s));
  const d=restoreDraft(clips);
  const text="慢一点，咱们从头捋。".repeat(10);
  const lines=pages(text,true);
  assert.equal(lines.join(""),text);
  assert.ok(lines.every(l=>[...l].length<=25));
  const sheet=timeline([editClip(clips[2],{text,seconds:6.2}),editClip(clips[3],{seconds:3})]);
  assert.equal(sheet.duration,9.2);
  assert.equal(cueAt(sheet,6.2)?.id,clips[3].id);
  assert.equal(cueAt(sheet,9.2)?.id,clips[3].id);
  assert.equal(clips[2].text,"我是守卫。");
  assert.match(srt(sheet,d),/00:00:06,200 --> 00:00:09,200/);
  assert.ok(!srt(sheet,d).includes("**"));
  assert.equal(srt(timeline([]),d),"");
});
test("草稿按事件编号还原，拒绝坏数据和失效片段，横竖版取正确像素",()=>{
  const clips=makeClips(view(match().s));
  const draft=restoreDraft(clips);
  assert.deepEqual(restoreDraft(clips,"{"),draft);
  const saved=restoreDraft(clips,JSON.stringify({...draft,portrait:true,volume:245,
    edits:{"-1":{seconds:-2,star:true},"10000":{skip:true}}}));
  assert.equal(saved.volume,100);
  assert.equal(saved.edits[-1].star,true);
  assert.equal(saved.edits[-1].seconds,undefined);
  assert.equal(saved.edits[10000],undefined);
  assert.deepEqual(dimensions(saved),[1080,1920]);
  assert.deepEqual(dimensions({...draft,resolution:2160}),[3840,2160]);
});

test("没有关键词也保留被放逐者及点名他的玩家，不把私聊剪入集锦",()=>{
  const g=new Game();
  g.begin();
  g.s.stage="day";
  g.add("speech","我倾向先看昨晚的情况。","public","p1");
  g.add("speech","今天我想投1号。","public","p2");
  g.add("speech","我还有疑问。","public","p3");
  g.add("speech","我再想想。","public","p4");
  g.add("speech","我不确定。","public","p5");
  g.add("speech","暂时保留意见。","public","p6");
  g.add("strategy","1号是我的队友。",["p5"],"p5");
  g.add("voting","请投票。");
  g.add("votes","2号 → 1号");
  g.add("exile","1号出局。","public",undefined,{exiled:"p1"});
  const clips=makeClips(view(g.s,true));
  const ids=highlights(clips);
  assert.deepEqual(clips.filter(c=>ids.has(c.id)&&c.speaker).map(c=>c.speaker!.id),["p1","p2"]);
});
