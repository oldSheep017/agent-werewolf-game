import { resizeSeats } from "../shared/lineup";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { renderToStaticMarkup } from "react-dom/server";
import { CharacterPages } from "../client/src/CharacterGallery";
import { portraitUrl } from "../client/src/portraits";
import { CharacterBook, originalCast } from "../server/characters";
import { Game, view } from "../server/engine";
import { createApi } from "../server/http";
import { messages } from "../server/provider";

test("人物志展示常驻人物、发言立绘与独立小传", () => {
  const html = renderToStaticMarkup(<CharacterPages initial={{ revision: 0, people: originalCast }} />);
  assert.equal(originalCast.length, 12);
  assert.match(html, /sean-idle-bust\.webp/);
  assert.match(html, /编辑档案/);
  assert.match(html, /新增人物/);
  for (const p of originalCast) {
    assert.ok(html.includes(p.name));
    assert.ok(p.likes && p.dislikes && p.story && p.habit && p.quote);
    assert.ok(!!portraitUrl(p.portrait, "bust"));
  }
});

test("自定义人物入席，重名与过期写入被拒，发言设定按人物绑定并隔离生活资料", t => {
  const dir = mkdtempSync(join(tmpdir(), "cast-book-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const book = new CharacterBook(dir);
  const first = originalCast[0];
  const image = readFileSync("client/public/cast/wendy-bust.webp");
  const add = { name: "维克", style: first.style, likes: "隐藏的喜好", revision: 0,
    image: "data:image/webp;base64," + image.toString("base64") };
  assert.throws(() => book.save({ ...add, name: first.name }), /名字/);
  assert.throws(() => book.save({ ...add, style: "" }), /性格/);
  assert.throws(() => book.save({ ...add, image: "oops" }), /格式/);
  const { savedId } = book.save(add);
  assert.throws(() => book.save(add), /重新打开/);
  const saved = new CharacterBook(dir);
  const people = saved.read().people;
  assert.equal(people.length, 13);
  const added = people.find(p => p.id === savedId)!;
  assert.deepEqual(saved.image(added.portrait), image);
  assert.equal(saved.image("../.characters"), undefined);
  assert.equal(portraitUrl(added.portrait, "bust"), "/api/portraits/" + added.portrait);
  const game = new Game("demo", undefined, undefined, 6, "standard", [added, ...people.slice(0, 5)]);
  const player = game.s.players.find(p => p.personaId === savedId)!;
  const packet = game.packet({ kind: "speak", playerId: player.id });
  assert.equal(packet.player.name, "维克");
  assert.equal(packet.player.style, first.style);
  assert.ok(JSON.stringify(messages(packet)).includes(first.style));
  assert.ok(!JSON.stringify(game.s).includes(add.likes));
  assert.ok(!JSON.stringify(packet).includes(add.likes));
  assert.equal(new Set(view(game.s).players.map(p => p.name)).size, 6);
});

test("大厅保存新性格后，开局与原局读取各自的人物快照", async t => {
  const dir = mkdtempSync(join(tmpdir(), "cast-api-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const api = createApi(dir);
  async function call(path: string, body?: object) {
    const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
      url: "/api/" + path, method: body ? "POST" : "GET",
      headers: { host: "localhost", "content-type": "application/json" },
    });
    let response = "";
    const res = { writeHead(code: number) { assert.equal(code, 200); }, end(data: string) { response = data; } };
    await api(req as unknown as IncomingMessage, res as unknown as ServerResponse);
    return JSON.parse(response);
  }
  const first = (await call("characters")).people[0];
  await call("characters", { ...first, revision: 0, name: "诺尔", style: "耐心，喜欢问具体时间" });
  const seats = resizeSeats([], 12);
  seats[5].person = first.id;
  const { id } = await call("new", { mode: "demo", size: 12, seats });
  assert.equal((await call("state")).players[5].personaId, first.id);
  await call("characters", { revision: 1, id: first.id, reset: true });
  const find = (v: ReturnType<typeof view>) => v.players.find(p => p.personaId === first.id)!;
  assert.equal(find(await call("state")).name, "诺尔");
  await call("new", { mode: "demo", size: 12 });
  assert.equal(find(await call("state")).name, first.name);
  const archived = find(await call("state?id=" + id));
  assert.equal(archived.style, "耐心，喜欢问具体时间");
  assert.equal(archived.portrait, first.name);
});

test("同一模型扮演十二人时，各席只收到自己的独立人格和公开发言语气示例", () => {
  const agent = { id: "one", label: "one", brand: "custom" as const, modelId: "same", jsonMode: false };
  const game = new Game("model", undefined, [agent], 12, "standard", originalCast);
  assert.equal(new Set(originalCast.map(p => p.soul)).size, 12);
  for (const p of game.s.players) {
    const own = originalCast.find(c => c.id === p.personaId)!;
    const speech = game.packet({ kind: "speak", playerId: p.id });
    const [system, user] = messages(speech);
    assert.ok(system.content.includes(own.soul));
    assert.equal(speech.player.modelId, "same");
    assert.equal(speech.player.quote, own.quote);
    assert.equal(speech.player.personality, undefined);
    for (const other of originalCast.filter(c => c.id !== own.id)) {
      assert.ok(!system.content.includes(other.soul));
      assert.ok(!user.content.includes(other.quote));
    }
    const ballot = game.packet({ kind: "vote", playerId: p.id });
    assert.equal(ballot.player.quote, undefined);
    assert.ok(messages(ballot)[0].content.includes(own.soul));
    assert.ok(!JSON.stringify(view(game.s)).includes(own.quote));
    assert.ok(!("soul" in view(game.s).players[0]));
  }
});

test("旧档补齐内置人格，改名保留绑定，自定义文字仅作为本席数据，恢复不影响原局", t => {
  const dir = mkdtempSync(join(tmpdir(), "cast-soul-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".characters"), JSON.stringify({
    people: originalCast.map(({ soul, ...rest }) => rest), revision: 2,
  }));
  const book = new CharacterBook(dir);
  const first = originalCast[0];
  assert.equal(book.read().people[0].soul, first.soul);
  const soul = "先听完再表态。\n自定义人格哨兵";
  book.save({ id: first.id, revision: 2, name: "诺尔", soul, style: "自定义风格哨兵" });
  const cast = new CharacterBook(dir).read().people;
  const game = new Game("demo", undefined, undefined, 12, "standard", cast);
  const p = game.s.players.find(p => p.personaId === first.id)!;
  assert.equal(p.name, "诺尔");
  book.save({ id: first.id, revision: 3, reset: true });
  assert.equal(book.read().people[0].soul, first.soul);
  const packet = game.packet({ kind: "speak", playerId: p.id });
  assert.equal(packet.player.personality, soul);
  assert.equal(packet.player.soulVersion, undefined);
  const [system, user] = messages(packet);
  assert.doesNotMatch(system.content, /哨兵/);
  assert.ok(!system.content.includes(first.soul));
  assert.match(user.content, /自定义人格哨兵/);
  const other = game.s.players.find(x => x.id !== p.id)!;
  assert.doesNotMatch(JSON.stringify(messages(game.packet({ kind: "speak", playerId: other.id }))), /哨兵/);
  assert.throws(() => book.save({ id: first.id, revision: 4, soul: "长".repeat(601) }), /600/);
});

test("常驻人物的空白人格按永久编号补齐，保留自定义人格", () => {
  const dir = mkdtempSync(join(tmpdir(), "cast-defaults-"));
  try {
    const people = originalCast.map((p, i) => ({ ...p, soul: i % 2 ? "" : "  " }));
    writeFileSync(join(dir, ".characters"), JSON.stringify({people, revision: 0}));
    const book = new CharacterBook(dir);
    assert.deepEqual(book.read().people, originalCast);
    const luke = originalCast.find(p => p.name === "卢克")!;
    book.save({id:luke.id, revision:0, soul:"先核对时间。"});
    assert.equal(new CharacterBook(dir).read().people.find(p => p.id === luke.id)?.soul, "先核对时间。");
    book.save({id:luke.id, revision:1, soul:""});
    assert.equal(book.read().people.find(p => p.id === luke.id)?.soul, luke.soul);
    const added = book.save({revision:2, name:"星禾", style:"平静"});
    assert.equal(added.people.at(-1)?.soul, "");
  } finally { rmSync(dir, {recursive:true, force:true}); }
});
