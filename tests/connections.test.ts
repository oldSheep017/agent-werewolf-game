import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createApi } from "../server/http";
import { ModelCatalog } from "../server/catalog";
import { completeChat } from "../server/provider";

test("接入面板验证真实发言协议，凭证仅可入池一次，重启、停用与回放不泄露密钥", async t => {
  const dir = mkdtempSync(join(tmpdir(), "moon-pool-"));
  const env = { ...process.env };
  delete process.env.MODEL_API_KEY;
  delete process.env.WEREWOLF_RESTORE_ID;
  t.after(() => {
    process.env = env;
    rmSync(dir, { recursive: true, force: true });
  });
  let handle = createApi(dir);
  async function request(path: string, input?: object, expected = 200) {
    const req = Object.assign(Readable.from(input ? [JSON.stringify(input)] : []), {
      url: "/api/" + path, method: input ? "POST" : "GET",
      headers: { host: "localhost", "content-type": "application/json" },
    });
    let status = 0, body = "";
    const res = { writeHead(code: number) { status = code; }, end(data: string) { body = data; } };
    await handle(req as unknown as IncomingMessage, res as unknown as ServerResponse);
    assert.equal(status, expected, body);
    assert.ok(!body.includes("secret-test-key"));
    return JSON.parse(body);
  }
  let valid = false;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    calls.push(url.href);
    assert.equal(options.redirect, "error");
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer secret-test-key");
    const payload = JSON.parse(String(options.body));
    assert.equal(payload.model, "studio/moon");
    assert.equal(payload.stream, true);
    assert.ok(!("enable_thinking" in payload));
    const content = valid ? JSON.stringify({
      type: "speak", text: "我先听一下。", strategySummary: "观察",
      assessment: { suspects: [], trusted: [], intent: "观察" },
    }) : "hello";
    return Response.json({ choices: [{ message: { content } }] });
  });
  const data = { base: "https://chat.example/v1/chat/completions", key: "secret-test-key", modelId: "studio/moon" };
  await request("models/add", { token: "missing", ...data }, 400);
  await request("models/test", { ...data, base: "http://remote.example/v1" }, 400);
  await request("models/test", data, 400);
  assert.equal((await request("config")).ready, false);
  valid = true;
  const result = await request("models/test", data);
  assert.equal((await request("config")).ready, false);
  const added = await request("models/add", { ...result, base: "https://other.example", modelId: "changed" });
  assert.equal(added.connections[0].base, "https://chat.example/v1");
  assert.equal(added.agents[0].modelId, data.modelId);
  await request("models/window", { id: added.agents[0].id, contextWindow: -1 }, 400);
  await request("models/window", { id: added.agents[0].id, contextWindow: 16384 });
  await request("models/add", result, 400);
  await request("models/test", data, 400);
  assert.equal(statSync(join(dir, ".model-connections")).mode & 0o777, 0o600);
  handle = createApi(dir);
  const { agents } = await request("config");
  assert.equal(agents.length, 1);
  assert.equal(agents[0].contextWindow, 16384);
  const { id } = await request("new", { mode: "model", size: 12, board: "wolfKing" });
  assert.equal((await request("state")).players.length, 12);
  assert.ok(!readFileSync(join(dir, id + ".json"), "utf8").includes("secret-test-key"));
  assert.equal((await request("models/toggle", { id: agents[0].id, enabled: false })).ready, false);
  await request("new", { mode: "model", size: 6 }, 400);
  assert.equal((await request("state")).id, id);
  const catalog = new ModelCatalog(dir);
  assert.equal(catalog.active().length, 0);
  await catalog.run(() => completeChat(agents[0], "system", "review"));
  assert.deepEqual(calls, Array(3).fill("https://chat.example/v1/chat/completions"));
  await request("models/toggle", { id: agents[0].id, enabled: true });
  assert.equal(new ModelCatalog(dir).active().length, 1);
  process.env.MODEL_API_KEY = "default-key";
  process.env.MODEL_BASE_URL = "https://original.example/v1";
  await request("models/test", { ...data, modelId: "another", key: "", useDefault: true }, 400);
  assert.equal(calls.length, 3);
});

