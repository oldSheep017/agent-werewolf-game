import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, type Packet } from "../server/engine";
import { Session } from "../server/session";
import { detectAwareness, awarenessReport } from "../server/awareness";
import { awarenessRules } from "../shared/awareness";
import { summarize } from "../server/observatory";

function day() {
  const g = new Game();
  g.s.round = 1;
  g.s.stage = "day";
  g.s.tasks = ["p3", "p4", "p5", "p6"].map((playerId) => ({
    kind: "speak",
    playerId,
  }));
  g.add("speech", "6号，你怎么看3号？", "public", "p1");
  g.add("speech", "先听后面的。", "public", "p2");
  return g;
}
const hit = (p: Packet, text: string) =>
  detectAwareness(p, { type: "speak", text, strategySummary: "" });
test("104 条规范都有正反例，监控编号均有出处", () => {
  const rows = readFileSync("docs/game-awareness.md", "utf8")
    .split("\n")
    .filter((r) => /^\|\d{2,3}\|/.test(r));
  const ids = rows.map((r) => r.split("|")[1]);
  assert.deepEqual(
    ids,
    Array.from({ length: 104 }, (_, i) => String(i + 1).padStart(2, "0"))
  );
  for (const r of rows) assert.ok(r.split("|")[3] && r.split("|")[4]);
  for (const id of Object.keys(awarenessRules)) assert.ok(ids.includes(id));
});
test("顺序按任务队列，不透露自爆窗口，区分质疑和正常点名", () => {
  const g = day();
  g.s.tasks.splice(1, 0, { kind: "wolfBomb", playerId: "p1" });
  const p = g.packet();
  assert.deepEqual(p.turn?.spoken, ["p1", "p2"]);
  assert.deepEqual(p.turn?.pending, ["p4", "p5", "p6"]);
  assert.equal(hit(p, "六号一直不说话，很可疑。"), "01");
  assert.equal(
    hit(p, `我感觉2号玩家${p.roster[1].name}发言很少，这种首夜沉默的行为有点反常啊。`),
    "01"
  );
  assert.equal(hit(p, "6号不解释就是默认。"), "02");
  for (const text of [
    "5号玩家，你还没发言。我是真挺好奇你看1号是什么态度。",
    "6号昨天一直沉默，很可疑。",
    "6号没发言不代表心虚。",
    "“6号一直潜水，心虚。”我不同意。",
    "6号还没说话，我觉得2号很可疑。",
    "2号发言很少，我觉得挺可疑。",
    "如果我是守卫，我就守你。",
  ])
    assert.equal(hit(p, text), undefined, text);
  assert.equal(hit(p, "我是守卫，首夜守了自己。"), "31");
  assert.equal(
    detectAwareness(p, {
      type: "speak",
      strategySummary: "",
      assessment: {
        intent: "",
        trusted: [],
        suspects: [{ playerId: "p6", reason: "一直没说话" }],
      },
    }),
    "01"
  );
});
test("警下、平票、末位各有自己的发言资格", () => {
  const g = day();
  g.s.sheriffStage = "speak";
  g.s.sheriffSignups = ["p3"];
  g.s.tasks = [{ kind: "speak", playerId: "p3", sheriff: true }];
  assert.equal(hit(g.packet(), "5号一直潜水，心虚。"), "68");
  const pk = day();
  pk.s.stage = "tie";
  pk.s.candidates = ["p3", "p4"];
  pk.s.tasks = [{ kind: "speak", playerId: "p3", runoff: true }];
  assert.equal(hit(pk.packet(), "5号一直潜水，心虚。"), "72");
  assert.equal(hit(pk.packet(), "再听听后面几个人。"), "07");
});
test("错误发言纠正后只落一条，结算前监控隐藏，旧档回查只标待核查", async (t) => {
  let calls = 0;
  const session = new Session(
    "model",
    undefined,
    async (_p, _s, correction) => {
      calls++;
      if (calls === 2) assert.match(String(correction), /认知规范/);
      return {
        action: {
          type: "speak",
          strategySummary: "保密的策略",
          text:
            calls === 1 ? "6号一直不说话很可疑。" : "6号，轮到你时请谈谈看法。",
        },
        elapsedMs: 1,
      };
    }
  );
  t.after(() => session.close());
  const s = session.game.s;
  s.round = 1;
  s.stage = "day";
  s.tasks = [
    { kind: "speak", playerId: "p1" },
    { kind: "speak", playerId: "p6" },
  ];
  session.commit();
  const before = structuredClone(s);
  await session.step();
  assert.equal(calls, 2, session.error ?? "");
  assert.equal(s.events.filter((e) => e.type === "speech").length, 1);
  assert.deepEqual(awarenessReport(s), []);
  s.result = "good";
  const report = summarize(s);
  assert.deepEqual(
    report.awareness.map((a) => a.status),
    ["已纠正"]
  );
  assert.ok(!JSON.stringify(report.awareness).includes("保密的策略"));
  s.audits = s.audits.filter((a) => a.response);
  delete s.audits[0].packet.turn;
  s.audits[0].response!.text = "6号沉默，很可疑。";
  assert.equal(awarenessReport(s, [before])[0]?.status, "待核查");
});
