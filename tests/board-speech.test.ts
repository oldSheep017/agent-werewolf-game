import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../server/engine";
import { messages } from "../server/provider";

const example = "先听我说一句。平安夜这事儿，5号问得挺急。我是守卫，首夜守的是我自己，理由很简单。";
const task = { kind: "speak" as const, playerId: "p1" };
const speech = (text: string) => ({ type:"speak" as const, text, strategySummary:"解释平安夜" });

test("按板型下发规则、跳法和技能示例", () => {
  for (const size of [6,9,12] as const) {
    const g = new Game("demo",undefined,undefined,size);
    const wolf = g.s.players.find(p=>p.role==="wolf")!;
    for (const kind of ["speak","wolfDiscuss"] as const) {
      const system = messages(g.packet({kind,playerId:wolf.id}))[0].content;
      assert.doesNotMatch(system,/守卫每夜|守卫只能|守卫说明|跳守卫|任何身份都可以跳/);
      assert.equal(system.includes("猎人被狼人夜杀"),size!==6);
      assert.equal(system.includes("警长竞选"),size===12);
      assert.match(system,/不能空刀/);
      assert.equal(system.includes("白痴被放逐时"),size===12);
    }
    if (size!==6) assert.doesNotThrow(()=>g.validate(speech("我是猎人。"),task));
  }
  const king = new Game("demo",undefined,undefined,12,"wolfKing");
  assert.doesNotThrow(()=>king.validate(speech(example),task));
  const prompt = messages(king.packet(task))[0].content;
  assert.match(prompt,/守卫每夜/);
  assert.doesNotMatch(prompt,/白痴被放逐时|白痴谈翻牌/);
});


test("六人局保留错误自称，其他玩家能看见原话并质疑，不改变真实身份", () => {
  const g = new Game();
  const identities = g.s.players.map(p => p.role);
  g.s.stage = "day";
  g.s.round = 1;
  g.s.tasks = [{kind:"speak",playerId:"p6"},task];
  g.apply(speech(example));
  const listener = g.packet();
  assert.ok(listener.absent.includes("守卫"));
  assert.ok(listener.memory.some(e => e.playerId === "p6" && e.text === example && e.source === "statement"));
  assert.ok(listener.cognition?.declarations.some(d => d.playerId === "p6" && d.kind === "role" && d.claimedRole === "guard"));
  assert.match(messages(listener)[0].content,/可结合原话质疑/);
  g.apply(speech("6号，这局根本没有守卫。平安夜你守了什么？"));
  assert.deepEqual(g.s.players.map(p => p.role), identities);
  assert.equal(g.s.events.filter(e => e.type === "speech").length,2);
});
