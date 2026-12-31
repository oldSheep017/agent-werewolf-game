import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../server/engine";
import { Session } from "../server/session";
import { reviewSpeech } from "../server/speech-review";

function table() {
  const game = new Game();
  game.s.round = 2;
  game.s.stage = "day";
  game.s.players[0].role = "wolf";
  const review = (
    text: string,
    type: "speak" | "lastWords" | "wolfDiscuss" = "speak",
  ) =>
    reviewSpeech(game.packet({ kind: type, playerId: "p1" }), {
      type,
      text,
      strategySummary: "",
    });
  return { game, review };
}

test("狼队内情与故意认狼、引用、反问、伪装、私聊分开", () => {
  const { review, game } = table();
  assert.equal(
    review("作为狼人，我现在很清晰：**今晚我们刀的是6号**。我只是村民。"),
    "29",
  );
  assert.equal(review("昨晚我们狼人队，一刀切的是6号。", "lastWords"), "29");
  assert.equal(review("这疏忽太不合规矩，毕竟我们狼人也是要面子的。"), "29");
  assert.equal(review("如果我是狼人，作为狼人，我也会这么说。"), undefined);
  for (const line of [
    "我是狼人。",
    "我是预言家，昨晚验了3号，是狼。",
    "他说‘我们刀了6号’。",
    "我们刀了6号？你听谁说的？",
    "如果我们刀了6号，那谁救了他？",
    "我怀疑队友是狼。",
  ])
    assert.equal(review(line), undefined, line);
  assert.equal(review("我们刀了6号。", "wolfDiscuss"), undefined);
  game.s.players[0].role = "villager";
  assert.equal(review("作为狼人，我现在很清晰。"), undefined);
});

test("核对夜聊、技能和存活状态，保留正常反驳", () => {
  const { review, game } = table();
  assert.equal(review("预言家昨晚救了我。"), "40");
  assert.equal(review("我是警长，今天跟我投。"), "40");
  assert.equal(review("我今晚准备验2号，明晚验3号。"), undefined);
  assert.equal(review("猎人你报出查验结果。"), "40");
  assert.equal(review("刀掉猎人能废掉一枪。", "wolfDiscuss"), "38");
  assert.equal(review("2号被放逐了。"), "15");
  assert.equal(review("预言家不能救人。假如2号被放逐了呢？"), undefined);
  game.add("exile", "翻牌", "public", undefined, {
    exiled: "p2",
    foolReveal: true,
  });
  assert.equal(review("2号被放逐，翻牌免死。"), undefined);
  game.s.round = 1;
  assert.equal(review("他发言少，刀他。", "wolfDiscuss"), "15");
  const line = "刚才我也没少听大家议论。";
  assert.equal(review(line), "15");
  assert.equal(review("我注意到某位玩家在第一轮发言里提了平安夜。"), "15");
  game.add("speech", "我们讨论一下。", "public", "p2");
  assert.equal(review(line), undefined);
});

test("票型核对只采信唯一且已公开的放逐票", () => {
  const { review, game } = table();
  const claim = "昨天2号投了4号。";
  game.s.round = 1;
  const add = (runoff: boolean) =>
    game.add("votes", "投票", "public", undefined, {
      votes: { p2: runoff ? "p4" : "p3" },
      runoff,
    });
  game.add("votes", "隐藏", "god", undefined, {
    votes: { p2: "p3" },
    runoff: false,
  });
  game.s.round = 2;
  assert.equal(review(claim), undefined);
  game.s.round = 1;
  add(false);
  game.s.round = 2;
  assert.equal(review(claim), "15");
  assert.equal(review("昨天2号投了3号。"), undefined);
  game.s.round = 1;
  add(true);
  game.s.round = 2;
  assert.equal(review(claim), undefined);
});

test("自曝草稿不进入字幕和回放，同一席位重新生成", async (t) => {
  const leaked = "作为狼人，我们刀了6号。";
  const seen: string[] = [];
  const session = new Session(
    "model",
    undefined,
    async (p, _signal, correction, _agent, onText) => {
      const text = correction ? "看票。" : leaked;
      onText?.(text);
      return {
        action: { type: "speak", text, strategySummary: "试探" },
        elapsedMs: 1,
      };
    },
  );
  t.after(() => session.close());
  const state = session.game.s;
  state.players[0].role = "wolf";
  state.round = 1;
  state.stage = "day";
  state.tasks = [{ kind: "speak", playerId: "p1" }];
  session.pace.captionSpeed = 3;
  session.onDraftChange = () => seen.push(session.speechDraft()?.text ?? "");
  await session.step();
  assert.equal(state.audits[0].awareness, "29");
  assert.equal(state.usage.calls, 2);
  assert.deepEqual(
    state.events.filter((e) => e.type === "speech").map((e) => e.text),
    ["看票。"],
  );
  assert.ok(seen.includes("看票。"));
  assert.ok(seen.every((s) => !s.includes("作")));
  assert.ok(!JSON.stringify(session.frames).includes(leaked));
});
