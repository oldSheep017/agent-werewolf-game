import { nightLines, type HostCue, type NightLine } from "../shared/night-host";
import type { Board } from "../shared/boards";
import type { SpeechFile } from "../shared/voices";

import type { State } from "./engine";

// The public script has no dependency on survival, seats or private decisions.
const actionFor = {
  attack: "wolfVote",
  antidote: "potion",
  poison: "potion",
  seer: "inspect",
  guard: "guard",
} as const;
function script(options: Track) {
  const lines: NightLine[] = [];
  for (const line of nightLines(options.size, options.board)) {
    lines.push(line);
    if (line.phase === "action")
      lines.push({ ...line, phase: "result", text: "" });
  }
  return lines;
}

// Read only committed action results. A missing event never implies a negative result.
export function nightResult(s: State, line: NightLine): string | undefined {
  const event = (type: string) =>
    s.events.find(
      (e) => e.round === s.round && e.stage === "night" && e.type === type
    );
  const seat = (id: unknown) =>
    typeof id === "string" && s.players.some((p) => p.id === id)
      ? id.slice(1) + "号"
      : undefined;
  if (line.icon === "attack") {
    const victim = seat(s.night.victim);
    return victim && event("wolfChoice")
      ? "今晚的袭击目标是，" + victim + "玩家。"
      : undefined;
  }
  if (line.icon === "seer") {
    const data = event("inspect")?.data as
      | { targetId: string; alignment: string }
      | undefined;
    const target = seat(data?.targetId);
    if (target && (data?.alignment === "wolf" || data?.alignment === "good"))
      return (
        target +
        "玩家的身份是，" +
        (data.alignment === "wolf" ? "狼人" : "好人") +
        "。"
      );
  }
  if (line.icon === "guard") {
    const target = seat(s.night.guard);
    return target && event("guard")
      ? "今晚的守护对象是，" + target + "玩家。"
      : undefined;
  }
  if (!event("potion")) return;
  if (line.icon === "antidote") {
    if (s.night.potion !== "antidote") return "今晚未使用解药。";
    const target = seat(s.night.victim);
    if (target) return "已对" + target + "玩家使用解药。";
  }
  if (line.icon === "poison") {
    if (s.night.potion !== "poison") return "今晚未使用毒药。";
    const target = seat(s.night.poison);
    if (target) return "已对" + target + "玩家使用毒药。";
  }
}

type Track = {
  details?: () => State;
  round: number;
  size: number;
  board: Board;
  synthesize?: (text: string) => Promise<SpeechFile | null>;
};

// No host line enters game events, model context or replay frames.
export class NightHost {
  current?: HostCue;
  private round = 0;
  private position = 0;
  private sequence = 0;
  private active?: AbortController;
  private track?: Promise<void>;
  private finish?: () => void;
  constructor(private notify: () => void) {}

  forViewer(god: boolean) {
    if (!god && this.current?.phase === "result") return undefined;
    return this.current;
  }

  async beforeAction(options: Track) {
    const signal = this.active?.signal;
    if (!signal || !options.details) return;
    const tasks = options.details().tasks;
    const lines = script(options);
    // Legacy saves can have a different night order. Let those decisions catch up.
    const positions = tasks.map((t) =>
      lines.findIndex(
        (l) =>
          l.phase === "action" &&
          (t.kind === "wolfDiscuss"
            ? l.role === "wolf"
            : actionFor[l.icon as keyof typeof actionFor] === t.kind)
      )
    );
    const first = positions[0];
    if (first < 0 || positions.some((i) => i >= 0 && i < first)) return;
    while (!signal.aborted && this.position < first)
      await this.wait(signal, 50);
  }

  complete(cue: unknown) {
    if (this.current?.cue === cue) this.finish?.();
  }

  stop() {
    this.active?.abort();
    this.active = undefined;
    this.track = undefined;
    this.finish = undefined;
    if (this.current) {
      this.current = undefined;
      this.notify();
    }
  }

  start(options: Track) {
    if (this.round !== options.round) {
      this.stop();
      this.round = options.round;
      this.position = 0;
    }
    if (this.track) return;
    this.active = new AbortController();
    this.track = this.play(options, this.active.signal, false);
  }

  async dawn(options: Track) {
    const signal = this.active?.signal;
    await this.track;
    if (signal && !signal.aborted) await this.play(options, signal, true);
  }

  private async play(options: Track, signal: AbortSignal, dawn: boolean) {
    const lines = script(options);
    let speak = options.synthesize;
    while (!signal.aborted && this.position < lines.length) {
      const line = lines[this.position];
      if ((line.phase === "dawn") !== dawn) break;
      if (line.phase === "result") {
        const state = options.details;
        if (!state) {
          this.position++;
          continue;
        }
        const kind = actionFor[line.icon as keyof typeof actionFor];
        while (!signal.aborted && state().tasks.some((t) => t.kind === kind))
          await this.wait(signal, 80);
        if (signal.aborted) return;
        const result = nightResult(state(), line);
        if (!result) {
          this.position++;
          continue;
        }
        line.text = result;
      }
      const cue = --this.sequence; // player cues are positive
      const visible = { ...line, cue, round: options.round };
      this.current = visible;
      this.notify();
      let file: SpeechFile | null = null;
      if (speak) {
        const request = speak;
        await this.wait(signal, 6500, (done) => {
          void Promise.resolve()
            .then(() => request(line.text))
            .then((result) => {
              file = result;
              done();
            }, done);
        });
        if (signal.aborted) return;
        if (!file) speak = undefined;
      }
      const audio = file as SpeechFile | null;
      this.current = {
        ...visible,
        audio: audio ? { ...audio, cue } : undefined,
        silent: !!options.synthesize && !audio,
      };
      await this.wait(
        signal,
        audio
          ? audio.seconds * 1000 + 1800
          : Math.max(1500, Array.from(line.text).length * 155),
        (done) => {
          if (audio) this.finish = done;
          this.notify();
        }
      );
      if (signal.aborted) return;
      this.finish = undefined;
      await this.wait(signal, line.phase === "open" ? 450 : 220);
      if (signal.aborted) return;
      this.position++;
    }
    if (!signal.aborted) {
      this.current = undefined;
      this.notify();
    }
  }

  private wait(
    signal: AbortSignal,
    ms: number,
    start?: (done: () => void) => void
  ) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      if (signal.aborted) return done();
      signal.addEventListener("abort", done, { once: true });
      start?.(done);
    });
  }
}