test("管理模型时保留当前席位，复测结果持久化，编辑凭证不能覆盖已删除的连接", async t => {
  const dir = mkdtempSync(join(tmpdir(), "moon-manage-"));
  const env = { ...process.env };
  delete process.env.MODEL_API_KEY;
  delete process.env.WEREWOLF_RESTORE_ID;
  t.after(() => { process.env = env; rmSync(dir, { recursive: true, force: true }); });
  const api = createApi(dir);
  async function request(path: string, data?: object, expected = 200) {
    const req = Object.assign(Readable.from(data ? [JSON.stringify(data)] : []), {
      url: "/api/" + path, method: data ? "POST" : "GET",
      headers: { host: "localhost", "content-type": "application/json" },
    });
    let status = 0, body = "";
    const res = { writeHead(code: number) { status = code; }, end(text: string) { body = text; } };
    await api(req as unknown as IncomingMessage, res as unknown as ServerResponse);
    assert.equal(status, expected, body);
    assert.doesNotMatch(body, /private-key|private-response/);
    return JSON.parse(body);
  }
  const calls: { id: string; auth: string | null; host: string }[] = [];
  let fail = false;
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    calls.push({ id: JSON.parse(String(options.body)).model, host: url.hostname,
      auth: new Headers(options.headers).get("authorization") });
    if (fail) return new Response("private-response", { status: 429 });
    const content = JSON.stringify({ type: "speak", text: "我先听一下。", strategySummary: "观察",
      assessment: { suspects: [], trusted: [], intent: "观察" } });
    return Response.json({ choices: [{ message: { content } }] });
  });
  const base = "https://one.example/v1";
  const test = await request("models/test", { base, modelId: "old", key: "private-key" });
  const added = await request("models/add", test);
  const id = added.agents[0].id;
  assert.ok(added.connections[0].health.ok && added.connections[0].health.elapsedMs >= 0);
  const game = await request("new", { mode: "model", size: 6 });
  fail = true;
  const health = await request("models/probe", { id });
  assert.equal(health.ok, false);
  assert.match(health.error, /429/);
  assert.deepEqual(new ModelCatalog(dir).info().connections[0].health, health);
  const edit = { base, modelId: "new", editId: id, keepKey: true, jsonMode: true };
  await request("models/test", edit, 400);
  assert.equal((await request("config")).agents[0].modelId, "old");
  const before = calls.length;
  await request("models/test", { ...edit, base: "https://other.example" }, 400);
  assert.equal(calls.length, before);
  fail = false;
  const [one, two] = await Promise.all([request("models/probe", { id }), request("models/probe", { id })]);
  assert.equal(calls.length, before + 1);
  assert.ok(one.ok && two.ok);
  await request("models/toggle", { id, enabled: false });
  const replacement = await request("models/test", edit);
  assert.deepEqual(calls.at(-1), { id: "new", auth: "Bearer private-key", host: "one.example" });
  const updated = await request("models/add", replacement);
  assert.equal(updated.ready, false);
  assert.equal(updated.connections.length, 1);
  assert.equal(updated.connections[0].agent.modelId, "new");
  const newId = updated.connections[0].agent.id;
  assert.notEqual(newId, id);
  const stale = await request("models/test", { ...edit, editId: newId });
  assert.equal((await request("models/remove", { id: newId })).connections.length, 0);
  await request("models/add", stale, 400);
  assert.ok(!readFileSync(join(dir, ".model-connections"), "utf8").includes("private-key"));
  const start = calls.length;
  for (let i = 0; i < 5 && calls.length === start; i++) {
    await request("step", { id: game.id });
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.ok(calls.length > start);
  assert.deepEqual(calls.at(-1), { id: "old", auth: "Bearer private-key", host: "one.example" });
  assert.equal((await request("state")).id, game.id);
});

