import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { HistoryPage } from "../client/src/CharacterHistory";
import { CharacterEngine } from "../server/character-engine";
import { FileExperienceStore } from "../server/character-engine/files";
import { originalCast } from "../server/characters";
import { Game, view } from "../server/engine";
import { Session } from "../server/session";
import { openingMemories, werewolfExperience } from "../server/werewolf-characters";
import { messages } from "../server/provider";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "character-engine-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const people = structuredClone(originalCast);
  const load = () => new CharacterEngine(() => people, new FileExperienceStore(dir));
  return { load, people, engine: load() };
}

function finished() {
  const g = new Game("model");
  g.s.players.forEach((p,i) => { p.personaId = "p" + (6-i); });
  g.add("votes", "not copied", "public", undefined, { votes: { p1:"p2", p3:"p2", p4:null } });
  g.add("votes", "not copied", "public", undefined, { votes: { p1:"p2" } });
  g.add("votes", "private", ["p1"], undefined, { votes: { p4:"p2" } });
  g.add("sheriffVote", "hidden", ["p3"], "p3", { targetId:"p2" });
  g.finish("good");
  return g.s;
}

test("seat mapping, directional interactions, capped scoring, private evidence exclusion and idempotency", t => {
  const { engine, load } = fixture(t);
  const state = finished();
  const entry = werewolfExperience(state)!;
  assert.equal(engine.recordExperience(entry), true);
  assert.equal(load().recordExperience(entry), false);
  const wendy = engine.history("p5");
  assert.equal(wendy.encounters, 1);
  assert.equal(wendy.memories.length, 3);
  assert.equal(wendy.relationships.find(r => r.peer === "p6")!.opposed, 1);
  assert.equal(wendy.relationships.find(r => r.peer === "p3")!.opposed, 0);
  assert.equal(engine.getRelationships("p6").find(r => r.peer === "p5")!.opposed, 0);
  assert.equal(engine.getRelationships("p6").find(r => r.peer === "p4")!.aligned, 1);
  assert.doesNotMatch(JSON.stringify(entry), /not copied|private|hidden|modelId|agentId|seat|role|team/);
  assert.deepEqual(load().history("p5"), wendy);
});

test("unresolved, duplicate, demo and unfinished records are never attributed by seat", () => {
  const state = finished();
  assert.equal(werewolfExperience({ ...state, mode: "demo" }), undefined);
  assert.equal(werewolfExperience({ ...state, result: "aborted" }), undefined);
  assert.equal(werewolfExperience({ ...state, result: null }), undefined);
  state.players[0].personaId = state.players[1].personaId;
  assert.equal(werewolfExperience(state), undefined);
  delete state.players[0].personaId;
  assert.equal(werewolfExperience(state), undefined);
});

test("a second game can use the same character, without changing soul or exposing absent peers", t => {
  const { engine, people } = fixture(t);
  const original = engine.getSoul("p5");
  const entry = werewolfExperience(finished())!;
  engine.recordExperience(entry);
  const other = { source: "other-game", reference: entry.reference, date: entry.date,
    participants: ["p5", "p6"], observations: [{ owner:"p5", peer:"p6", event:1,
      kind:"supported" as const, description:"对方支持了我的提议。" }] };
  engine.recordExperience(other);
  people.find(p => p.id === "p6")!.name = "新名字";
  const context = engine.buildCharacterContext("p5", ["p6"]);
  assert.equal(context.relationships.length, 1);
  assert.equal(context.relationships[0].shared, 2);
  assert.equal(context.relationships[0].supported, 1);
  assert.ok(context.memories.every(m => m.peer === "p6" && m.owner === "p5"));
  context.character.soul = "changed";
  assert.equal(engine.getSoul("p5"), original);
  assert.equal(engine.getCharacter("p6").name, "新名字");
  assert.throws(() => engine.recordExperience({ ...other, participants: ["p5", "p4"] }));
  assert.throws(() => engine.getMemories("unknown"));
});

test("character follows seat and model changes, snapshot survives resume, only public speech uses it", t => {
  const { engine, people } = fixture(t);
  engine.recordExperience(werewolfExperience(finished())!);
  const seats = ["p5", "p6", "p7", "p8", "p9", "p10"].map(person => ({ person, model:"" }));
  const s = new Session("model", undefined, undefined, undefined, undefined, 6, undefined, "standard", people,
    seats, state => openingMemories(engine, state));
  const g = s.game;
  const player = g.s.players.find(p => p.personaId === "p5")!;
  const task = { kind: "speak" as const, playerId: player.id };
  const notes = g.packet(task).acquaintances!;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].name, engine.getCharacter("p6").name);
  assert.match(notes[0].recollection!, /投了我/);
  player.agent = { ...player.agent!, modelId: "another-model" };
  player.role = "wolf";
  assert.deepEqual(g.packet(task).acquaintances, notes);
  assert.equal(g.packet({ ...task, kind:"vote" }).acquaintances, undefined);
  assert.equal(g.packet({ ...task, kind:"wolfDiscuss" }).acquaintances, undefined);
  assert.equal(g.packet({ ...task, playerId: "p3" }).acquaintances, undefined);
  assert.match(messages(g.packet(task))[0].content, /不是本局证据/);
  assert.ok(!("openingMemories" in view(g.s)));
  const resumed = new Session("model", undefined, undefined, undefined, undefined, 6, s.frames);
  assert.deepEqual(resumed.game.packet(task).acquaintances, notes);
  assert.equal(openingMemories(engine, new Game("demo").s), undefined);
});

test("gallery shows the individual perspective and source event, including empty history", t => {
  const { engine, people } = fixture(t);
  const page = (journal: boolean) => renderToStaticMarkup(<HistoryPage history={engine.history("p5")} people={people} journal={journal} />);
  assert.match(page(false), /故事还没开始/);
  engine.recordExperience(werewolfExperience(finished())!);
  assert.match(page(false), /乔伊/);
  assert.equal(page(true).match(/事件 #/g)?.length, 2);
  assert.match(page(true), /他们都投了我/);
  assert.doesNotMatch(page(true), /private|hidden/);
});
