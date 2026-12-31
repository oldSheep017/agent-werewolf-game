import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Game } from "../server/engine";
import { parseAction } from "../server/action-json";
import { ModelCatalog, modelPool } from "../server/catalog";
import { recordVoteStatus, verifyVote, voteStatus } from "../server/admission";
import { captureResponse } from "../scripts/vote-capture";

const task = { kind: "vote", playerId: "p3" } as const;
const vote = { type: "vote", targetId: "p2", strategySummary: "核对票型",
  assessment: { suspects: [], trusted: [], intent: "核对票型" } };
const completion = (content: string, finish = "stop") =>
  Response.json({ choices: [{ message: { content }, finish_reason: finish }] });

test("投票准入拒绝自投、死者、裸 ID、无目标、错阶段和截断，允许合法票与明确弃票", async () => {
  const game = new Game();
  game.s.players[0].alive = false;
  for (const targetId of ["p2", "p4", "p5", "p6", null])
    assert.equal((await verifyVote(game, task, completion(JSON.stringify({ ...vote, targetId })))).pass, true);
  for (const value of ["p2", "null", "{", JSON.stringify({ ...vote, targetId: "p3" }),
    JSON.stringify({ ...vote, targetId: "p1" }), JSON.stringify({ ...vote, targetId: undefined }),
    JSON.stringify({ ...vote, type: "sheriffVote" }), JSON.stringify({ ...vote, assessment: undefined })])
    assert.equal((await verifyVote(game, task, completion(value))).pass, false);
  assert.equal((await verifyVote(game, task, completion(JSON.stringify(vote), "length"))).pass, false);
});

test("保留原始 SSE 字节、私有权限和断流前的残片，离线重放不改写证据", async t => {
  const dir = mkdtempSync(join(tmpdir(), "vote-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "response.raw");
  const bytes = Buffer.from("data: " + JSON.stringify({ choices: [
    { delta: { content: JSON.stringify(vote) }, finish_reason: "stop" }] }) + "\r\n\r\ndata: [DONE]\r\n\r\n");
  const signal = new AbortController().signal;
  await captureResponse(new Response(bytes), path, signal);
  assert.deepEqual(readFileSync(path), bytes);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  await assert.rejects(captureResponse(new Response("overwrite"), path, signal), /EEXIST/);
  const result = await verifyVote(new Game(), task, new Response(readFileSync(path),
    { headers: { "content-type": "text/event-stream" } }));
  assert.ok(result.pass);
  const partial = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(bytes.subarray(0, 12)); },
    pull(c) { c.error(Error("断流")); },
  });
  await assert.rejects(captureResponse(new Response(partial), path + ".partial", signal), /断流/);
  assert.deepEqual(readFileSync(path + ".partial"), bytes.subarray(0, 12));
});

test("按接口和模型隔离投票故障，启用开关不能绕过，复检后恢复且保留手工停用", t => {
  const dir = mkdtempSync(join(tmpdir(), "vote-gate-"));
  const before = { ...process.env };
  t.after(() => { process.env = before; rmSync(dir, { recursive: true, force: true }); });
  const base = "https://example.invalid/v1";
  Object.assign(process.env, { MODEL_PROVIDER: "siliconflow", MODEL_BASE_URL: base, MODEL_API_KEY: "test" });
  const catalog = new ModelCatalog(dir);
  const model = "zai-org/GLM-4.5-Air";
  const active = () => catalog.run(() => modelPool().some(a => a.modelId === model));
  assert.ok(active());
  recordVoteStatus(dir, base, model, "blocked", "fixture");
  assert.equal(active(), false);
  assert.throws(() => catalog.toggle("glm", true), /投票协议/);
  assert.ok(catalog.active().some(a => a.modelId === "zai-org/GLM-5.2"));
  process.env.MODEL_BASE_URL = "https://other.invalid/v1";
  assert.ok(active());
  process.env.MODEL_BASE_URL = base;
  recordVoteStatus(dir, base, model, "compatible", "run1");
  assert.equal(catalog.info().connections.find(c => c.agent.id === "glm")?.admission, "compatible");
  assert.ok(active());
  catalog.toggle("glm", false);
  recordVoteStatus(dir, base, model, "strict", "run2");
  assert.equal(active(), false);
  catalog.toggle("glm", true);
  assert.ok(active());
  catalog.toggle("glm", false);
  recordVoteStatus(dir, base, model, "compatible", "run3");
  assert.equal(active(), false);
});

