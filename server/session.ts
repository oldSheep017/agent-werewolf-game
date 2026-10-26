import {
  Game,
  view,
  type Action,
  type Audit,
  type Mode,
  type State,
} from "./engine";
import { config, demoProvider, modelProvider, type Provider } from "./provider";
export class Session {
  game: Game;
  frames: State[] = [];
  running = false;
  inFlight = false;
  closed = false;
  error: string | null = null;
  pending: Action | null = null;
  private abort = new AbortController();
  private stepping = false;
  private pumpActive = false;
  private resumeAfterFlight = false;
  private hold = false;
  constructor(
    mode: Mode = "demo",
    limits = { rounds: 8, calls: 120 },
    private provider?: Provider,
    private persist: (s: Session) => void = () => {},
  ) {
    this.game = new Game(mode, limits);
    this.commit();
  }
  commit() {
    this.frames.push(structuredClone(this.game.s));
    this.persist(this);
  }
  inspect(god = false, cursor?: number) {
    const i =
      cursor === undefined
        ? this.frames.length - 1
        : Math.min(Math.max(Math.floor(cursor), 0), this.frames.length - 1);
    return {
      ...view(this.frames[i], god),
      cursor: i,
      frameCount: this.frames.length,
      running: this.running,
      inFlight: this.inFlight,
      pending: !!this.pending,
      error: this.error,
      liveId: this.game.s.id,
    };
  }
  pause() {
    this.hold = true;
    this.running = false;
    this.resumeAfterFlight = false;
    this.persist(this);
  }
  close() {
    this.closed = true;
    this.pause();
    this.abort.abort();
  }
  async step() {
    if (this.inFlight || this.stepping || this.running)
      throw new Error("请先暂停并等待当前请求完成");
    this.stepping = true;
    this.hold = false;
    this.error = null;
    try {
      await this.advance();
    } finally {
      this.stepping = false;
      this.persist(this);
    }
  }
  run() {
    if (this.closed || this.game.s.result || this.running) return;
    this.error = null;
    this.hold = false;
    this.running = true;
    if (this.inFlight || this.pumpActive) {
      this.resumeAfterFlight = true;
      return;
    }
    void this.pump();
  }
  private async pump() {
    if (this.pumpActive) return;
    this.pumpActive = true;
    this.resumeAfterFlight = false;
    const round = Math.max(1, this.game.s.round);
    try {
      while (this.running && !this.closed && !this.game.s.result) {
        await this.advance();
        if (this.game.s.round > round) {
          this.running = false;
          this.game.add(
            "checkpoint",
            "一轮演出结束，已自动暂停。点击继续进入下一轮。",
          );
          this.commit();
        }
        if (this.running) await new Promise((r) => setTimeout(r, 300));
      }
    } finally {
      if (this.game.s.result) this.running = false;
      this.pumpActive = false;
      this.persist(this);
      if (this.resumeAfterFlight && this.running && !this.closed) {
        this.resumeAfterFlight = false;
        void this.pump();
      }
    }
  }
  private async advance() {
    const g = this.game,
      s = g.s;
    if (this.closed || s.result) return;
    if (s.stage === "ready") {
      g.begin();
      this.commit();
      return;
    }
    if (!g.task()) {
      g.settle();
      this.commit();
      return;
    }
    if (this.pending) {
      const a = this.pending;
      this.pending = null;
      g.apply(a);
      this.commit();
      return;
    }
    const task = { ...g.task()! },
      packet = g.packet(task);
    this.inFlight = true;
    this.persist(this);
    let correction: string | undefined;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (this.closed) return;
        if (!this.running && !this.stepping && attempt > 0) return;
        if (s.usage.calls >= s.limits.calls) {
          g.finish("aborted");
          this.running = false;
          this.commit();
          return;
        }
        s.usage.calls++;
        const audit: Audit = {
          atEvent: s.events.length,
          playerId: task.playerId,
          kind: task.kind,
          packet: structuredClone(packet),
          elapsedMs: 0,
        };
        const started = Date.now();
        let action: unknown;
        try {
          const reply = await (
            this.provider ?? (s.mode === "demo" ? demoProvider : modelProvider)
          )(packet, this.abort.signal, correction);
          if (this.closed) return;
          audit.elapsedMs = reply.elapsedMs;
          audit.inputTokens = reply.inputTokens;
          audit.outputTokens = reply.outputTokens;
          s.usage.elapsedMs += reply.elapsedMs;
          if (
            reply.inputTokens === undefined ||
            reply.outputTokens === undefined
          )
            s.usage.unknownUsage++;
          s.usage.inputTokens += reply.inputTokens ?? 0;
          s.usage.outputTokens += reply.outputTokens ?? 0;
          const c = config();
          s.usage.costAvailable = s.mode === "model" && c.priced;
          if (
            s.usage.costAvailable &&
            reply.inputTokens !== undefined &&
            reply.outputTokens !== undefined
          )
            s.usage.estimatedCost +=
              (reply.inputTokens * c.inputPrice +
                reply.outputTokens * c.outputPrice) /
              1e6;
          action = reply.action;
        } catch (e) {
          if (this.closed) return;
          audit.elapsedMs = Date.now() - started;
          s.usage.elapsedMs += audit.elapsedMs;
          s.usage.unknownUsage++;
          const reason = e instanceof Error ? e.message : "请求失败";
          // Do not store provider body, headers or credentials in errors.
          audit.error =
            reason.includes("HTTP") || reason.includes("配置")
              ? reason.slice(0, 120)
              : "请求失败或超时，请检查本机网络及模型配置";
          s.audits.push(audit);
          s.usage.failures++;
          this.error = audit.error;
          this.running = false;
          this.commit();
          return;
        }
        try {
          g.validate(action, task);
        } catch (e) {
          correction = e instanceof Error ? e.message : "行动格式不合法";
          audit.error = correction;
          s.audits.push(audit);
          s.usage.failures++;
          this.commit();
          if (attempt === 2) {
            this.error = `连续 3 次非法输出：${correction}`;
            this.running = false;
            return;
          }
          continue;
        }
        audit.response = action as Action;
        s.audits.push(audit);
        if (this.hold || (!this.running && !this.stepping)) {
          this.pending = action as Action;
          this.commit();
          return;
        }
        g.apply(action as Action);
        this.commit();
        return;
      }
    } finally {
      this.inFlight = false;
      this.persist(this);
      if (this.resumeAfterFlight && this.running && !this.pumpActive) {
        this.resumeAfterFlight = false;
        void this.pump();
      }
    }
  }
}
