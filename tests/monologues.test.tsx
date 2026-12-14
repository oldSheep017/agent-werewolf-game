import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view, MAX_MONOLOGUE_CHARS } from "../server/engine";
import { Session } from "../server/session";
import { messages, actionContract } from "../server/provider";
import { speechText } from "../server/streaming";
import { Monologues } from "../client/src/Monologues";
import type { View } from "../client/src/view-types";

const secret = "我其实紧张得手心都出汗了。";
test("only committed god frames show the aside, even after reveal and on a player's own turn", () => {
  const g = new Game();
  g.s.round = 1;
  g.s.stage = "day";
  g.s.tasks = [{kind:"speak",playerId:"p1"}];
  const before = structuredClone(g.s);
  const contract = actionContract(g.packet());
  assert.ok("monologue" in contract.properties && !contract.required.includes("monologue"));
  const action = {type:"speak" as const, text:"这局我心里有数。", monologue:secret,strategySummary:"暂时观察"};
  const source = JSON.stringify({monologue:secret, text:action.text});
  for(let n=0;n<=source.length;n++) assert.ok(action.text.startsWith(speechText(source.slice(0,n))));
  g.apply(action);
  assert.equal(view(before,true).privateState!.monologues.length,0);
  const current = view(g.s,true);
  const line = current.privateState!.monologues[0];
  assert.equal(line.text,secret);
  assert.equal(current.events.find(e=>e.id===line.eventId)?.text,action.text);
  assert.ok(!JSON.stringify(g.s.events).includes(secret));
  for(const p of g.s.players)
    assert.ok(!JSON.stringify(messages(g.packet({kind:"vote",playerId:p.id}))).includes(secret));
  const render = (god:boolean,seeking=false,playerId?:string) => renderToStaticMarkup(
    <Monologues view={current as View} god={god} seeking={seeking} playerId={playerId} tasks={{speak:"发言"}} />);
  assert.ok(render(true).includes(secret) && render(true).includes(action.text));
  assert.equal(render(false),"");
  assert.ok(!render(true,true).includes(secret));
  assert.ok(!render(true,false,"p2").includes(secret));
  assert.ok(!JSON.stringify(view(g.s)).includes(secret));
  g.finish("aborted");
  assert.ok(!JSON.stringify(view(g.s)).includes(secret));
  assert.ok(JSON.stringify(view(g.s,true)).includes(secret));
});

test("optional malformed or long lines never cost an extra request and stay out of public frames", async () => {
  for (const monologue of [null, {}, "  ", "🌙".repeat(70)]) {
    let calls = 0;
    const session = new Session("model",{rounds:8,calls:120},async p => {
      calls++;
      return {action:{type:p.task.type, text:"我先说。",strategySummary:"观察",monologue},elapsedMs:1};
    });
    try {
      await session.step();
      await session.step();
      assert.equal(session.error,null);
      assert.equal(calls,1);
      const lines = session.inspect(true).privateState!.monologues;
      if (typeof monologue === "string" && monologue.trim()) assert.equal([...lines[0].text].length,MAX_MONOLOGUE_CHARS);
      else assert.deepEqual(lines,[]);
      assert.equal(session.inspect(false).privateState,null);
      assert.ok(!JSON.stringify(session.inspect(false)).includes("🌙"));
    } finally { session.close(); }
  }
});

test("demo wolves sharing a target have separate lines and replay frames keep their own progress", async () => {
  const { demoProvider } = await import("../server/provider");
  const g = new Game("demo", undefined, undefined, 12, "wolfKing");
  g.begin();
  const wolves = g.s.players.filter(x => x.role === "wolf" || x.role === "wolfKing");
  const target = g.s.players.find(x => x.role === "villager")!.id;
  g.s.tasks = wolves.map(x => ({kind:"wolfVote",playerId:x.id}));
  const actions = await Promise.all(g.s.tasks.map(async t => {
    const p = g.packet(t);
    p.task.legalTargets = [target];
    return (await demoProvider(p, new AbortController().signal)).action as import("../server/engine").Action;
  }));
  assert.equal(new Set(actions.map(a=>a.monologue)).size,4);
  g.apply(actions[0]);
  const frame = structuredClone(g.s);
  actions.slice(1).forEach(a=>g.apply(a));
  assert.equal(view(frame,true).privateState!.monologues.length,1);
  assert.equal(view(g.s,true).privateState!.monologues.length,4);
  assert.ok(!JSON.stringify(view(g.s)).includes(actions[0].monologue!));
});
