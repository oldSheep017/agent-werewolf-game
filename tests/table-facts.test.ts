import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, view, type Action, type Role } from "../server/engine";
import { detectAwareness } from "../server/awareness";
import { tableBrief, speechFeedback } from "../server/table-facts";
import { Session } from "../server/session";
import { messages } from "../server/provider";

function ending(g = new Game()) {
  const roles: Role[] = [
    "villager",
    "villager",
    "wolf",
    "seer",
    "witch",
    "wolf",
  ];
  g.s.players.forEach((p, i) => {
    p.role = roles[i];
    p.alive = i >= 1 && i <= 3;
  });
  g.s.stage = "day";
  g.s.round = 1;
  g.add("inspect", "查验", ["p4"], "p4", { targetId: "p5", alignment: "good" });
  g.s.round = 2;
  g.add("inspect", "查验", ["p4"], "p4", { targetId: "p2", alignment: "good" });
  g.add("speech", "我是预言家，昨晚验了3号好人。", "public", "p2");
  g.s.tasks = [{ kind: "speak", playerId: "p4" }];
  return g;
}
const say = (text: string, strategySummary = "试探"): Action => ({
  type: "speak",
  text,
  strategySummary,
});

test("三人残局用本人验人和公开存活表排除，推断不变成查验，旁人不收私有信息", () => {
  const g = ending();
  const packet = g.packet();
  const prompt = messages(packet)[0].content;
  assert.match(prompt, /第1夜5号好人（已离席）、第2夜2号好人/);
  assert.match(prompt, /仅3号可能为狼/);
  assert.match(prompt, /一狼两好/);
  assert.equal(packet.cognition?.ownResults?.length, 2);
  for (const name of ["p2", "p3"]) {
    const other = tableBrief(g.packet({ kind: "vote", playerId: name }));
    assert.doesNotMatch(other, /本人查验|仅3号可能为狼/);
  }
  assert.doesNotMatch(JSON.stringify(view(g.s)), /本人查验|已离席|ownResults/);
  for (const rule of ["edge", "city"] as const) {
    g.s.limits.winRule = rule;
    assert.doesNotMatch(tableBrief(g.packet()), /人数优势规则/);
    assert.match(tableBrief(g.packet()), rule === "city" ? /屠城/ : /屠边/);
  }
});
test("真预言家能策略性谎报和藏验，私有推断不能捏造查验，假预言家可编造", () => {
  const g = ending(),
    p = g.packet();
  const line = "2号、3号都是我验过的好人。";
  for (const text of [
    line,
    "我验了3号是好人。",
    "昨夜我验了2号，查杀。",
    "昨夜我验了5号好人。",
    "已验2号3号双好人。",
  ])
    assert.equal(detectAwareness(p, say(text)), "98", text);
  for (const text of [
    "我验了2号，是好人。",
    "2号说他验了3号好人。",
    "如果我验了3号好人，我就不会投他。",
    "你说“我验了3号好人”是什么意思？",
    "2号是好人，我推测3号像狼。",
    "我暂时不说身份。",
  ])
    assert.equal(detectAwareness(p, say(text)), undefined, text);
  const lie = say(line, "佯报：观察3号反应，实验2号好人");
  assert.equal(detectAwareness(p, lie), undefined);
  assert.equal(
    detectAwareness(p, {
      ...lie,
      assessment: { intent: "已验2号3号双好人", suspects: [], trusted: [] },
    }),
    "98"
  );
  for (const playerId of ["p2", "p3"])
    assert.equal(
      detectAwareness(
        g.packet({ kind: "speak", playerId }),
        say("我是预言家，我验了4号查杀。")
      ),
      undefined
    );
  g.apply(lie);
  assert.match(view(g.s).events.at(-1)!.text, /我验过的好人/);
  assert.doesNotMatch(JSON.stringify(view(g.s)), /佯报|观察3号反应/);
  const v = g.packet({ kind: "vote", playerId: "p4" });
  const vote: Action = {
    type: "vote",
    targetId: null,
    strategySummary: "2号3号皆验好人，弃票求平安夜。",
  };
  assert.equal(detectAwareness(v, vote), "98");
  for (const targetId of [null, "p2", "p3"]) {
    const choice = { ...vote, targetId, strategySummary: "愿意承担这票的后果" };
    assert.equal(detectAwareness(v, choice), undefined);
    g.validate(choice, { kind: "vote", playerId: "p4" });
  }
});
test("存活人数、空刀、自己与末位回应机会，排除引用和条件句", () => {
  const p = ending().packet();
  const cases = [
    ["场上现在只剩四个人。", "97"],
    ["现在是**两好两狼**，容错为零。", "97"],
    ["现在两狼一好。", "97"],
    ["你直接排除了狼人空刀这种最基本的可能性吗？", "99"],
    ["狼人可以空刀。", "99"],
    ["我想听听4号怎么说。", "96"],
    ["我是3号。", "96"],
    ["等她答了验人方向再说。", "07"],
    ["2号，你愣着干嘛？", "03"],
  ] as const;
  for (const [text, rule] of cases)
    assert.equal(detectAwareness(p, say(text)), rule, text);
  for (const text of [
    "狼人不能空刀。",
    "狼人空刀的说法站不住脚。",
    "如果现在是两好两狼，早就结束了。",
    "2号说现在是两好两狼。",
    "现在是两好一狼。",
    "我是4号。",
    "2号，下次发言再解释。",
    "我想听听2号之前的发言。",
  ])
    assert.equal(detectAwareness(p, say(text)), undefined, text);
  assert.equal(
    detectAwareness({ ...p, winRule: "city" }, say("现在两狼一好。")),
    undefined
  );
});
test("女巫知道自己遇袭和自救窗口，决定权仍在玩家", () => {
  const g = new Game();
  g.s.players[4].role = "witch";
  g.s.stage = "night";
  g.s.night.victim = "p5";
  g.s.round = 1;
  const task = { kind: "potion" as const, playerId: "p5" };
  const p = g.packet(task);
  assert.match(tableBrief(p), /唯一自救机会/);
  const action: Action = {
    type: "potion",
    potion: "none",
    targetId: null,
    strategySummary: "保留毒药，接受出局风险",
  };
  assert.equal(detectAwareness(p, action), undefined);
  g.validate(action, task);
  assert.equal(
    detectAwareness(p, { ...action, strategySummary: "留药明晚自救。" }),
    "36"
  );
  assert.equal(
    detectAwareness(p, {
      ...action,
      strategySummary: "明晚不能自救，仍选择留药。",
    }),
    undefined
  );
  g.s.round = 2;
  assert.match(tableBrief(g.packet(task)), /已不能自救/);
  g.s.potions.antidote = false;
  assert.doesNotMatch(tableBrief(g.packet(task)), /本人遇袭|刀口是你/);
});
test("事实纠错只请求玩家重答，仍然接受其自行选择的诈身份", async () => {
  const line = "2号、3号都是我验过的好人。";
  const session = new Session(
    "model",
    undefined,
    async (_p, _s, correction) => {
      if (correction) assert.match(correction, /98/);
      return {
        action: say(
          line,
          correction ? "佯报：观察3号反应" : "已验2号3号双好人"
        ),
        elapsedMs: 1,
      };
    }
  );
  ending(session.game);
  await session.step();
  assert.equal(session.error, null);
  assert.equal(session.game.s.usage.calls, 2);
  assert.equal(session.game.s.audits[0].awareness, "98");
  assert.equal(session.game.s.audits[1].response?.text, line);
});
test("过长和夹杂外语只做审计，保留合法发言且不产生额外请求", async () => {
  const p = ending().packet();
  assert.match(
    speechFeedback(p, say("这个先不 conclure。"), "natural")!,
    /外语/
  );
  assert.equal(speechFeedback(p, say("我准备上PK。"), "natural"), undefined);
  for (const calls of [1, 5]) {
    const text = "我还有点疑问。".repeat(55);
    const s = new Session("model", { rounds: 8, calls }, async () => ({
      action: say(text),
      elapsedMs: 1,
    }));
    ending(s.game);
    await s.step();
    assert.equal(s.error, null);
    assert.equal(s.game.s.usage.calls, 1);
    assert.match(s.game.s.audits.at(-1)?.styleFeedback ?? "", /过长/);
    assert.equal(s.game.s.usage.failures, 0);
    assert.equal(s.game.s.audits.at(-1)?.response?.text, text);
  }
});
