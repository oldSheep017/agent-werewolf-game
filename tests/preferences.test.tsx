import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { categories, defaultSetup, defaults, parsePreferences } from "../client/src/preferences";
import { SettingsCenter } from "../client/src/SettingsCenter";
import { defaultPace, parsePace } from "../shared/pace";

test("设置项逐一对应默认偏好，损坏字段独立回退", () => {
  const keys = categories.flatMap(c => c.fields.map(f => f.key));
  assert.deepEqual(keys.sort(), Object.keys(defaults).sort());
  assert.deepEqual(parsePreferences(null), defaults);
  assert.deepEqual(parsePreferences({ master: 0, god: "false", motion: "off", zoom: "500",
    fastNight: true, holdMs: -1, volume: 200, unknown: true }),
    { ...defaults, master: 0, motion: "off", fastNight: true });
});

test("设置面板提供八个栏目和恢复入口，存储不可用时提示用户", () => {
  assert.equal(categories.length, 6);
  const html = renderToStaticMarkup(<SettingsCenter prefs={defaults} update={() => {}} saved={false} onRules={() => {}} onArchive={() => {}} />);
  for (const c of categories) assert.ok(html.includes(c.title));
  assert.match(html, /数据管理/);
  assert.match(html, /关于系统/);
  assert.match(html, /恢复默认设置/);
  assert.match(html, /无法保存/);
});

test("演出节奏允许无等待，拒绝越界值与非布尔快速夜晚", () => {
  const instant = { holdMs: 0, actionMs: 0, fastNight: true };
  assert.deepEqual(parsePace(instant), instant);
  for (const patch of [{ holdMs: 10001 }, { actionMs: 0.1 }, { actionMs: 3001 }, { fastNight: 1 }])
    assert.throws(() => parsePace({ ...defaultPace, ...patch }), /演出间隔无效/);
});

test("开局默认值匹配合法板型，模型不可用时回退演示", () => {
  const prefs = parsePreferences({ defaultBoard: "wolfKing", defaultRounds: 12, defaultCalls: 1 });
  const setup = defaultSetup(prefs, true);
  assert.equal(setup.mode, "model");
  assert.equal(setup.board, "wolfKing");
  assert.equal(setup.size, 12);
  assert.equal(setup.seats.length, 12);
  assert.equal(setup.rounds, 12);
  assert.equal(setup.calls, 1);
  assert.equal(defaultSetup(prefs, false).mode, "demo");
  assert.equal(defaultSetup({ ...prefs, defaultMode: "demo" }, true).mode, "demo");
  assert.deepEqual(parsePreferences({ defaultBoard: "7", defaultRounds: 13, timeoutMs: 15555,
    defaultCalls: 0, retries: 4, speechFocus: "unknown" }), defaults);
});
