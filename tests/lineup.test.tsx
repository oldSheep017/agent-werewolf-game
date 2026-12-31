import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Game } from "../server/engine";
import { originalCast } from "../server/characters";
import { resizeSeats, validSetup, type Setup } from "../shared/lineup";
import { SetupEditor } from "../client/src/MatchSetup";
import type { Config } from "../client/src/api";

const pool = Array.from({ length: 8 }, (_, i) => ({
  id: "agent-" + i, brand: "custom" as const, label: "演员 " + i, modelId: "model-" + i, jsonMode: false,
}));
function fixture(): Setup {
  const seats = resizeSeats([], 12);
  seats[0] = { person: originalCast[7].id, model: pool[0].modelId };
  seats[4].model = pool[0].modelId;
  seats[11].person = originalCast[2].id;
  return { size: 12, mode: "model", board: "wolfKing", calls: 90, rounds: 7, seats };
}

test("12 人 8 模型允许指定同一模型，随机席位先补齐未使用模型，人物不重复", () => {
  const setup = fixture();
  for (let n = 0; n < 20; n++) {
    const { players } = new Game("model", undefined, pool, 12, "wolfKing", originalCast, setup.seats).s;
    assert.equal(players[0].personaId, originalCast[7].id);
    assert.equal(players[11].personaId, originalCast[2].id);
    assert.equal(new Set(players.map(p => p.personaId)).size, 12);
    assert.equal(players[0].agent?.id, pool[0].id);
    assert.equal(players[4].agent?.id, pool[0].id);
    assert.notEqual(players[0].agent, players[4].agent);
    assert.ok(players.some(p => p.role === "wolfKing"));
    for (const a of pool) assert.ok([1, 2].includes(players.filter(p => p.agent?.id === a.id).length));
  }
});

test("所有席位均可指定同一模型，缩小板型及切换演示不改变原预设", () => {
  const setup = fixture();
  setup.seats.forEach(s => { s.model = pool[3].modelId; });
  const game = new Game("model", undefined, pool, 12, "standard", originalCast, setup.seats);
  assert.ok(game.s.players.every(p => p.agent?.id === pool[3].id));
  const demo = resizeSeats(setup.seats, 6, true);
  assert.equal(demo[0].person, originalCast[7].id);
  assert.equal(demo.length, 6);
  assert.ok(demo.every(s => !s.model));
  assert.deepEqual(resizeSeats(demo, 9)[8], { person: "", model: "" });
  assert.equal(setup.seats[0].model, pool[3].modelId);
});

test("拒绝失效人物、重复人物、未启用模型、无效预设和非法席位", () => {
  const { seats } = fixture();
  const start = () => new Game("model", undefined, pool, 12, "standard", originalCast, seats);
  seats[1].person = seats[0].person;
  assert.throws(start, /重复/);
  seats[1].person = "unknown";
  assert.throws(start, /人物不存在/);
  seats[1] = { person: "", model: "disabled" };
  assert.throws(start, /模型未启用/);
  assert.throws(() => new Game("demo", undefined, undefined, 12, "standard", originalCast, seats), /演示模式/);
  seats.pop();
  assert.throws(start, /席位数量/);
  assert.ok(validSetup(JSON.parse(JSON.stringify(fixture()))));
  for (const bad of [{ winRule: "invalid" }, { calls: 0 }, { rounds: 13 }, { size: 9 }, { seats: [null] }, { mode: "demo" }])
    assert.ok(!validSetup({ ...fixture(), ...bad }));
});

test("配置中心渲染席位、预设与失效提示，演示隐藏模型选择", () => {
  const config: Config = { agents: pool, ready: true, model: "", defaultBase: "", hasDefaultKey: false,
    connections: [], priceDate: null, rules: [], priced: false };
  const setup = fixture();
  const render = () => renderToStaticMarkup(<SetupEditor people={originalCast} initial={setup}
    busy={false} config={config} onApply={() => {}} />);
  const html = render();
  assert.equal(html.match(/号人物"/g)?.length, 12);
  assert.equal(html.match(/号模型"/g)?.length, 12);
  assert.match(html, /保存预设/);
  assert.equal(html.match(/name="winRule"/g)?.length, 3);
  assert.match(html, /存活狼人数量达到或超过/);
  setup.winRule = "edge";
  assert.match(render(), /村民全部出局，或让神职全部出局/);
  setup.winRule = "city";
  assert.match(render(), /让所有好人出局/);
  assert.equal(html.match(/role="combobox"/g)?.length, 27);
  assert.doesNotMatch(html, /<select[ >]/);
  assert.match(html, /aria-disabled="true"[^>]*aria-label="载入预设"/);
  assert.match(html, /指定 2 人/);
  setup.seats[2].model = "missing";
  assert.match(render(), /标红的席位已失效/);
  setup.mode = "demo";
  setup.seats = resizeSeats(setup.seats, 12, true);
  assert.doesNotMatch(render(), /号模型"/);
});
