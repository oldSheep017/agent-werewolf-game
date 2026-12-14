import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view, type Action, type Packet } from "../server/engine";
import { actionContract, messages, type Provider } from "../server/provider";
import { Session } from "../server/session";
import { AssessmentTimeline } from "../client/src/Assessments";
function action(p: Packet): Action {
  return {
    type: p.task.type, strategySummary: "用于复盘的简短依据",
    ...(p.task.type === "speak" || p.task.type === "wolfDiscuss" || p.task.type === "lastWords" ? {text: "请说明公开依据。"} :
      p.task.type === "potion" ? {potion: "none" as const, targetId: null} : {targetId: p.task.legalTargets[0] ?? null}),
    assessment: {suspects: [], trusted: [], intent: "继续核对公开发言。"}
  };
}
test("snapshots are immutable owner-only events; god viewing never changes another player's packet", () => {
  const g = new Game();g.begin();const p = g.packet(), a = action(p);
  a.assessment!.suspects = [{playerId: p.roster.find(r => r.id !== p.player.id)!.id, reason: "snapshot-owner-only-sentinel"}];
  const before = structuredClone(g.s);
  g.apply(a);a.assessment!.suspects[0].reason = "mutated";
  assert.equal(view(before, true).assessments.length, 0);
  assert.equal(view(g.s).assessments.length, 0);
  assert.equal(view(g.s, true).assessments[0].assessment.suspects[0].reason, "snapshot-owner-only-sentinel");
  assert.ok(JSON.stringify(g.packet({kind:"speak", playerId:p.player.id})).includes("snapshot-owner-only-sentinel"));
  for(const other of g.s.players.filter(x => x.id !== p.player.id)) {
    const packet = g.packet({kind:"speak", playerId:other.id});
    assert.ok(!JSON.stringify(packet).includes("snapshot-owner-only-sentinel"));
    view(g.s,true);
    assert.deepEqual(g.packet({kind:"speak", playerId:other.id}),packet);
  }
  g.finish("aborted");
  assert.equal(view(g.s).assessments.length, 1);
  assert.equal(view(before).assessments.length, 0);
});
test("current mind returns only to its owner and stays unchanged if the packet is edited", () => {
  const g = new Game();
  g.begin();
  const first = g.packet();
  assert.equal(first.mind, null);
  const other = first.roster.find((item) => item.id !== first.player.id)!;
  const decided = action(first);
  decided.assessment = {
    suspects: [{ playerId: other.id, reason: "mind-sentinel" }],
    trusted: [],
    intent: "下一票投他",
  };
  g.apply(decided);
  const again = g.packet({ kind: "speak", playerId: first.player.id });
  assert.equal(again.mind?.intent, "下一票投他");
  assert.equal(again.mind?.suspects[0]?.reason, "mind-sentinel");
  again.mind!.intent = "改掉";
  assert.equal(g.packet({ kind: "speak", playerId: first.player.id }).mind?.intent, "下一票投他");
  const stranger = g.packet({ kind: "speak", playerId: other.id });
  assert.equal(stranger.mind, null);
  assert.ok(!JSON.stringify(stranger).includes("mind-sentinel"));
  assert.ok(!messages(again)[0].content.includes("mind-sentinel"));
  assert.ok(messages(again)[1].content.includes("mind-sentinel"));
});
test("malformed assessments never commit an action or snapshot", () => {
  const g=new Game();g.begin();const p=g.packet(), other=p.roster.find(r=>r.id!==p.player.id)!.id;
  const entry={playerId:other,reason:"一条公开依据"};
  const invalid:unknown[]=[null,[],{suspects:[],trusted:[],intent:""},
    {suspects:[{...entry,playerId:"p999"}],trusted:[],intent:"复核"},
    {suspects:[{...entry,playerId:p.player.id}],trusted:[],intent:"复核"},
    {suspects:[entry,entry],trusted:[],intent:"复核"},
    {suspects:[entry],trusted:[entry],intent:"复核"},
    {suspects:[{...entry,reason:"字".repeat(61)}],trusted:[],intent:"复核"},
    {suspects:[],trusted:[],intent:"复核",secret:"extra"}];
  for(const x of invalid){const before=JSON.stringify(g.s);assert.throws(()=>g.apply({...action(p),assessment:x} as Action));assert.equal(JSON.stringify(g.s),before);}
});
test("new model instructions require structured summaries without expanding visible information", () => {
  const g=new Game();g.begin();const p=g.packet();
  assert.ok(actionContract(p).required.includes("assessment"));
  assert.ok(messages(p)[0].content.includes("不是完整思维过程"));
  assert.equal(p.mind, null);
  assert.ok(messages(p)[0].content.includes("不要把 mind 写进输出"));
  assert.equal(messages(p)[1].content,JSON.stringify(p));
});
test("completed independent match persists per-action snapshots and replay reveals none from the future", async () => {
  const provider:Provider=async p=>({action:action(p),elapsedMs:1});
  const s=new Session("demo",{rounds:3,calls:120},provider);
  // 测试玩家总选第一个合法目标：首夜 p1 出局，白天放逐 p2 后仍需遗言。
  const roles = ["villager", "wolf", "seer", "witch", "wolf", "villager"] as const;
  s.game.s.players.forEach((player, i) => { player.role = roles[i]; });
  s.frames[0] = structuredClone(s.game.s);
  for(let i=0;i<200&&!s.game.s.result;i++)await s.step();
  assert.ok(s.game.s.result);
  const full=view(s.game.s);assert.ok(full.assessments.length>0);
  assert.ok(full.assessments.some(a => a.playerId === "p2" && a.kind === "lastWords"));
  for(const frame of s.frames){
    const pub=view(frame),god=view(frame,true);
    assert.equal(pub.assessments.length,frame.stage==="finished"?god.assessments.length:0);
    assert.ok(god.assessments.every(x=>frame.events.some(e=>e.id===x.eventId&&e.type==="assessment")));
    for(const player of frame.players.filter(p=>!p.alive)) {
      const remaining = full.assessments.filter(a =>
        a.playerId === player.id && a.eventId >= frame.events.length);
      const owesLastWords = frame.tasks.some(t => t.playerId === player.id && t.kind === "lastWords");
      assert.deepEqual(remaining.map(a => a.kind), owesLastWords ? ["lastWords"] : []);
    }
  }
  const html=renderToStaticMarkup(<AssessmentTimeline snapshots={full.assessments} players={full.players} round={full.round}/>);
  assert.ok(html.includes("怀疑"));assert.ok(html.includes("信任"));assert.ok(html.includes("下一步意图"));
  const old=renderToStaticMarkup(<AssessmentTimeline snapshots={[]} players={full.players} round={2}/>);
  assert.ok(old.includes("不补写"));
  s.close();
});
