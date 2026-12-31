import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../server/session";
import { bailian } from "../server/bailian";
import { normalizeSpeech } from "../server/studio-tts";
import type { Packet } from "../server/engine";
import { collectPcm } from "../server/pcm";
import { setTimeout as sleep } from "node:timers/promises";

async function until(ok: () => boolean) {
  for (let i = 0; i < 300; i++) {
    if (ok()) return;
    await sleep(5);
  }
  assert.fail("等待超时");
}
const line =
  "我原先觉得他很可信。" + "得再想想。".repeat(20) + "最后改票投给六号。";
function scene(t: import("node:test").TestContext) {
  const requests: Packet[] = [];
  const session = new Session("model", undefined, async (packet) => {
    requests.push(packet);
    return {
      elapsedMs: 3,
      action: {
        type: "speak",
        text: packet.player.id === "p1" ? line : "收到" + packet.player.id,
        strategySummary: "私有判断",
        monologue: "私有独白",
      },
    };
  });
  t.after(() => session.close());
  session.game.s.stage = "day";
  session.game.s.round = 1;
  session.game.s.tasks = ["p1", "p2", "p3"].map((playerId) => ({
    kind: "speak",
    playerId,
  }));
  session.pace = {
    pipeline: true,
    voice: true,
    holdMs: 0,
    actionMs: 0,
    fastNight: false,
    captionSpeed: 3,
  };
  session.narrate = async () => ({ id: "a".repeat(64), seconds: 4 });
  session.commit();
  return { session, requests };
}
test("一次只提前一席，完整末句进入下一席，草稿和存档不提前显示下一位", async (t) => {
  const { session: s, requests } = scene(t);
  s.run();
  await until(() => !!s.speechDraft()?.audio);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].memory.at(-1)?.text, line);
  assert.doesNotMatch(JSON.stringify(requests[1]), /私有判断|私有独白/);
  assert.doesNotMatch(JSON.stringify([s.inspect(true), s.frames]), /收到p2/);
  assert.equal(s.game.s.usage.calls, 2);
  s.pause();
  await until(() => !!s.pending);
  s.run();
  await until(() => s.speechDraft()?.audio?.paused === false);
  s.finishVoice(s.speechDraft()?.audio?.cue);
  await until(
    () => s.speechDraft()?.playerId === "p2" && !!s.speechDraft()?.audio
  );
  assert.deepEqual(
    requests.map((p) => p.player.id),
    ["p1", "p2", "p3"]
  );
  assert.equal(s.game.s.usage.calls, 3);
  assert.equal(s.game.s.audits.length, 2);
  assert.equal(s.game.s.events.filter((e) => e.type === "speech").length, 1);
});
test("真人提交前不越过席位，下一位能收到真人最终发言", async (t) => {
  const { session: s, requests } = scene(t);
  let submit!: (text: string) => void;
  s.setHumanSpeech("p2", async (packet) => {
    assert.equal(packet.memory.at(-1)?.text, line);
    return new Promise((resolve) => {
      submit = resolve;
    });
  });
  s.run();
  await until(() => !!s.speechDraft()?.audio);
  assert.equal(requests.length, 1);
  s.finishVoice(s.speechDraft()?.audio?.cue);
  await until(() => s.speechDraft()?.waiting === "human");
  assert.equal(requests.length, 1);
  submit("我最后改投一号。");
  await until(() => requests.length > 1);
  assert.equal(requests[1].player.id, "p3");
  assert.equal(requests[1].memory.at(-1)?.text, "我最后改投一号。");
});
test("自爆窗口阻断预取，合成完成前即可播放，播放结束信号不能提前推进", async (t) => {
  const { session: s, requests } = scene(t);
  s.game.s.tasks.splice(1, 0, { kind: "wolfBomb", playerId: "p3" });
  let release!: () => void;
  s.narrate = async (_p, _text, start) => {
    start!("b".repeat(64));
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return { id: "b".repeat(64), seconds: 3 };
  };
  s.run();
  await until(() => !!s.speechDraft()?.audio?.streaming);
  assert.equal(requests.length, 1);
  assert.equal(s.speechDraft()?.audio?.seconds, 0);
  s.finishVoice(-1);
  release();
  await until(() => s.speechDraft()?.audio?.seconds === 3);
  assert.equal(s.game.s.tasks[0].playerId, "p1");
});
test("预取后上下文变化，旧决策不可复用", async (t) => {
  const { session: s, requests } = scene(t);
  s.run();
  await until(() => !!s.speechDraft()?.audio);
  s.game.s.players[1].style = "更新后的风格";
  s.finishVoice(s.speechDraft()?.audio?.cue);
  await until(
    () => s.speechDraft()?.playerId === "p2" && !!s.speechDraft()?.audio
  );
  assert.equal(requests[2].player.style, "更新后的风格");
});
test("百炼 SSE 跨网络包解析，首段即时发布，缓存为完整 PCM WAV，拒绝截断", async () => {
  const pcm = Buffer.alloc(48000, 1);
  const part =
    "data: " +
    JSON.stringify({ output: { audio: { data: pcm.toString("base64") } } }) +
    "\r\n\r\n";
  const end =
    'data: {"output":{"finish_reason":"stop","audio":{"data":""}}}\n\n';
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctl = c;
    },
  });
  const chunks: Buffer[] = [];
  const output = bailian.synthesize(
    "台词",
    "Andre",
    "test",
    async (_, opts) => {
      assert.equal(new Headers(opts?.headers).get("X-DashScope-SSE"), "enable");
      return new Response(stream, {
        headers: { "Content-Type": "text/event-stream; charset=utf-8" },
      });
    },
    (b) => chunks.push(b)
  );
  ctl.enqueue(Buffer.from(part.slice(0, 50)));
  ctl.enqueue(Buffer.from(part.slice(50)));
  await until(() => chunks.length === 1);
  ctl.enqueue(Buffer.from(part + end));
  ctl.close();
  const wav = await output;
  assert.equal(normalizeSpeech(wav), 2);
  assert.deepEqual(wav.subarray(44), Buffer.concat(chunks));
  await assert.rejects(
    collectPcm(new Response(part), () => {}, 100000),
    /不完整/
  );
});

