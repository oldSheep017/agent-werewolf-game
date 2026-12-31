import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultSetup, defaults, prefKey } from "../client/src/preferences";
import { makeBackup, presetKey, previewBackup, restoreBackup } from "../client/src/settings-backup";
import { AboutPanel, DataPanel } from "../client/src/SystemPanels";

const setup = defaultSetup(defaults, true);
const first = { name: "月夜", setup };
const second = { name: "白昼", setup };
const backup = makeBackup({ ...defaults, god: true }, [first, second]);

test("导出只保留已知字段，不混入连接、角色和存档", () => {
  const prefs = { ...defaults, apiKey: "secret" };
  const value = { ...setup, connection: "secret", seats: setup.seats.map(s => ({ ...s, role: "secret" })) };
  const data = makeBackup(prefs, [{ name: "月夜", setup: value }]);
  assert.doesNotMatch(JSON.stringify(data), /secret/);
  assert.deepEqual(data.presets, [first]);
});

test("导入预览区分更改、同名覆盖、新增，保留其他预设", () => {
  const third = { name: "新月", setup };
  const original = [{ ...first, setup: { ...setup, rounds: 2 } }, third];
  const plan = previewBackup(JSON.stringify(backup), defaults, original);
  assert.deepEqual(plan.duplicates, ["月夜"]);
  assert.equal(plan.added, 1);
  assert.equal(plan.changes, 1);
  assert.deepEqual(plan.merged, [first, third, second]);
  assert.equal(original[0].setup.rounds, 2);
});

test("错误版本、重复预设、非法席位和损坏偏好均拒绝导入", () => {
  for (const value of [{}, { ...backup, version: 2 }, { ...backup, presets: [first, first] },
    { ...backup, prefs: { ...defaults, retries: 99 } }, { ...backup, prefs: {} },
    { ...backup, presets: [{ ...first, setup: { ...setup, seats: [] } }] }])
    assert.throws(() => previewBackup(JSON.stringify(value), defaults, []));
  assert.throws(() => previewBackup("!", defaults, []));
});

test("导入写入失败回滚，拒绝覆盖预览后改变的阵容", () => {
  const values = new Map([[prefKey, JSON.stringify(defaults)]]);
  let fail = true;
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem(k: string, v: string) {
      if (fail && k === presetKey) throw new Error("quota");
      values.set(k, v);
    },
    removeItem(k: string) { values.delete(k); },
  };
  const plan = previewBackup(JSON.stringify(backup), defaults, []);
  assert.throws(() => restoreBackup(storage, plan, []), /quota/);
  assert.equal(values.get(prefKey), JSON.stringify(defaults));
  fail = false;
  restoreBackup(storage, plan, []);
  assert.equal(values.get(prefKey), JSON.stringify(backup.prefs));
  assert.equal(values.get(presetKey), JSON.stringify(backup.presets));
  assert.throws(() => restoreBackup(storage, plan, []), /其他窗口/);
});

test("数据和关于面板有档案入口、备份范围说明及诊断操作", () => {
  const data = renderToStaticMarkup(<DataPanel prefs={defaults} update={() => {}} onArchive={() => {}} />);
  assert.match(data, /打开本机档案/);
  assert.match(data, /密钥均不导出/);
  const about = renderToStaticMarkup(<AboutPanel saved={false} onRules={() => {}} />);
  assert.match(about, /仅本次生效/);
  assert.match(about, /复制诊断信息/);
});

test("预设导出与导入保留胜负规则，兼容旧预设", () => {
  const data = makeBackup(defaults, [first, { name: "屠城局", setup: { ...setup, winRule: "city" } }]);
  const plan = previewBackup(JSON.stringify(data), defaults, []);
  assert.deepEqual(plan.merged.map(p => p.setup.winRule), [undefined, "city"]);
});