test("移除和恢复内置配置不改动原始设置，恢复后默认停用", async t => {
  const dir = mkdtempSync(join(tmpdir(), "moon-default-"));
  const env = { ...process.env };
  t.after(() => { process.env = env; rmSync(dir, { recursive: true, force: true }); });
  Object.assign(process.env, { MODEL_PROVIDER: "generic", MODEL_API_KEY: "private-key",
    MODEL_BASE_URL: "https://default.example", MODEL_ID: "default-model" });
  const catalog = new ModelCatalog(dir);
  const agent = catalog.active()[0];
  catalog.remove(agent.id);
  assert.equal(catalog.active().length, 0);
  const reopened = new ModelCatalog(dir);
  assert.equal(reopened.info().removedDefaults[0].id, agent.id);
  reopened.restore(agent.id);
  assert.equal(reopened.info().connections[0].enabled, false);
  reopened.toggle(agent.id, true);
  assert.deepEqual(reopened.active(), [agent]);
  assert.doesNotMatch(JSON.stringify(reopened.info()), /private-key/);
});

test("暂停的 GLM 5.3 不能入席、续局或发送赛后请求，其他 GLM 版本可用", async t => {
  const dir = mkdtempSync(join(tmpdir(), "moon-suspended-"));
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.MODEL_PROVIDER = "siliconflow";
  process.env.MODEL_API_KEY = "test-only";
  process.env.MODEL_BASE_URL = "https://example.invalid/v1";
  const network = t.mock.method(globalThis, "fetch", async () => Response.error());
  const catalog = new ModelCatalog(dir);
  const old = {id:"glm-53", brand:"glm", label:"GLM 5.3", modelId:"zai-org/GLM-5.3", jsonMode:false} as const;
  const active = catalog.active();
  assert.ok(!active.some(a => a.modelId === old.modelId));
  for (const model of ["zai-org/GLM-4.5-Air", "zai-org/GLM-5.2"])
    assert.ok(active.some(a => a.modelId === model));
  const { Game } = await import("../server/engine");
  const { recoveryPlan } = await import("../server/recovery");
  const { modelProvider } = await import("../server/provider");
  const g = new Game("model", undefined, active);
  g.s.players[0].agent = old;
  g.begin();
  await catalog.run(async () => {
    assert.equal(recoveryPlan(g.s, 1, g.s.id, catalog, true).seats[0].missing, true);
    await assert.rejects(modelProvider(g.packet(), new AbortController().signal, undefined, old), /暂停使用/);
    await assert.rejects(completeChat(old, "system", "review"), /暂停使用/);
  });
  assert.equal(network.mock.callCount(), 0);
});

test("星辰 Preview 从内置池走硅基流动 JSON 发言协议", async t => {
  const dir = mkdtempSync(join(tmpdir(), "moon-xing-"));
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.MODEL_PROVIDER = "siliconflow";
  process.env.MODEL_API_KEY = "test-only";
  process.env.MODEL_BASE_URL = "https://example.invalid/v1";
  const catalog = new ModelCatalog(dir);
  const model = "XingChenAGI/Xing4.1-Preview";
  const agent = catalog.active().find(a=>a.modelId === model);
  assert.ok(agent);
  const action = {type:"speak",text:"我先说说我的判断。",strategySummary:"观察",
    assessment:{intent:"观察",trusted:[],suspects:[]}};
  const network = t.mock.method(globalThis, "fetch", async (_url: URL, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.equal(body.model,model);
    assert.equal(body.stream,true);
    assert.equal(body.enable_thinking,false);
    assert.deepEqual(body.response_format,{type:"json_object"});
    return Response.json({choices:[{message:{content:JSON.stringify(action)}}]});
  });
  const { Game } = await import("../server/engine");
  const { modelProvider } = await import("../server/provider");
  const g = new Game("model",undefined,[agent]);
  g.s.stage="day";
  const packet = g.packet({playerId:"p1",kind:"speak"});
  const reply = await catalog.run(()=>modelProvider(packet,new AbortController().signal,undefined,agent));
  assert.deepEqual(reply.action,action);
  assert.equal(network.mock.callCount(),1);
});
