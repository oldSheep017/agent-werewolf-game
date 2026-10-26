import {
  Game,
  view,
  type Action,
  type Audit,
  type Mode,
  type State,
} from "./engine";
import type { AgentSpec } from "../shared/agents";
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
    pool?: readonly AgentSpec[],
  ) {
    this.game = new Game(mode, limits, pool);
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
      error:
        i !== this.frames.length - 1
          ? null
          : !this.error
            ? null
            : god
              ? this.error
              : this.error.includes("超时")
                ? "模型请求超时，已暂停，可重试当前行动。"
                : /HTTP \d{3}/.test(this.error)
                  ? `模型接口异常（${this.error.match(/HTTP \d{3}/)![0]}），已暂停，可重试。`
                  : "当前玩家请求失败或行动格式不合法，已暂停。可重试，详情见上帝视角。",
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
        const agent = s.players.find((p) => p.id === task.playerId)?.agent;
        const modelId =
          s.mode === "model"
            ? (agent?.modelId ?? process.env.MODEL_ID ?? "unknown")
            : "demo";
        const per = ((s.usage.byModel ??= {})[modelId] ??= {
          calls: 0,
          failures: 0,
          elapsedMs: 0,
          inputTokens: 0,
          outputTokens: 0,
          unknownUsage: 0,
        });
        per.calls++;
        const audit: Audit = {
          modelId: s.mode === "model" ? modelId : undefined,
          agentId: agent?.id,
          atEvent: s.events.length,
          playerId: task.playerId,
          kind: task.kind,
          packet: structuredClone(packet),
          elapsedMs: 0,
        };
        const started = Date.now();
        let action: unknown;
        let outputError: string | undefined;
        try {
          const reply = await (
            this.provider ?? (s.mode === "demo" ? demoProvider : modelProvider)
          )(packet, this.abort.signal, correction, agent);
          if (this.closed) return;
          audit.elapsedMs = reply.elapsedMs;
          audit.inputTokens = reply.inputTokens;
          audit.outputTokens = reply.outputTokens;
          s.usage.elapsedMs += reply.elapsedMs;
          per.elapsedMs += reply.elapsedMs;
          per.inputTokens += reply.inputTokens ?? 0;
          per.outputTokens += reply.outputTokens ?? 0;
          if (
            reply.inputTokens === undefined ||
            reply.outputTokens === undefined
          ) {
            s.usage.unknownUsage++;
            per.unknownUsage++;
          }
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
          outputError = reply.outputError;
        } catch (e) {
          if (this.closed) return;
          audit.elapsedMs = Date.now() - started;
          s.usage.elapsedMs += audit.elapsedMs;
          per.elapsedMs += audit.elapsedMs;
          per.unknownUsage++;
          per.failures++;
          s.usage.unknownUsage++;
          const reason = e instanceof Error ? e.message : "请求失败";
          // Do not store provider body, headers or credentials in errors.
          audit.error =
            reason.includes("HTTP") ||
            reason.includes("配置") ||
            reason.includes("超时")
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
          if (outputError) throw new Error(outputError);
          g.validate(action, task);
        } catch (e) {
          correction = e instanceof Error ? e.message : "行动格式不合法";
          audit.error = correction;
          per.failures++;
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