test("投票 JSON 后另附说明只在对象合法时兼容通过，隐藏私有内容", async () => {
  const game = new Game();
  game.s.players[0].alive = false;
  const content = JSON.stringify({ ...vote, strategySummary: '带有 } 和 " 的私有摘要' });
  const tail = "\n\n不应公开的说明";
  const check = (raw: string, finish = "stop") => verifyVote(game, task, completion(raw, finish));
  const compatible = parseAction(content + tail);
  assert.deepEqual(compatible, JSON.parse(content));
  game.validate(compatible, task);
  const result = await check(content + tail);
  assert.deepEqual(result, {input:null, output:null, pass:true, status:"compatible", reason:"trailing-text", objectCheck:"ok"});
  assert.doesNotMatch(JSON.stringify(result), /私有摘要|不应公开|p2/);
  assert.equal((await check(content + "\n  ")).status, "strict");
  const self = await check(JSON.stringify({...vote, targetId:"p3"}) + tail);
  assert.ok("objectCheck" in self && self.objectCheck === "self-vote" && !self.pass);
  for (const text of [content + content, content + "\n[]", content.slice(0, -1) + tail,
    "前缀" + content, '{"type":"vote",}' + tail]) {
    const bad = await check(text);
    assert.equal(bad.reason, "invalid-json");
    assert.equal(bad.pass, false);
    assert.ok(!("objectCheck" in bad));
  }
  assert.equal((await check(content + tail, "length")).reason, "incomplete");
});

test("仅兼容完整的 Markdown 围栏或对象后的说明，不能添补或猜测选票", async () => {
  const game = new Game();
  game.s.players[0].alive = false;
  const check = (text: string, finish = "stop") => verifyVote(game, task, completion(text, finish));
  const fence = (text: string, lang = "json") => "```" + lang + "\n" + text + "\n```";
  const plain = JSON.stringify(vote);
  for (const raw of [fence(plain), fence(plain, ""), fence(plain, "JSON"), fence(JSON.stringify({...vote, targetId:null}))]) {
    const result = await check(raw);
    assert.equal(result.status, "compatible");
    assert.equal(result.reason, "markdown-fence");
    assert.equal(result.pass, true);
    assert.deepEqual(parseAction(raw), JSON.parse(raw.split("\n")[1]));
  }
  for (const targetId of ["p1","p3","p7", "2", 2, undefined]) {
    const raw = JSON.stringify({...vote, targetId});
    for (const candidate of [raw, fence(raw), raw + "\n附注"]) {
      const result = await check(candidate);
      assert.equal(result.status, "blocked");
      assert.equal(result.pass, false);
    }
  }
  for (const raw of [plain + plain, plain + "\n" + fence(plain), fence(plain + plain), "[" + plain + "]",
      fence(plain).slice(0, -1), plain.slice(0, -1), fence(plain.slice(0,-1) + ",}"), "p2", "null",
      JSON.stringify({ ...vote, assessment:null }) + "\n附注", JSON.stringify({...vote, type:"sheriffVote"}) + "\n附注"]) {
    assert.equal((await check(raw)).status, "blocked");
  }
  for (const finish of ["length", "content_filter", ""]) {
    assert.equal((await check(fence(plain), finish)).status, "blocked");
  }
  const duplicate = plain.replace('"targetId"', '"targetId":"p5","target\\u0049d"');
  for (const raw of [duplicate, fence(duplicate), duplicate + "\n附注"]) {
    assert.equal((await check(raw)).reason, "duplicate-key");
  }
});

test("多条候选回复不能取第一条作为合法选票，包括流式传输", async () => {
  const game = new Game();
  const choices = ["p2", "p4"].map((targetId, index) => {
    const content = JSON.stringify({...vote, targetId});
    return {index, delta:{content}, message:{content}, finish_reason:"stop"};
  });
  const sse = (chunks: unknown[]) => new Response(
    chunks.map(x => "data: " + JSON.stringify(x) + "\n\n").join("") + "data: [DONE]\n\n",
    {headers: {"content-type":"text/event-stream"}});
  for (const response of [Response.json({choices}), sse([{choices}]), sse(choices.map(c => ({choices:[c]})))]) {
    const result = await verifyVote(game, task, response);
    assert.equal(result.status, "blocked");
    assert.equal(result.reason, "multiple-choices");
  }
});

test("旧版通过记录映射为严格通过，旧隔离、损坏和未知版本保持隔离", t => {
  const root = mkdtempSync(join(tmpdir(),"vote-versions-"));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const key = [root, "https://example.invalid/v1", "test"] as const;
  assert.equal(voteStatus(...key), undefined);
  recordVoteStatus(...key, "strict", "fixture");
  const dir = join(root, ".admission");
  const file = join(dir, readdirSync(dir)[0]);
  assert.equal(voteStatus(...key), "strict");
  assert.equal(JSON.parse(readFileSync(file,"utf8")).protocol, "vote-v2");
  writeFileSync(file, JSON.stringify({protocol:"vote-v1",status:"passed"}));
  assert.equal(voteStatus(...key), "strict");
  for (const entry of ["{", '{"protocol":"vote-v1","status":"blocked"}',
    '{"protocol":"vote-v1","status":"compatible"}','{"protocol":"other","status":"strict"}']) {
    writeFileSync(file, entry);
    assert.equal(voteStatus(...key), "blocked");
  }
});
