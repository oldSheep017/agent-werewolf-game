import { test } from "node:test";
import assert from "node:assert/strict";
import { BatchTimeouts } from "../scripts/p01-timeouts";
import { Game } from "../server/engine";
import { defaultAI } from "../shared/ai-settings";

test("六人批次按模型记住超时，成功后继续生效，其他模型及新批次独立", () => {
  const limits = new BatchTimeouts();
  limits.observe([
    { modelId: "A", error: "模型流式请求超时或已取消，可重试当前玩家" },
    {
      modelId: "A",
      response: { type: "speak", text: "已继续", strategySummary: "观察" },
    },
    { modelId: "B", error: "模型请求超时（45秒），可重试当前玩家" },
    { modelId: "C", error: "模型接口返回 HTTP 402" },
    { modelId: "D", error: "请求失败或超时，请检查本机网络及模型配置" },
  ]);
  assert.equal(limits.deadline("A"), 120000);
  assert.equal(limits.deadline("B"), 120000);
  assert.equal(limits.deadline("C"), 90000);
  assert.equal(limits.deadline("D"), 90000);
  assert.equal(limits.deadline("C", 110000), 110000);
  assert.equal(new BatchTimeouts().deadline("A"), 90000);
});

test("续跑从断点换到下一位时不回落到45秒，也不额外重发或修改原配置", async () => {
  const limits = new BatchTimeouts();
  const game = new Game();
  const packet = game.packet({ kind: "speak", playerId: "p2" });
  const calls: number[] = [];
  const request = limits.wrap(
    async (_packet, _signal, _correction, _agent, _onText, ai, reserved) => {
      calls.push(ai!.timeoutMs);
      assert.equal(reserved, 1024);
      throw new Error("模型流式请求超时或已取消");
    }
  );
  const ai = { ...defaultAI };
  const signal = new AbortController().signal;
  limits.observe([{ modelId: "A", error: "模型流式请求超时或已取消" }]);
  for (const modelId of ["A", "A", "B"]) {
    const agent = { ...game.s.players[1].agent!, modelId };
    await assert.rejects(
      request(packet, signal, undefined, agent, undefined, ai, 1024),
      /模型流式请求超时/
    );
  }
  assert.deepEqual(calls, [120000, 120000, 90000]);
  assert.deepEqual(ai, defaultAI);
});
