import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Game } from "../server/engine";
import { beginVoiceReview, pickReviewer, readVoiceReview } from "../server/review-voices";
import type { AgentSpec } from "../shared/agents";

function agent(id: string, modelId: string): AgentSpec {
  return { id, brand: "deepseek", label: id, modelId, jsonMode: true };
}

test("reviewer prefers a model that did not sit", () => {
  const pool = [agent("a", "m-a"), agent("b", "m-b"), agent("c", "m-c")];
  const picked = pickReviewer(["m-a", "m-b"], pool, () => 0);
  assert.equal(picked?.agent.id, "c");
  assert.equal(picked?.seated, false);
});

test("reviewer falls back to a seated model when nobody is outside", () => {
  const pool = [agent("a", "m-a"), agent("b", "m-b")];
  const picked = pickReviewer(["m-a", "m-b"], pool, () => 0);
  assert.equal(picked?.agent.id, "a");
  assert.equal(picked?.seated, true);
});

test("finished model game asks one outsider and each seated model once", async () => {
  const pool = ["a", "b", "c", "d", "e", "f"].map((id) => agent(id, `m-${id}`));
  const outsider = agent("out", "m-out");
  const game = new Game("model", { rounds: 2, calls: 20 }, pool, 6);
  game.s.stage = "finished";
  game.s.result = "good";
  game.s.round = 1;
  const dir = mkdtempSync(join(tmpdir(), "werewolf-voices-"));
  const calls: string[] = [];
  try {
    const review = await beginVoiceReview(game.s, dir, async (speaker, system) => {
      calls.push(speaker.id);
      if (system.includes("局外点评")) {
        return JSON.stringify({
          overview: "好人把局面收回来了。",
          days: [{ round: 1, commentary: "这一天信息终于对齐。" }],
          players: game.s.players.map((player) => ({ id: player.id, commentary: `${player.name} 的选择对得上记录。` })),
        });
      }
      return JSON.stringify({ text: `${speaker.label} 赛后想说一句。` });
    }, [outsider, ...pool]);
    assert.equal(review?.reviewer?.id, "out");
    assert.equal(review?.reviewer?.seated, false);
    assert.equal(review?.overview, "好人把局面收回来了。");
    assert.equal(review?.remarks.length, 6);
    assert.ok(review?.remarks.every((item) => item.text.includes("赛后")));
    assert.equal(calls.filter((id) => id === "out").length, 1);
    assert.equal(new Set(calls).size, 7);
    const again = await beginVoiceReview(game.s, dir, async () => {
      throw new Error("不应再次请求");
    }, [outsider, ...pool]);
    assert.equal(again?.overview, review?.overview);
    assert.equal(readVoiceReview(dir, game.s.id)?.status, "ready");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
