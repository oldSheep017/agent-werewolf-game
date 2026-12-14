import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { addressOptions, ModelConnections, testQueue } from "../client/src/ModelConnections";
import type { AgentSpec } from "../shared/agents";

test("模型接入可选本机和自定义地址，未测试前禁用入池按钮", () => {
  const agent: AgentSpec = { id: "custom-test", brand: "custom", modelId: "studio/moon", label: "moon", jsonMode: false };
  const html = renderToStaticMarkup(<ModelConnections config={{
    defaultBase: "", hasDefaultKey: false, ready: false, model: "", agents: [], rules: [],
    connections: [{ agent, base: "https://example.com/v1", enabled: false }],
    priced: false, priceDate: null,
  }} onChange={() => {}} />);
  assert.match(html, /role="combobox"[^>]*aria-label="API 地址"/);
  const options = addressOptions({ defaultBase: "", connections: [] });
  assert.deepEqual(options.at(-1), { value: "", label: "自定义地址…" });
  assert.ok(options.some(o => o.value === "http://127.0.0.1:11434/v1"));
  assert.match(html, /type="password"/);
  assert.match(html, /disabled=""[^>]*>加入模型池/);
  assert.match(html, /aria-checked="false"/);
  assert.match(html, /批量测试已启用/);
  assert.match(html, /尚未测试/);
  assert.match(html, />编辑<\/button>/);
  assert.match(html, />删除<\/button>/);
  assert.match(html, /studio\/moon/);
  assert.match(html, /aria-label="上下文窗口"/);
  assert.match(html, /aria-label="moon 上下文窗口"/);
});

test("批量复测最多两路并发，单项失败不影响其余模型，停止后不再派发", async () => {
  const rows = [1, 2, 3, 4, 5];
  let active = 0, peak = 0;
  const steps: number[] = [];
  const check = async (n: number) => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return n !== 2;
  };
  const all = await testQueue(rows, () => false, check, done => steps.push(done));
  assert.deepEqual(all, { done: 5, failed: 1, remaining: 0 });
  assert.equal(peak, 2);
  assert.deepEqual(steps, rows);
  let stop = false;
  const partial = await testQueue(rows, () => stop, check, () => { stop = true; });
  assert.deepEqual(partial, { done: 2, failed: 1, remaining: 3 });
});
