import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { renderToStaticMarkup } from "react-dom/server";
import { ArchivePanel } from "../client/src/Recovery";
import { createApi } from "../server/http";
import { createArchiveStore } from "../server/archive-store";
import { Game, type State } from "../server/engine";
import { ModelCatalog } from "../server/catalog";
import { Session } from "../server/session";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "moon-recovery-"));
  const env = { ...process.env };
  delete process.env.MODEL_API_KEY;
  delete process.env.WEREWOLF_RESTORE_ID;
  const closers:(()=>void)[]=[];
  t.after(() => { for(const close of closers)close();process.env = env; rmSync(dir, { recursive: true, force: true }); });
  function save(...frames: State[]) {
    writeFileSync(join(dir, frames[0].id + ".json"), JSON.stringify({ schemaVersion: 1, frames }));
  }
  function boot() {
    const api = createApi(dir, createArchiveStore(dir, null));
    closers.push(api.close);
    const request=async (path: string, body?: object, expected = 200) => {
      const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
        url: "/api/" + path, method: body ? "POST" : "GET",
        headers: { host: "localhost", "content-type": "application/json" },
      });
      let code = 0, text = "";
      const res = { writeHead(n: number) { code = n; }, end(s: string) { text = s; } };
      await api(req as unknown as IncomingMessage, res as unknown as ServerResponse);
      assert.equal(code, expected, text.slice(0, 200));
      return JSON.parse(text);
    };
    return Object.assign(request,{close:api.close});
  }
  return { dir, boot, save };
}

test("大厅和局内档案仅为未完结的对局提供续局入口", () => {
  const record = { id: "a", createdAt: new Date().toISOString(), mode: "demo", round: 1, result: null, frameCount: 2 };
  const html = renderToStaticMarkup(<ArchivePanel records={[record, { ...record, id: "b", result: "good" }]}
    busy={false} results={{ good: "好人获胜" }} onConfig={() => {}} onReplay={() => {}} onResume={async () => {}} />);
  assert.equal(html.match(/>续局</g)?.length, 1);
  assert.equal(html.match(/>回放</g)?.length, 2);
});

test("重启后预览不切换现场，续局保留身份、帧和暂停状态，拒绝过期请求与终局", async t => {
  const { boot, save } = fixture(t);
  const first = boot();
  await first("new", { mode: "demo", winRule: "unknown" }, 400);
  const game = await first("new", { mode: "demo", size: 12, board: "wolfKing", winRule: "edge" });
  assert.equal((await first("state")).limits.winRule, "edge");
  await first("step", game);
  await new Promise(resolve => setImmediate(resolve));
  const old = await first("state?god=true");
  first.close(); // actual graceful restart releases the exclusive game lease
  const api = boot();
  const live = await api("new", { mode: "demo" });
  const plan = await api("resume", game);
  assert.equal((await api("state")).id, live.id);
  await api("resume", { ...plan, frameCount: 0, confirm: true }, 400);
  assert.equal((await api("state")).id, live.id);
  await api("resume", { ...plan, confirm: true });
  const resumed = await api("state?god=true");
  assert.equal(resumed.limits.winRule, "edge");
  assert.deepEqual(resumed.players, old.players);
  assert.deepEqual(resumed.events, old.events);
  assert.equal(resumed.frameCount, old.frameCount);
  assert.equal(resumed.running, false);
  assert.equal(resumed.inFlight, false);
  assert.equal((await api("state?id=" + live.id)).id, live.id);
  const ended = new Game().s;
  ended.stage = "finished";
  ended.result = "aborted";
  save(ended);
  await api("resume", { id: ended.id }, 400);
  assert.equal((await api("state")).id, game.id);
});

