import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, view, type Packet } from "../server/engine";
import { messages } from "../server/provider";
import { originalCast } from "../server/characters";
import { soulReference } from "../server/souls";
import { Session } from "../server/session";
import { ContextOverflow, estimateTokens, prepareContext } from "../server/context-window";
import { readCompletion } from "../server/streaming";

const measure = (p: Packet) => estimateTokens(messages(p));
function longGame() {
  const game = new Game("demo", { rounds:12, calls:200 }, undefined, 12, "wolfKing");
  game.begin();
  const p = game.packet();
  p.round = 10;
  p.mind = { suspects:[{playerId:"p2", reason:"改口"}], trusted:[] };
  p.memory = Array.from({length:120}, (_,i) => ({
    id:i+1, round:Math.floor(i/12)+1, stage:"day", type:"speech", audience:"public",
    playerId:i === 0 ? "p2" : "p3", source:"statement",
    text:i === 0 ? "我是预言家。今天我投4号。" : "我想先听听其他人的看法。".repeat(38),
  }));
  p.memory.push({id:121,round:10,stage:"day",type:"votes",text:"放逐票",audience:"public",source:"publicFact", data:{votes:{p3:"p2"}}},
    {id:122,round:10,stage:"night",type:"inspect",text:"查验结果",audience:[p.player.id],source:"privateFact"});
  return p;
}

test("长局优先本轮与相关原文，保留声明、票型、私有结果与人格，不改存档", () => {
  const p = longGame(), before = structuredClone(p);
  const {packet,context} = prepareContext(p, 16384, measure);
  assert.ok(context.compressed && !context.blocked && context.omitted > 0);
  assert.equal(measure(packet),context.estimated);
  assert.ok(context.estimated + context.reserved <= context.window * .93);
  assert.ok(context.retrieved.includes(1));
  assert.deepEqual(packet.memory[0], p.memory[0]);
  assert.equal(packet.history?.claims.length,2);
  assert.deepEqual(packet.memory.slice(-14), p.memory.slice(-14));
  assert.deepEqual(p,before);
  assert.deepEqual(packet.player,p.player);
  assert.deepEqual(packet.cognition,p.cognition);
  const tiny = prepareContext(p,8192,measure);
  assert.ok(tiny.context.blocked || tiny.context.estimated + tiny.context.reserved <= 8192 * .93);
  const busy = structuredClone(p);
  for (const e of busy.memory.slice(-26)) e.round = 10;
  const small = prepareContext(busy,16384,measure);
  assert.ok(!small.context.blocked && small.context.excerpts);
  assert.equal(small.packet.memory.filter(e => e.round === 10).length,26);
  assert.equal(prepareContext(p,131072,measure).packet,p);
});

test("十二位月下镇居民在长局中仍能同时保留本轮原话和早期相关声明", () => {
  const base = longGame();
  for (const {id, name, style, soul} of originalCast) {
    const player = { ...base.player, name, style, ...soulReference(id, soul) };
    const { packet, context } = prepareContext({ ...base, player }, 16384, measure);
    assert.ok(context.retrieved.includes(1), name);
    assert.deepEqual(packet.memory.slice(-14), base.memory.slice(-14), name);
    assert.deepEqual(packet.player, player);
  }
});

test("超限一次后缩减重试，原行动只执行一次，普通观众无审计", async () => {
  const reserves: (number|undefined)[] = [];
  const s = new Session("model", undefined, async (p,_s,_c,_a,_t,_ai,reserve) => {
    reserves.push(reserve);
    if (reserves.length === 1) throw new ContextOverflow();
    return {elapsedMs:1, inputTokens:1200, action:{type:p.task.type, text:"先听听。",strategySummary:"观察"}};
  });
  await s.step();
  await s.step();
  assert.deepEqual(reserves,[2400,1024]);
  assert.equal(s.game.s.audits.at(-1)?.context?.retry,true);
  assert.equal(s.game.s.events.filter(e=>e.type==="wolfDiscuss").length,1);
  assert.equal(view(s.game.s,false).privateState,null);
  assert.equal(s.game.s.usage.calls,2);
});

test("必要事实过长时本地暂停，不消耗请求次数，不泄露其他座位信息",async () => {
  const s = new Session("model",undefined,async () => {throw new Error("unexpected");});
  await s.step();
  const t = s.game.task()!;
  s.game.s.events.push({id:500,round:1,stage:"night",type:"night",audience:"public",text:"夜".repeat(40000)},
    {id:501,round:1,stage:"night",type:"inspect",audience:["other"],text:"不可见"});
  await s.step();
  assert.equal(s.game.s.usage.calls,0);
  assert.ok(s.game.s.audits[0].context?.blocked);
  assert.ok(!JSON.stringify(s.game.s.audits).includes("不可见"));
  assert.deepEqual(s.game.task(),t);
});

test("流式与 JSON 超限错误不存服务商原文",async () => {
  const error = {code:"context_length_exceeded",message:"secret"};
  for (const response of [Response.json({error}),new Response('data: '+JSON.stringify({error})+'\n\n',{headers:{"Content-Type":"text/event-stream"}})]) {
    await assert.rejects(readCompletion(response),e => e instanceof ContextOverflow && !e.message.includes("secret"));
  }
});
