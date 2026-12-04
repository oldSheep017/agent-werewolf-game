import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../server/http";
import { Game } from "../server/engine";
import { modelProvider } from "../server/provider";

test("local API projects private/public views, guards cross-origin writes, and saves replay/export", async () => {
  const dir = mkdtempSync(join(tmpdir(), "werewolf-test-"));
  const handle = createApi(dir);
  const server = createServer(async (req, res) => {
    if (!(await handle(req, res))) {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port,
    base = `http://127.0.0.1:${port}/api/`;
  try {
    const lobby = await fetch(base + "state").then((r) => r.json());
    assert.equal(lobby.lobby, true);
    const before = await fetch(base + "records").then((r) => r.json());
    assert.equal(before.length, 0);
    const opened = await fetch(base + "new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "demo" }),
    }).then((r) => r.json());
    const state = await fetch(base + "state").then((r) => r.json());
    assert.equal(state.lobby, undefined);
    assert.equal(state.id, opened.id);
    assert.equal(state.players.length, 6);
    assert.ok(state.players.every((p: object) => !("role" in p)));
    const god = await fetch(base + "state?god=true").then((r) => r.json());
    assert.ok(god.players.every((p: { role?: string }) => p.role));
    const denied = await fetch(base + "new", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://untrusted.example",
      },
      body: JSON.stringify({ mode: "demo" }),
    });
    assert.equal(denied.status, 403);
    const badLimits = await fetch(base + "new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "demo", rounds: 99 }),
    });
    assert.equal(badLimits.status, 400);
    const step = await fetch(base + "step", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: state.id }),
    });
    assert.equal(step.status, 200);
    const first = await fetch(base + "state?cursor=0").then((r) => r.json());
    assert.equal(first.stage, "ready");
    assert.equal(first.events.length, 1);
    const exported = await fetch(base + "export").then((r) => r.json());
    assert.equal(exported.viewpoint, "public");
    assert.ok(!JSON.stringify(exported).includes('"role":"wolf"'));
    assert.ok(
      exported.frames.every(
        (f: { privateState: unknown }) => f.privateState === null,
      ),
    );
    const next = await fetch(base + "new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "demo", rounds: 2, calls: 12 }),
    }).then((r) => r.json());
    assert.notEqual(next.id, state.id);
    const stale = await fetch(base + "run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: state.id }),
    });
    assert.equal(stale.status, 400);
    const archived = await fetch(
      base + "state?id=" + state.id + "&cursor=0",
    ).then((r) => r.json());
    assert.equal(archived.stage, "ready");
    assert.equal(archived.running, false);
    const records = await fetch(base + "records").then((r) => r.json());
    assert.equal(records.length, 2);
    const analysisDenied = await fetch(base + "analysis?god=false");
    assert.equal(analysisDenied.status, 400);
    const analysisEarly = await fetch(base + "analysis");
    assert.equal(analysisEarly.status, 400);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real HTTP adapter sends exactly one legal player context and reads provider usage", async () => {
  const previous = { ...process.env };
  let sent: Record<string, any> = {};
  let auth = "";
  let omitAssessment = false;
  const mock = createServer(async (req, res) => {
    auth = req.headers.authorization ?? "";
    let text = "";
    for await (const c of req) text += c;
    sent = JSON.parse(text);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                type: "wolfDiscuss",
                text: "先讨论公开记录。",
                strategySummary: "测试接口",
                ...(omitAssessment ? {} : {assessment: {suspects: [], trusted: [], intent: "核对后续发言"}}),
              }),
            },
          },
        ],
        usage: { prompt_tokens: 123, completion_tokens: 25 },
      }),
    );
  });
  await new Promise<void>((r) => mock.listen(0, "127.0.0.1", r));
  try {
    process.env.MODEL_BASE_URL = `http://127.0.0.1:${(mock.address() as { port: number }).port}/v1`;
    process.env.MODEL_ID = "local-mock";
    process.env.MODEL_API_KEY = "test-only-not-real";
    const g = new Game();
    g.begin();
    const packet = g.packet();
    const response = await modelProvider(packet, new AbortController().signal);
    assert.equal(auth, "Bearer test-only-not-real");
    assert.equal(sent.max_tokens, 2400);
    assert.equal(sent.messages.length, 2);
    assert.ok(sent.messages[0].content.includes("没有建议字数，也不要求缩短"));
    assert.ok(sent.messages[0].content.includes("绝不能留下半句话"));
    assert.deepEqual(
      JSON.parse(sent.messages[1].content),
      JSON.parse(JSON.stringify(packet)),
    );
    assert.equal(response.inputTokens, 123);
    assert.equal(response.outputTokens, 25);
    assert.equal(response.outputError, undefined);
    g.validate(response.action);
    omitAssessment = true;
    const missing = await modelProvider(packet, new AbortController().signal);
    assert.match(missing.outputError!, /缺少 assessment/);
  } finally {
    for (const k of ["MODEL_BASE_URL", "MODEL_ID", "MODEL_API_KEY"]) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
    await new Promise<void>((r) => mock.close(() => r()));
  }
});
