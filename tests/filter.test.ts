import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAction, type Provider } from "../server/provider";
import { Session } from "../server/session";
import type { Packet } from "../server/engine";

test("parseAction tolerates fences, prose, wrappers and single-element arrays", () => {
  const base = { type: "vote", targetId: "p2", strategySummary: "x" };
  assert.deepEqual(parseAction("```json\n" + JSON.stringify(base) + "\n```"), base);
  assert.deepEqual(parseAction("好的，行动如下：" + JSON.stringify(base) + " 请审查"), base);
  assert.deepEqual(parseAction(JSON.stringify({ action: base })), base);
  assert.deepEqual(parseAction(JSON.stringify([base])), base);
  assert.equal(parseAction("这里完全没有 JSON"), null);
});

test("session normalizes numeric seat ids and echo fields without failing the move", async () => {
  const messy: Provider = async (packet: Packet) => {
    const type = packet.task.type;
    const first = packet.task.legalTargets[0] ?? null;
    const numeric =
      first && /^p\d+$/.test(first) ? Number(first.slice(1)) : first;
    const action: Record<string, unknown> = { type, strategySummary: "s" };
    if (type === "wolfDiscuss" || type === "speak" || type === "lastWords")
      action.text = "内容";
    else if (type === "potion") {
      action.potion = "none";
      action.targetId = null;
    } else if (type === "sheriffSignup" || type === "sheriffWithdraw")
      action.agree = true;
    else if (type === "sheriffDirection") action.direction = "left";
    else action.targetId = numeric; // 数字座位，应被归一化为 pN
    action.intent = "想赢"; // 顶层回声字段，应折进 assessment
    return { action, elapsedMs: 1 };
  };
  const s = new Session("model", { rounds: 8, calls: 120 }, messy);
  for (let i = 0; i < 12 && !s.error; i++) await s.step();
  assert.equal(s.error, null);
  assert.ok(s.game.s.events.some((e) => e.type === "wolfVote"));
  assert.ok(s.game.s.events.some((e) => e.type === "speech"));
});
