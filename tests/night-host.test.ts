import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { nightLines } from "../shared/night-host";
import { NightHost } from "../server/night-host";
import { Session } from "../server/session";
import { parsePace, defaultPace } from "../shared/pace";

test("口令按公开板子编排，白狼王与狼队一起行动，只有守卫局报守卫", () => {
  for (const size of [6, 9, 12]) {
    assert.deepEqual(
      nightLines(size, "standard").map((l) => l.text),
      [
        "天黑，请闭眼。",
        "狼人，请睁眼。",
        "请选择今晚的袭击目标。",
        "狼人，请闭眼。",
        "女巫，请睁眼。",
        "今晚，你要使用解药吗？",
        "你要使用毒药吗？",
        "女巫，请闭眼。",
        "预言家，请睁眼。",
        "请选择你要查验的玩家。",
        "预言家，请闭眼。",
        "天亮了，请睁眼。",
      ]
    );
  }
  assert.deepEqual(
    nightLines(12, "wolfKing")
      .slice(-4)
      .map((l) => l.text),
    [
      "守卫，请睁眼。",
      "请选择今晚要守护的玩家。",
      "守卫，请闭眼。",
      "天亮了，请睁眼。",
    ]
  );
  assert.throws(() => parsePace({ ...defaultPace, nightHost: "false" }));
});

test("现场整夜实跑，所有行动已完成仍报全角色，播完天亮才能结算，口令不入模型记忆", async (t) => {
  const s = new Session("demo");
  t.after(() => s.close());
  s.game.begin();
  s.game.s.tasks = [];
  s.commit();
  const spoken: string[] = [];
  s.pace = {
    ...defaultPace,
    nightHost: true,
    voice: true,
    actionMs: 0,
    scenes: "full",
  };
  s.narrate = async (id, text) => {
    assert.equal(id, "narrator");
    spoken.push(text);
    return { id: "a".repeat(64), seconds: 1 };
  };
  s.onDraftChange = () => {
    const host = s.host.current;
    if (host?.audio) s.finishVoice(host.cue);
  };
  s.run();
  for (let i = 0; i < 400 && s.game.s.stage === "night"; i++) await sleep(20);
  assert.equal(s.game.s.stage, "day");
  assert.deepEqual(
    spoken,
    nightLines(6, "standard").map((l) => l.text)
  );
  assert.doesNotMatch(JSON.stringify(s.frames), /狼人，请睁眼|女巫，请闭眼/);
  assert.equal(s.game.s.usage.calls, 0);
});

test("快速夜晚不触发主持人合成", async (t) => {
  const s = new Session("demo");
  t.after(() => s.close());
  s.game.begin();
  s.game.s.tasks = [];
  s.commit();
  let requests = 0;
  s.narrate = async () => {
    requests++;
    return null;
  };
  s.pace = {
    ...defaultPace,
    nightHost: true,
    voice: true,
    fastNight: true,
    scenes: "full",
  };
  s.run();
  await sleep(25);
  assert.equal(s.game.s.stage, "day");
  assert.equal(requests, 0);
});

test("中断时取消等待，迟到音频不会串场，失败回退到字幕", async () => {
  const host = new NightHost(() => {});
  const options = { size: 6, board: "standard" as const, round: 1 };
  let resolve!: (value: { id: string; seconds: number }) => void;
  host.start({
    ...options,
    synthesize: () =>
      new Promise((r) => {
        resolve = r;
      }),
  });
  await sleep(0);
  const old = host.current?.cue;
  host.stop();
  host.start({
    ...options,
    synthesize: async () => {
      throw Error();
    },
  });
  resolve({ id: "old", seconds: 1 });
  await sleep(0);
  assert.notEqual(host.current?.cue, old);
  assert.equal(host.current?.silent, true);
  assert.equal(host.current?.audio, undefined);
  host.stop();
  assert.equal(host.current, undefined);
});

test("上帝视角按行动播报真实结果，普通观战收不到结果和对应音频", async (t) => {
  const s = new Session("demo");
  t.after(() => s.close());
  s.game.begin();
  s.commit();
  s.pace = {
    ...defaultPace,
    actionMs: 0,
    holdMs: 0,
    voice: true,
    nightHost: true,
    nightDetails: true,
  };
  const lines: string[] = [];
  const publicLines: string[] = [];
  const seen = new Set<number>();
  s.narrate = async (_, text) => {
    lines.push(text);
    return { id: "b".repeat(64), seconds: 1 };
  };
  s.onDraftChange = () => {
    const host = s.host.forViewer(true);
    if (!host?.audio || seen.has(host.cue)) return;
    seen.add(host.cue);
    const visible = s.host.forViewer(false);
    if (visible) publicLines.push(visible.text);
    s.finishVoice(host.cue);
  };
  s.run();
  for (let n = 0; n < 1250 && s.game.s.stage === "night"; n++) await sleep(20);
  s.pause();
  assert.notEqual(s.game.s.stage, "night", lines.join("|"));
  assert.deepEqual(
    publicLines,
    nightLines(6, "standard").map((l) => l.text)
  );
  const events = s.game.s.events;
  const check = events.find((e) => e.type === "inspect")!.data as {
    targetId: string;
    alignment: string;
  };
  const victim = events.find((e) => e.type === "wolfChoice")!.data as {
    victim: string;
  };
  const potion = events.find((e) => e.type === "potion")!.data as {
    potion: string;
    targetId: string;
  };
  assert.equal(
    lines[lines.indexOf("狼人，请闭眼。") - 1],
    "今晚的袭击目标是，" + victim.victim.slice(1) + "号玩家。"
  );
  assert.equal(
    lines[lines.indexOf("预言家，请闭眼。") - 1],
    check.targetId.slice(1) +
      "号玩家的身份是，" +
      (check.alignment === "wolf" ? "狼人" : "好人") +
      "。"
  );
  assert.equal(
    lines[lines.indexOf("今晚，你要使用解药吗？") + 1],
    potion.potion === "antidote"
      ? "已对" + victim.victim.slice(1) + "号玩家使用解药。"
      : "今晚未使用解药。"
  );
  assert.equal(
    lines[lines.indexOf("你要使用毒药吗？") + 1],
    potion.potion === "poison"
      ? "已对" + potion.targetId.slice(1) + "号玩家使用毒药。"
      : "今晚未使用毒药。"
  );
  assert.equal(events.filter((e) => e.type === "potion").length, 1);
  assert.doesNotMatch(JSON.stringify(s.frames), /今晚的袭击目标是，/);
});