test("暂停取消真人输入，迟到的提交不能改变对局", async (t) => {
  const { session: s, requests } = scene(t);
  let submit!: (text: string) => void;
  let signal!: AbortSignal;
  s.setHumanSpeech("p1", async (_, abort) => {
    signal = abort;
    return new Promise((resolve) => {
      submit = resolve;
    });
  });
  s.run();
  await until(() => s.speechDraft()?.waiting === "human");
  s.pause();
  assert.equal(signal.aborted, true);
  submit("这句应被丢弃");
  await until(() => !s.speechDraft());
  assert.equal(s.game.task()?.playerId, "p1");
  assert.equal(requests.length, 0);
  assert.equal(
    s.game.s.events.some((e) => e.text === "这句应被丢弃"),
    false
  );
});

import { livePcm } from "../client/src/live-pcm";
test("Web Audio 在结束前调度首块，拼合跨包采样并等播放时钟结束", async (t) => {
  let clock = 0,
    ended = false,
    failed = false;
  const starts: number[] = [];
  const samples: Float32Array[] = [];
  let output!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      output = c;
    },
  });
  t.mock.method(globalThis, "fetch", async () => new Response(body));
  const original = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  class FakeAudio {
    state = "running";
    get currentTime() {
      return clock;
    }
    createGain() {
      return { connect() {}, gain: { value: 1 } };
    }
    createBuffer(_: number, n: number, hz: number) {
      const data = new Float32Array(n);
      samples.push(data);
      return { duration: n / hz, getChannelData: () => data };
    }
    createBufferSource() {
      return {
        connect() {},
        start(time: number) {
          starts.push(time);
        },
      };
    }
    async close() {}
  }
  Object.defineProperty(globalThis, "AudioContext", {
    configurable: true,
    value: FakeAudio,
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "AudioContext", original);
    else Reflect.deleteProperty(globalThis, "AudioContext");
  });
  const sound = livePcm(
    "a".repeat(64),
    1,
    () => {},
    () => {
      ended = true;
    },
    () => {
      failed = true;
    }
  );
  t.after(() => sound.stop());
  const first = new Uint8Array(2401);
  first[2400] = 255;
  output.enqueue(first);
  await until(() => starts.length === 1);
  assert.equal(ended, false);
  output.enqueue(Uint8Array.of(127));
  output.close();
  await until(() => starts.length === 2);
  assert.equal(samples[1][0], 32767 / 32768);
  assert.equal(starts[1], starts[0] + 0.05);
  assert.equal(ended, false);
  clock = 1;
  await until(() => ended);
  assert.equal(failed, false);
});

test("配音失败时保留已校验台词，模型不重推，发言只落一次",async t=>{
  const {session,requests}=scene(t);
  session.pace={...session.pace,captionSpeed:0,pipeline:false};
  let failed=false;
  session.onDraftChange=()=>{if(session.speechDraft()?.voiceError)failed=true;};
  session.narrate=async()=>{throw Error("配音暂不可用");};
  await session.step();
  assert.equal(failed,true);
  assert.equal(requests.length,1);
  assert.deepEqual(session.game.s.events.filter(e=>e.type==="speech").map(e=>e.text),[line]);
  assert.equal(session.game.task()?.playerId,"p2");
});

test("额度用完时已付费的提前推理可用，过期的请求不能免费重发", async t => {
  for (const stale of [true, false]) {
    const { session: s, requests } = scene(t);
    s.game.s.limits.calls = 2;
    s.run();
    await until(() => !!s.speechDraft()?.audio);
    assert.equal(requests.length, 2);
    if (stale) s.game.s.players[1].style = "修改后的口吻";
    s.finishVoice(s.speechDraft()?.audio?.cue);
    if (!stale) {
      await until(() => s.speechDraft()?.playerId === "p2" && !!s.speechDraft()?.audio);
      s.finishVoice(s.speechDraft()?.audio?.cue);
    }
    await until(() => !s.running && !s.inFlight);
    assert.match(s.inspect().error!, /请求不足/);
    assert.equal(s.game.s.usage.calls, 2);
    assert.equal(requests.length, 2);
    assert.equal(s.game.s.audits.length, stale ? 1 : 2);
    assert.equal(s.game.task()?.playerId, stale ? "p2" : "p3");
  }
});
