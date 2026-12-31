import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, view } from "../server/engine";
import {
  messages,
  modelProvider,
  parseAction,
  type Provider,
} from "../server/provider";
import { Session } from "../server/session";
import { jsonFailure, JSON_FAILURE } from "../server/action-json";

const legacy = "模型未返回完整 JSON 行动；未采纳任何选择";
const good = {
  type: "speak",
  text: '我说「等下」,}\r\n是指 "下一轮"。\t不改票。',
  strategySummary: "私有摘要",
  assessment: {
    suspects: [{ playerId: "p1", reason: "观察" }],
    trusted: [],
    intent: "保留立场",
  },
};
const malformed = JSON.stringify(good)
  .replace("\\r\\n", "\r\n")
  .replace("\\t", "\t")
  .replace("}]", "},]")
  .replace(/}$/, ",}");
test("完整对象只修复未转义空白与尾逗号，保留台词里的括号、引号与反斜杠", () => {
  assert.deepEqual(parseAction(malformed), good);
  assert.deepEqual(parseAction("模型回复：" + malformed), good);
  assert.deepEqual(parseAction("[" + malformed + ",]"), good);
  const text = '第一行\\n第二行,]\n\\\\"';
  assert.equal(
    parseAction(JSON.stringify({ ...good, text }).replace(/}$/, ",}"))?.text,
    text
  );
});
test("截断、多行动、缺值和未转义引号不推测补齐", () => {
  const full = JSON.stringify(good);
  for (const raw of [
    full.slice(0, -1),
    "[" + full,
    full + full,
    "[" + full + "," + full + "]",
    '{"text":"我说"今晚"。"}',
    '{"type":"vote","targetId":,}',
    '{"text":"发言",,}',
    "仅有台词",
    '{"type":"speak","text":"未完',
  ]) {
    assert.equal(parseAction(raw), null, raw);
  }
});
test("旧断点的纠错提示只作用于对应行动，诊断不回显失败内容", () => {
  const g = new Game();
  const packet = g.packet({ kind: "speak", playerId: "p6" });
  const plain = messages(packet);
  const retry = messages(packet, legacy);
  assert.deepEqual(retry.slice(0, 2), plain);
  assert.match(retry.at(-1)!.content, /单行 JSON.*"type":"speak"/);
  assert.doesNotMatch(
    messages(packet, "认知规范 41").at(-1)!.content,
    /单行 JSON/
  );
  const vote = g.packet({ kind: "vote", playerId: "p6" });
  assert.doesNotMatch(messages(vote, legacy).at(-1)!.content, /"text"|"speak"/);
  assert.match(jsonFailure("", "stop"), /正文为空.*stop/);
  assert.match(jsonFailure("不完整", undefined), /缺少行动对象.*未提供/);
  assert.match(jsonFailure('{"text":"没有闭合"', "stop"), /缺少完整/);
  const err = jsonFailure('{"text" "绝密"}', "绝密");
  assert.match(err, /语法或结构错误/);
  assert.doesNotMatch(err, /绝密/);
});
test("历史三次失败后相同格式再次失败就暂停，合法行动可以接续且不泄露私有内容", async () => {
  const attempts: string[] = [];
  const bad: Provider = async (_p, _s, correction) => {
    attempts.push(correction ?? "");
    return { elapsedMs: 1, action: null, outputError: legacy };
  };
  const limits = { rounds: 8, calls: 60 };
  const initial = new Session("model", limits, bad);
  initial.game.begin();
  initial.game.s.stage = "day";
  initial.game.s.tasks = [
    { kind: "speak", playerId: "p6" },
    { kind: "speak", playerId: "p1" },
  ];
  initial.commit();
  await initial.step();
  assert.equal(attempts.length, 3);
  const resume = new Session(
    "model",
    limits,
    bad,
    undefined,
    undefined,
    6,
    initial.frames
  );
  await resume.step();
  assert.equal(attempts.length, 4);
  assert.match(attempts[3], new RegExp(JSON_FAILURE));
  assert.match(resume.error!, /非法输出/);
  assert.equal(resume.game.task()?.playerId, "p6");
  const ok: Provider = async () => ({
    elapsedMs: 1,
    action: parseAction(malformed),
  });
  const next = new Session(
    "model",
    limits,
    ok,
    undefined,
    undefined,
    6,
    resume.frames
  );
  await next.step();
  assert.equal(next.error, null);
  assert.equal(next.game.s.usage.calls, 5);
  assert.equal(next.game.task()?.playerId, "p1");
  assert.equal(next.game.s.events.filter((e) => e.type === "speech").length, 1);
  assert.doesNotMatch(JSON.stringify(view(next.game.s)), /私有摘要|保留立场/);
});
test("服务端明确标记长度截断时，即使看似可修复也不能按缺少私有判断放行", async (t) => {
  const previous = { ...process.env };
  t.after(() => {
    process.env = previous;
  });
  Object.assign(process.env, {
    MODEL_BASE_URL: "https://example.invalid/v1",
    MODEL_ID: "mock",
    MODEL_API_KEY: "test-only",
  });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [
        {
          finish_reason: "length",
          message: {
            content: '{"type":"speak","text":"发言",}',
            reasoning_content: "hidden-marker",
          },
        },
      ],
      usage: { completion_tokens: 100 },
    })
  );
  const packet = new Game().packet({ kind: "speak", playerId: "p1" });
  const reply = await modelProvider(packet, new AbortController().signal);
  assert.equal(reply.action, null);
  assert.match(reply.outputError!, /长度上限/);
  assert.equal(reply.outputTokens, 100);
  assert.doesNotMatch(JSON.stringify(reply), /hidden-marker/);
});
