import assert from "node:assert/strict";
import { test } from "node:test";
import { Game, view, type Action, type Kind, type Role } from "../server/engine";
import { demoProvider, messages } from "../server/provider";

function game() {
  const g = new Game();
  const roles: Role[] = ["wolf", "wolf", "seer", "witch", "villager", "villager"];
  g.s.players.forEach((p,i) => p.role = roles[i]);
  g.s.round = 1;
  g.s.stage = "night";
  return g;
}
const packet = (g: Game, playerId: string, kind: Kind = "speak") => g.packet({playerId, kind});
const demo = async (g: Game, playerId: string, kind: Kind) => {
  const p = packet(g, playerId, kind);
  const a = (await demoProvider(p, new AbortController().signal)).action as Action;
  g.validate(a, {playerId, kind});
  return a;
};
const plan = "明天我跳预言家，倒钩查杀2号玩家。今晚刀5号玩家。";

test("wolf council is private, current-night only and separate from sealed ballots", () => {
  const g = game();
  g.add("wolfDiscuss", plan, ["p1","p2"], "p1");
  g.add("wolfVote","私票哨兵",["p1"],"p1",{targetId:"p6"});
  g.add("wolfDiscuss","如果刀4号，要不要改刀3号？",["p1","p2"],"p2");
  const wolf = packet(g,"p2","wolfVote");
  assert.deepEqual(wolf.coordination?.council?.proposals.map(x => [x.attack,x.hook]),
    [["p5","p2"],[undefined,undefined]]);
  assert.doesNotMatch(JSON.stringify(wolf), /私票哨兵/);
  assert.doesNotMatch(JSON.stringify(view(g.s)), /倒钩查杀|私票哨兵|council/);
  const good = packet(g,"p3");
  assert.doesNotMatch(JSON.stringify(messages(good)), /倒钩查杀2号|私票哨兵|council/);
  g.s.round++;
  g.s.players[0].alive = false;
  const next = packet(g,"p2","wolfDiscuss");
  assert.deepEqual(next.coordination?.council,{active:["p2"],proposals:[]});
  assert.match(messages(next)[0].content,/仅剩一狼/);
});

test("questions identify the next speech without presuming an answer, only first public ballots group voters", () => {
  const g = game();
  g.s.stage = "day";
  g.add("speech","“3号，你投谁？”我在复述。13号，你投谁？","public","p4");
  g.add("speech","3号，你为什么验他？",["p1","p2"],"p1");
  g.add("speech","3号玩家，你为什么选4号查验？","public","p6");
  const asked = packet(g,"p3").coordination!.questions!;
  assert.equal(asked.length,1);
  assert.deepEqual(asked[0],{from:"p6",to:"p3",eventId:g.s.events.at(-1)!.id});
  g.add("speech","先听其他人。","public","p3");
  const nextId = g.s.events.at(-1)!.id;
  g.add("votes","首轮","public",undefined,{votes:{p1:"p3",p4:"p3",p5:null,p6:null}});
  g.add("votes","重投","public",undefined,{votes:{p1:"p4",p6:"p4"},runoff:true});
  g.add("votes","隐藏",["p1"],undefined,{votes:{p1:"p2",p6:"p2"}});
  const ctx = packet(g,"p6","vote").coordination!;
  assert.equal(ctx.questions![0].nextSpeech,nextId);
  assert.equal(asked[0].nextSpeech,undefined);
  assert.deepEqual(ctx.blocs?.map(b=>[b.target,b.voters]),[["p3",["p1","p4"]]]);
  assert.ok(!ctx.council);
  g.s.round += 2;
  assert.equal(packet(g,"p6").coordination,undefined);
});

test("demo hook waits for public claim and permits sacrifice without private suspicion", async () => {
  const g = game();
  g.add("wolfDiscuss",plan,["p1","p2"],"p1");
  g.add("wolfDiscuss","等你起跳，我再接话。",["p1","p2"],"p2");
  assert.equal((await demo(g,"p2","wolfVote")).targetId,"p5");
  g.s.stage = "day";
  assert.doesNotMatch((await demo(g,"p2","speak")).text!,/查杀|倒钩/);
  const claim = await demo(g,"p1","speak");
  g.add("speech",claim.text!,"public","p1");
  assert.match((await demo(g,"p2","speak")).text!,/不认这张查杀/);
  const ballot = await demo(g,"p1","vote");
  assert.equal(ballot.targetId,"p2");
  assert.ok(!ballot.assessment?.suspects.some(x => x.playerId === "p2"));
  g.s.players[5].alive = false;
  assert.notEqual((await demo(g,"p1","vote")).targetId,"p2");
});

test("demo public challenge gets an answer tied to the prior report", async () => {
  const g = game();
  g.s.stage = "day";
  g.add("speech","我是预言家。昨晚我验了2号是狼人。","public","p3");
  const question = await demo(g,"p6","speak");
  assert.match(question.text!,/3号玩家，你为什么选2号玩家查验/);
  g.add("speech",question.text!,"public","p6");
  assert.match((await demo(g,"p3","speak")).text!,/回6号玩家.*2号玩家为狼人/);
});

test("wolf king distinguishes a proposal from another speaker's claim and adapts when the target leaves", () => {
  const g = new Game("demo",undefined,undefined,12,"wolfKing");
  const king = g.s.players.find(x => x.role === "wolfKing")!.id;
  const [author, target] = g.s.players.filter(x => x.role === "wolf").map(x => x.id);
  const number = target.slice(1);
  g.begin();
  g.add("wolfDiscuss",`明天我跳预言家，倒钩查杀${number}号。`,[author,target,king],author);
  g.s.stage = "day";
  const report = `我昨晚验了${number}号是狼。`;
  g.add("speech",report,"public",king);
  assert.equal(packet(g,king).coordination?.council?.airedHooks,undefined);
  g.add("speech",report,"public",author);
  const bomb = packet(g,king,"wolfBomb");
  assert.equal(bomb.coordination?.council?.airedHooks?.[0].target,target);
  assert.match(messages(bomb)[0].content,/取消放逐/);
  g.s.players.find(x => x.id === target)!.alive = false;
  const updated = packet(g,king).coordination!.council!;
  assert.equal(updated.airedHooks,undefined);
  assert.ok(!updated.active.includes(target));
});