test("失效模型必须显式替换，普通视角不披露失败席位，旧帧和密钥不受影响", async t => {
  const { boot, save, dir } = fixture(t);
  const catalog = new ModelCatalog(dir);
  async function model(id: string) {
    const { token } = await catalog.test({ modelId: id, key: "secret-key", base: "https://example.org" }, async () => {});
    catalog.add(token);
    return catalog.active()[0];
  }
  const old = await model("old");
  const s = new Session("model", undefined, async () => { throw new Error("HTTP 429"); }, undefined, [old]);
  await s.step();
  await s.step();
  assert.match(s.error!, /429/);
  save(...s.frames);
  const id = s.game.s.id;
  const actor = s.game.task()!.playerId;
  catalog.remove(old.id);
  const next = await model("new");
  const api = boot();
  const plan = await api("resume", { id });
  assert.ok(plan.seats.every((p: any) => p.missing));
  assert.doesNotMatch(JSON.stringify(plan), /failed|role|secret-key|wolfDiscuss/);
  const god = await api("resume", { id, god: true });
  assert.equal(god.seats.find((p: any) => p.failed).id, actor);
  const confirm = { id, liveId: null, frameCount: plan.frameCount, confirm: true };
  await api("resume", confirm, 400);
  await api("resume", { ...confirm, replacements: { [actor]: old.id } }, 400);
  assert.ok((await api("state")).lobby);
  const replacements = Object.fromEntries(s.game.s.players.map(p => [p.id, next.id]));
  await api("resume", { ...confirm, replacements });
  const state = await api("state");
  assert.equal(state.running, false);
  assert.equal(state.usage.calls, 1);
  assert.equal(state.frameCount, plan.frameCount + 1);
  assert.ok(state.players.every((p: any) => p.agent.id === next.id));
  assert.equal((await api("state?cursor=" + (plan.frameCount - 1))).players[0].agent.id, old.id);
  assert.doesNotMatch(readFileSync(join(dir, id + ".json"), "utf8"), /secret-key/);
});

test("暂停时收到的发言在重启后只提交一次，无需再次调用", async () => {
  const s = new Session("model", undefined, async packet => {
    s.pause();
    return { action: { type: packet.task.type, text: "我先听听", strategySummary: "观察" }, elapsedMs: 1 };
  });
  await s.step();
  await s.step();
  assert.ok(s.pending);
  const restored = new Session("demo", undefined, async () => { throw new Error("不应调用"); },
    undefined, undefined, undefined, JSON.parse(JSON.stringify(s.frames)));
  assert.ok(restored.inspect().pending);
  await restored.step();
  assert.equal(restored.game.s.usage.calls, 1);
  assert.equal(restored.game.s.events.filter(e => e.type === "wolfDiscuss").length, 1);
  assert.equal(restored.pending, null);
});

test("更新节奏不会启动对局，非法节奏阻止自动推进", async t => {
  const api = fixture(t).boot();
  const { id } = await api("new", { mode: "demo" });
  const pace = { holdMs: 500, actionMs: 100, fastNight: true };
  await api("pace", { id, pace });
  await api("run", { id, pace: { ...pace, holdMs: -1 } }, 400);
  assert.equal((await api("state")).running, false);
});

test("无效 AI 设置不覆盖原对局，合法设置只保存约定字段", async t => {
  const api = fixture(t).boot();
  const ai = { timeoutMs: 30000, retries: 1, speechLength: "brief", speechFocus: "dialogue" };
  const { id } = await api("new", { mode: "demo", ai: { ...ai, extra: "ignore" } });
  for (const patch of [{ retries: 5 }, { timeoutMs: -1 }, { speechLength: "other" }, { speechFocus: 1 }])
    await api("new", { mode: "demo", ai: { ...ai, ...patch } }, 400);
  const state = await api("state");
  assert.equal(state.id, id);
  assert.deepEqual(state.limits.ai, ai);
});

test("数据管理接口必须先预览再确认，凭证不可复用", async t => {
  const api = fixture(t).boot();
  const { revision } = await api("data",{kind:"summary"});
  const bundle = await api("data",{kind:"export",sections:["people","history"],person:"p5"});
  assert.deepEqual(bundle.people.map((p: {id:string}) => p.id), ["p5"]);
  const op = {action:"clearHistory"};
  await api("data",{kind:"apply",op,revision},400);
  const {token} = await api("data",{kind:"preview",op,revision});
  await api("data",{kind:"apply",op,revision,token});
  await api("data",{kind:"apply",op,revision,token},400);
});
