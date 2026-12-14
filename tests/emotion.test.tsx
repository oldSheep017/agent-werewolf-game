import { test } from "node:test";
import assert from "node:assert/strict";
import {renderToStaticMarkup} from "react-dom/server";
import React from "react";
import { Game, view, type Role } from "../server/engine";
import { demoProvider, messages } from "../server/provider";
import { feel, type Stimulus } from "../server/character-engine/emotion";
import { Monologues } from "../client/src/Monologues";
import type { View } from "../client/src/view-types";

function day() {
  const g = new Game();
  const roles: Role[] = ["wolf","wolf","seer","witch","villager","villager"];
  g.s.players.forEach((p,i) => p.role = roles[i]);
  g.s.stage="day";
  g.s.round=1;
  g.s.tasks=[{kind:"speak",playerId:"p5"}];
  g.s.players[4].style="温和，耐心";
  return g;
}
const read = (g:Game, id="p5") => g.packet({kind:"speak",playerId:id}).emotion!;
test("temperament drives reaction; influence recedes and does not accumulate on repeated reads", () => {
  const pressure: Stimulus = {type:"pressure",round:1,eventId:3,cause:"受到质疑",strength:70};
  assert.equal(feel("直接",1,[pressure]).mood,"恼火");
  assert.equal(feel("温和",1,[pressure]).mood,"委屈");
  assert.equal(feel("谨慎",1,[pressure]).mood,"警觉");
  const a = feel("谨慎",1,[pressure]);
  assert.deepEqual(a,feel("谨慎",1,[pressure,pressure]));
  assert.ok(a.intensity < feel("直接",1,[pressure]).intensity);
  assert.ok(feel("谨慎",2,[pressure]).intensity < a.intensity);
  assert.equal(feel("谨慎",4,[pressure]).mood,"平静");
  assert.equal(feel("谨慎",0,[pressure]).mood,"平静");
  assert.equal(feel("直接",1,Array.from({length:20},(_,eventId)=>({...pressure,eventId}))).intensity,100);
});

test("visible claims affect only the addressed character, without reading roles, secret votes or future events", () => {
  const g=day();
  g.add("sealedVote","私票",["p2"],"p2",{targetId:"p5"});
  g.add("guardSaved","秘密","god","p4",{targetId:"p5"});
  g.add("speech","我验了5号是狼人。",["p1","p2"],"p1");
  g.add("speech","如果我验了5号是狼人，你会信吗？","public","p3");
  assert.equal(read(g).mood,"平静");
  g.add("speech","我昨晚查验了5号，结果是狼人。","public","p1");
  const mood=read(g);
  assert.equal(mood.mood,"委屈");
  assert.equal(read(g,"p6").mood,"平静");
  [g.s.players[0].role,g.s.players[2].role]=[g.s.players[2].role,g.s.players[0].role];
  assert.deepEqual(read(g),mood);
  assert.ok(messages(g.packet())[0].content.includes("不得照读"));
  const before=structuredClone(g.s);
  g.apply({type:"speak",text:"先听我说。",strategySummary:"澄清",monologue:"我有点难受。"});
  assert.deepEqual(view(g.s,true).privateState!.monologues[0].emotion,mood);
  assert.equal(view(before,true).privateState!.monologues.length,0);
  const show=(god:boolean)=>renderToStaticMarkup(<Monologues view={view(g.s,true) as View} god={god} seeking={false} tasks={{speak:"发言"}}/>);
  assert.match(show(true),/委屈.*1号公开对我报查杀/);
  assert.equal(show(false),"");
  g.s.round=4;
  assert.equal(read(g).mood,"平静");
  assert.deepEqual(view(g.s,true).privateState!.monologues[0].emotion,mood);
  g.finish("aborted");
  assert.doesNotMatch(JSON.stringify(view(g.s)),/1号公开对我报查杀|我有点难受/);
  assert.equal(read(day()).mood,"平静");
});

test("betrayal depends on trust held at vote reveal; private inspections cannot affect other seats", () => {
  const g=day();
  g.add("inspect","结果",["p3"],"p3",{targetId:"p1",alignment:"wolf"});
  assert.equal(read(g,"p3").mood,"笃定");
  assert.equal(read(g).mood,"平静");
  const relation = (trust:boolean) => g.add("assessment","自己的判断",["p5"],"p5",
    {assessment:{[trust?"trusted":"suspects"]:[{playerId:"p4",reason:"判断"}],intent:"核对"}});
  relation(true);
  g.add("votes","已揭晓","public",undefined,{votes:{p4:"p5",p2:"p1"}});
  assert.match(read(g).cause!,/曾信任的4号/);
  assert.match(read(g,"p1").cause!,/同伴2号/);
  relation(false);
  assert.match(read(g).cause!,/曾信任的4号/);
});

test("demo expression and private line respond to pressure, with unchanged legal ballot", async () => {
  const g=day();
  g.add("votes","公开票","public",undefined,{votes:{p3:"p5",p6:"p5"}});
  const voice = (await demoProvider(g.packet(),new AbortController().signal)).action as {text:string;monologue:string};
  assert.match(voice.text,/我只想把话说清楚/);
  assert.match(voice.monologue,/没人肯听/);
  const p=g.packet({kind:"vote",playerId:"p5"});
  const cast = async (emotion: typeof p.emotion) => (await demoProvider({...p,emotion},new AbortController().signal)).action as {targetId:string};
  assert.equal((await cast(p.emotion)).targetId,(await cast({mood:"平静",intensity:0})).targetId);
});
