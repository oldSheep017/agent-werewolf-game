import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { api } from "../client/src/api";
import { createApi } from "../server/http";
import { createArchiveStore } from "../server/archive-store";
import { Game } from "../server/engine";

test("release: API transport and invalid responses are readable, without replaying mutations", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  const mock = (respond: () => Promise<Response>) => {
    calls = 0;
    globalThis.fetch = async (input, init) => {
      calls++;
      assert.equal(input, "/api/control");
      assert.equal(init?.method, "POST");
      assert.equal(init?.body, '{"id":"test"}');
      return respond();
    };
  };
  try {
    for (const [respond, message] of [
      [async () => { throw new TypeError("Failed to fetch"); }, /未收到本地服务响应/],
      [async () => new Response("<html>unavailable</html>", { status: 503 }), /HTTP 503/],
      [async () => new Response("{invalid"), /响应格式异常/],
      [async () => Response.json(null, { status: 502 }), /HTTP 502/],
      [async () => Response.json({ error: "已达到费用熔断阈值" }, { status: 409 }), /已达到费用熔断阈值/],
    ] as const) {
      mock(respond);
      await assert.rejects(api("control", { id: "test" }), message);
      assert.equal(calls, 1);
    }
    mock(async () => Response.json({ ok: true }));
    assert.deepEqual(await api("control", { id: "test" }), { ok: true });
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

// Exercise the real API handler and real temporary storage, rather than bind
// a listening socket. Run under offline-network-guard; no model/TTS requests.
type Handler = ReturnType<typeof createApi>;
const host = "127.0.0.1:5196";
const origin = "http://" + host;
async function call(handle: Handler, path: string, options: {
  method?: string; body?: Buffer; headers?: Record<string, string>;
} = {}) {
  const req = Object.assign(Readable.from(options.body ? [options.body] : []), {
    method: options.method ?? "GET", url: "/api/" + path,
    headers: { host, ...(options.body ? { "content-length": String(options.body.length) } : {}), ...options.headers },
  }) as unknown as IncomingMessage;
  let status = 0;
  let result: any;
  const res = {
    writeHead(code: number) { status = code; return this; },
    end(payload: string) { result = JSON.parse(payload); return this; },
  } as unknown as ServerResponse;
  assert.equal(await handle(req, res), true);
  return { status, result };
}
const post = (body: unknown) => ({ method: "POST", body: Buffer.from(JSON.stringify(body)), headers: { "content-type": "application/json" } });

test("release: real local handler preserves public views, archive/recovery guards and failure responses", async () => {
  const dir = await mkdtemp(join(tmpdir(), "moon-release-"));
  const store = createArchiveStore(dir, null);
  // Use the local store only (no optional cloud archive configuration).
  const previousRestore = process.env.WEREWOLF_RESTORE_ID;
  delete process.env.WEREWOLF_RESTORE_ID;
  const handler = createApi(dir, store);
  try {
    assert.deepEqual((await call(handler, "state")).result, { lobby: true });
    assert.deepEqual((await call(handler, "records?scope=local")).result, []);
    const config = (await call(handler, "config")).result;
    assert.ok(Array.isArray(config.budgetPrices));
    for (const quote of config.budgetPrices) assert.deepEqual(Object.keys(quote).sort(), ["agentId", "modelId", "price"]);

    const missing = "00000000-0000-4000-8000-000000000000";
    for (const path of ["state?id=" + missing, "state?cursor=0.5", "analysis", "state?id=invalid"]) {
      const response = await call(handler, path);
      assert.equal(response.status, 400, path);
      assert.equal(typeof response.result.error, "string");
    }
    assert.equal((await call(handler, "resume", post({ id: missing }))).status, 400);
    assert.equal((await call(handler, "new", post({ mode: "demo", rounds: 99 }))).status, 400);
    const opened = await call(handler, "new", post({ mode: "demo", size: 6 }));
    assert.equal(opened.status, 200);
    const id = opened.result.id;
    const ordinary = (await call(handler, "state")).result;
    assert.equal(ordinary.id, id);
    assert.equal(ordinary.players.length, 6);
    assert.ok(ordinary.players.every((p: object) => !("role" in p)));
    const god = (await call(handler, "state?god=true")).result;
    assert.ok(god.players.every((p: { role?: string }) => p.role));
    const exported = (await call(handler, "export")).result;
    assert.equal(exported.viewpoint, "public");
    assert.ok(exported.frames.every((f: { privateState: unknown }) => f.privateState === null));
    assert.ok(!JSON.stringify(exported).includes('"role":"wolf"'));
    const preview = await call(handler, "resume", post({ id }));
    assert.equal(preview.status, 200);
    assert.equal((await call(handler, "resume", post({ id, confirm: true, liveId: id, frameCount: -1 }))).status, 400);
    assert.equal((await call(handler, "run", post({ id: missing }))).status, 400);
    assert.equal((await call(handler, "state")).result.id, id);

    const list = store.list;
    store.list = async () => { throw new Error("测试：档案读取失败"); };
    try {
      const failed = await call(handler, "records");
      assert.deepEqual(failed, { status: 400, result: { error: "测试：档案读取失败" } });
    } finally { store.list = list; }
    assert.equal((await call(handler, "records?scope=local")).status, 200);
  } finally {
    handler.close();
    await store.flush();
    await rm(dir, { recursive: true, force: true });
    if (previousRestore !== undefined) process.env.WEREWOLF_RESTORE_ID = previousRestore;
  }
});

test("release: real studio handler denies bad requests, cleans incomplete files and preserves separate same-name exports", async () => {
  const dir = await mkdtemp(join(tmpdir(), "moon-release-export-"));
  const handler = createApi(dir, createArchiveStore(dir, null));
  try {
    const mp4 = Buffer.concat([Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex"), Buffer.alloc(180000, 42)]);
    const auth = { origin, "x-theatre-export": "1" };
    const send = (name: string, body: Buffer, headers: Record<string, string> = auth, mime = "video/mp4") =>
      call(handler, "studio-export?name=" + encodeURIComponent(name), { method: "POST", body, headers: { "content-type": mime, ...headers } });
    const denied: Record<string, string>[] = [{ origin }, { "x-theatre-export": "1" }, { ...auth, origin: "https://example.org" }];
    for (const headers of denied) {
      assert.equal((await send("test.mp4", mp4, headers)).status, 403);
    }
    assert.equal((await send("test.webm", mp4)).status, 400);
    assert.equal((await send("bad.mp4", Buffer.alloc(200))).status, 400);
    assert.equal((await send("truncated.mp4", mp4, { ...auth, "content-length": String(mp4.length + 10) })).status, 400);
    const folder = join(dir, "exports");
    assert.deepEqual(await readdir(folder), []);
    const save = async (name: string, bytes: Buffer, mime: string) => {
      const response = await send(name, bytes, auth, mime);
      assert.equal(response.status, 200);
      const { path, size } = response.result;
      assert.equal(dirname(path), folder);
      assert.equal(size, bytes.length);
      assert.deepEqual(await readFile(path), bytes);
      return path;
    };
    const paths = await Promise.all([save("../同名.mp4", mp4, "video/mp4"), save("../同名.mp4", mp4, "video/mp4")]);
    assert.notEqual(paths[0], paths[1]);
    await save("竖版.webm", Buffer.from("1a45dfa39f4286810142f78101", "hex"), "video/webm");
    const files = await readdir(folder);
    assert.equal(files.length, 3);
    assert.ok(files.every(file => !file.endsWith(".part")));
  } finally {
    handler.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("release: V2 historical model report is read-only even when optional model commentary is enabled", async () => {
  const dir=await mkdtemp(join(tmpdir(),"moon-readonly-review-"));
  const store=createArchiveStore(dir,null);
  const game=new Game("demo",undefined,undefined,6);
  game.s.round=2;game.s.stage="day";game.finish("good");game.s.mode="model";
  const frame=game.s,id=frame.id;
  store.save(id,JSON.stringify({schemaVersion:1,frames:[frame]}),{
    createdAt:frame.createdAt,mode:"model",round:frame.round,result:frame.result,frameCount:1
  });
  await store.flush();
  const prev=process.env.MODEL_AUTO_REVIEW;
  process.env.MODEL_AUTO_REVIEW="1";
  const handler=createApi(dir,store);
  try {
    const result=await call(handler,"analysis?readOnly=1&id="+id);
    assert.equal(result.status,200);
    assert.equal(result.result.mode,"model");
    assert.equal(result.result.voiceReviewAvailable,true);
    assert.equal(result.result.voices,null,"passive historical reading must not start a commentary job");
  } finally {
    handler.close();await store.flush();await rm(dir,{recursive:true,force:true});
    if(prev===undefined)delete process.env.MODEL_AUTO_REVIEW;else process.env.MODEL_AUTO_REVIEW=prev;
  }
});
