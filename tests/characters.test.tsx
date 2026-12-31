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
import { galleryPortrait, portraitUrl, portraits } from "../client/src/portraits";
import { Cast } from "../client/src/home/Cast";
import { characterFields, type CharacterField } from "../shared/characters";
import { legacyResidents } from "../server/legacy-residents";
import { CharacterBook, originalCast } from "../server/characters";
import { Game, view } from "../server/engine";
import { createApi } from "../server/http";
import { messages } from "../server/provider";

test("人物志的场景立绘与对局半身像独立，官网与大厅共用十二份人物档案", () => {
  const html = renderToStaticMarkup(<CharacterPages initial={{ revision: 0, people: originalCast }} />);
  assert.equal(originalCast.length, 12);
  const site = renderToStaticMarkup(<Cast music={{current:null}} sample={{current:null}} />);
  assert.match(html, /gallery\/sean\.webp/);
  assert.match(site, /gallery\/wendy\.webp/);
  const portraitLayer = site.split('class="cast-art">')[1].split("</div>")[0];
  assert.equal(portraitLayer.match(/<img /g)?.length, 12);
  assert.doesNotMatch(portraitLayer, /<canvas/);
  assert.doesNotMatch(html + site, /-idle(-bust)?\.webp/);
  assert.equal(new Set(originalCast.map(p => p.quote)).size, 12);
  assert.equal(new Set(originalCast.map(p => p.style)).size, 12);
  assert.match(html, /编辑档案/);
  assert.match(html, /新增人物/);
  for (const p of originalCast) {
    assert.ok(html.includes(p.name));
    assert.ok(p.likes && p.dislikes && p.story && p.habit && p.quote);
    const url = galleryPortrait(p.portrait)!;
    assert.ok(html.includes(url) && site.includes(url), p.name);
    assert.equal(url, "/cast/gallery/" + portraits.get(p.name) + ".webp");
    assert.equal(readFileSync("client/public" + url).toString("ascii", 8, 12), "WEBP");
    assert.equal(portraitUrl(p.portrait, "bust"), "/cast/" + portraits.get(p.name) + "-bust.webp");
    for (const key of Object.keys(characterFields) as CharacterField[]) {
      assert.ok(p[key] && p[key].length <= characterFields[key][1], p.name + key);
    }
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
  assert.equal(galleryPortrait(added.portrait), "/api/portraits/" + added.portrait);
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

test("旧人物志按字段更新默认文案，保留改名、手写人格、自定义立绘和音色映射", t => {
  const dir = mkdtempSync(join(tmpdir(), "cast-town-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = originalCast.map(p => ({ ...p, ...legacyResidents.get(p.id), soul: "" }));
  const custom = { name: "小树", likes: "苦橙", soul: "我喜欢先听再说。", portrait: "a".repeat(64) };
  Object.assign(old[4], custom);
  const voiceBindings = { p5: { bailian: "Maia" } };
  writeFileSync(join(dir, ".characters"), JSON.stringify({ people: old, revision: 9, voiceBindings }));
  const book = new CharacterBook(dir);
  assert.deepEqual(book.read().people, originalCast.map(p => p.id === "p5" ? { ...p, ...custom } : p));
  assert.deepEqual(book.read().voiceBindings, voiceBindings);
  assert.equal(book.read().revision, 9);
  book.save({id:"p1", revision:9, habit:"收藏旧船票"});
  assert.deepEqual(new CharacterBook(dir).read(), book.read());
});

test("旧版乔伊默认设定迁移为寄居蟹并保留用户修改", t => {
  const dir = mkdtempSync(join(tmpdir(), "cast-joey-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const joey = originalCast.find(p => p.id === "p6")!;
  const old = { ...joey, tag: "一件斗篷里的三只鼠", likes: "自己写的喜好",
    soul: "栗子敢押，奶酪找反例，豆豆担心押错。三只鼠共用乔伊一席一票，信息相同。\n偶尔以「我们仨」开头再改口，合成一段话、一个选择，不写分角台本。\n猜错就认。伪装时可借分歧试探风向。" };
  writeFileSync(join(dir, ".characters"), JSON.stringify({ people: [old], revision: 3 }));
  const upgraded = new CharacterBook(dir).read().people[0];
  assert.equal(upgraded.tag, joey.tag);
  assert.equal(upgraded.soul, joey.soul);
  assert.equal(upgraded.likes, "自己写的喜好");
});

test("动物居民迁移旧版默认资料，同时保留自定义性格、音色与立绘", t => {
  const dir = mkdtempSync(join(tmpdir(), "cast-animals-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = originalCast.filter(p => ["p1", "p2", "p7"].includes(p.id)).map(p => ({...p}));
  Object.assign(old[0], {tag:"阁楼里的星图学者", habit:"满屋找铅笔，最后总能从发髻里拔出两支。", style:"自定义性格", portrait:"a".repeat(64)});
  Object.assign(old[1], {tag:"红炉边的铁匠学徒", habit:"要下狠心时，先把黄发带扎紧一圈。"});
  Object.assign(old[2], {tag:"白浪号船长", habit:"听见两个互相冲突的主张，会在指间打一个绳结。"});
  const voiceBindings = {p1:{bailian:"custom"}};
  writeFileSync(join(dir,".characters"),JSON.stringify({people:old,revision:4,voiceBindings}));
  const restored = new CharacterBook(dir).read();
  for(const p of restored.people) {
    const current=originalCast.find(candidate=>candidate.id===p.id)!;
    assert.equal(p.tag,current.tag);
    assert.equal(p.habit,current.habit);
  }
  assert.equal(restored.people[0].style,"自定义性格");
  assert.equal(restored.people[0].portrait,"a".repeat(64));
  assert.deepEqual(restored.voiceBindings,voiceBindings);
});
