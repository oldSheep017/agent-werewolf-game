import {
  Game,
  view,
  replayChapters,
  MAX_SPEECH_CHARS,
  type Action,
  type Audit,
  type Board,
  type GameSize,
  type Mode,
  type State,
  type Task,
} from "./engine";
import type { AgentSpec } from "../shared/agents";
import { config, demoProvider, modelProvider, type Provider } from "./provider";
export type SpeechDraft = { playerId: string; kind: string; text: string; attempt: number };

const ACTION_KEYS = new Set([
  "type",
  "targetId",
  "text",
  "potion",
  "agree",
  "direction",
  "strategySummary",
  "assessment",
]);

/**
 * 弱模型经常把上下文里的字段名回声到行动顶层：assessment.intent、上一环节的
 * wolfDiscuss/speak、信息包里的 playerId、事件里的 audience 等。这些字段对游戏
 * 没有任何意义，硬性拒绝只会让三次重试都撞在同一处，把整局停在
 * 「连续 3 次非法输出」。这里只清理 type 已经匹配当前阶段的对象：把顶层 intent
 * 折进私有快照，其余未知字段直接丢弃；targetId/text/potion/agree/direction 等
 * 有玩法含义的字段仍交给 validate 严格检查。
 *
 * 审计显示大多数「请求失败」其实是纯格式违规（摘要/发言超长、type 回声），
 * 不是玩法决策错误。对这类问题做确定性修复而不是拒收重试：
 * - type 与当前阶段不符，但当前阶段要求的决策字段齐全 → 纠正 type，采纳其决策；
 * - strategySummary 超 80 字 → 截断（私有字段，不广播）；
 * - 发言超上限 → 优先在句末截断，找不到句子边界再硬截断；
 * - 发言携带 targetId/potion → 剥离回声字段，保留发言本身。
 * 非法目标、缺失决策等玩法问题不代替玩家选择，仍走 validate 拒绝 + 重试。
 */
const SPEECH_KINDS = new Set(["speak", "lastWords", "wolfDiscuss"]);
function clipSpeech(text: string, limit: number): string {
  const chars = [...text];
  if (chars.length <= limit) return text;
  const head = chars.slice(0, limit);
  for (let i = head.length - 1; i >= limit - 60; i--)
    if ("。！？!?…；;".includes(head[i])) return head.slice(0, i + 1).join("");
  return head.join("");
}
function hasDecision(action: Record<string, unknown>, kind: string): boolean {
  if (SPEECH_KINDS.has(kind))
    return typeof action.text === "string" && !!action.text.trim();
  if (kind === "sheriffSignup" || kind === "sheriffWithdraw")
    return typeof action.agree === "boolean";
  if (kind === "sheriffDirection")
    return action.direction === "left" || action.direction === "right";
  if (kind === "potion")
    return ["none", "antidote", "poison"].includes(action.potion as string);
  return "targetId" in action;
}
// 只做格式归一：把「3」「3号玩家」等座位写法折成 p3；把 save/kill/左/上警 等
// 别名折成引擎枚举。都不改变模型原本的选择与内容。
function normalizeSeatId(value: unknown): unknown {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12)
    return `p${value}`;
  if (typeof value === "string") {
    const text = value.trim();
    if (/^p\d{1,2}$/i.test(text)) return text.toLowerCase();
    const seat = text.match(/^(\d{1,2})(?:\s*号(?:位|玩家)?)?$/);
    if (seat) return `p${Number(seat[1])}`;
  }
  return value;
}
function normalizePotion(value: unknown): unknown {
  if (value === "none" || value === "antidote" || value === "poison") return value;
  const text = String(value ?? "").toLowerCase();
  if (/antidote|save|heal|解药|救/.test(text)) return "antidote";
  if (/poison|kill|毒/.test(text)) return "poison";
  if (/none|skip|nothing|不用|不救|放弃/.test(text)) return "none";
  return value;
}
function normalizeDirection(value: unknown): unknown {
  if (value === "left" || value === "right") return value;
  const text = String(value ?? "").toLowerCase();
  if (/left|左/.test(text)) return "left";
  if (/right|右/.test(text)) return "right";
  return value;
}
function normalizeAgree(value: unknown): unknown {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (["true", "yes", "y", "1", "是", "上警", "退水"].includes(text)) return true;
    if (["false", "no", "n", "0", "否", "不", "不上警", "坚持"].includes(text)) return false;
  }
  return value;
}
function normalizeAction(value: unknown, kind: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  let action = value as Record<string, unknown>;
  if (action.type !== kind && hasDecision(action, kind))
    action = { ...action, type: kind };
  const { intent, ...rest } = action;
  if (intent !== undefined && rest.type === kind) {
    const valid =
      typeof intent === "string" && !!intent.trim() && [...intent].length <= 60;
    const review = rest.assessment;
    if (valid && (review === undefined || review === null))
      action = { ...rest, assessment: { suspects: [], trusted: [], intent } };
    else if (
      valid &&
      typeof review === "object" &&
      !Array.isArray(review) &&
      !("intent" in (review as Record<string, unknown>))
    )
      action = { ...rest, assessment: { ...(review as object), intent } };
    else action = rest;
  }
  if (action.type !== kind) return action;
  const clean: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(action))
    if (ACTION_KEYS.has(key)) clean[key] = v;
  if ("targetId" in clean && clean.targetId !== null)
    clean.targetId = normalizeSeatId(clean.targetId);
  if ("potion" in clean) clean.potion = normalizePotion(clean.potion);
  if ("direction" in clean) clean.direction = normalizeDirection(clean.direction);
  if ("agree" in clean) clean.agree = normalizeAgree(clean.agree);
  clean.strategySummary =
    typeof clean.strategySummary === "string"
      ? [...clean.strategySummary].slice(0, 80).join("")
      : "";
  if (SPEECH_KINDS.has(kind)) {
    if (typeof clean.text === "string") clean.text = clipSpeech(clean.text, MAX_SPEECH_CHARS);
    delete clean.targetId;
    delete clean.potion;
  } else if (hasDecision(clean, kind)) {
    delete clean.text;
    if (kind !== "potion") delete clean.potion;
  }
  return clean;
}

export class Session {
  private draft: SpeechDraft | null = null;
  private draftSequence = 0;
  onDraftChange: () => void = () => {};
  speechDraft(god = false) {
    return this.closed || !this.draft || (!["speak", "lastWords"].includes(this.draft.kind) && !god)
      ? null : {...this.draft};
  }
  private clearDraft() {
    this.draft = null;
    this.onDraftChange();
  }
  game: Game;
  frames: State[] = [];
  running = false;
  inFlight = false;
  closed = false;
  error: string | null = null;
  pending: Action | null = null;
  private pendingBallot: { playerId: string; kind: Task["kind"]; action: Action }[] | null = null;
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
    size?: GameSize,
    restoredFrames?: State[],
    board: Board = "standard",
  ) {
    this.game = new Game(mode, limits, pool, size, board);
    if (restoredFrames?.length) {
      this.frames = structuredClone(restoredFrames);
      this.game.s = structuredClone(this.frames[this.frames.length - 1]);
    } else this.commit();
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
      chapters: replayChapters(this.frames),
      speechDraft: cursor === undefined ? this.speechDraft(god) : null,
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
    this.clearDraft();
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
    try {
      while (this.running && !this.closed && !this.game.s.result) {
        await this.advance();
        // 一段公开发言结束后留出约 2 秒阅读时间，避免画面过快跳到下一步。
        const last = this.game.s.events.at(-1)?.type;
        if (this.running && (last === "speech" || last === "lastWords"))
          await new Promise((r) => setTimeout(r, 2000));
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
  private applyBallot(batch: { playerId: string; kind: Task["kind"]; action: Action }[]) {
    for (const item of batch) {
      const task = this.game.task();
      if (!task || task.playerId !== item.playerId || task.kind !== item.kind)
        throw new Error("投票批次和当前任务不一致");
      this.game.apply(item.action);
    }
    if (!this.game.task()) this.game.settle();
  }
  // 放逐票和警长票同时请求。全部合法后才入账，避免桌上逐个点亮座位。
  private async advanceBallot(tasks: Task[]) {
    this.inFlight = true;
    this.persist(this);
    try {
      const results = await Promise.all(tasks.map((task) => this.solicit(task)));
      if (this.closed) return;
      if (results.some((action) => !action)) {
        this.commit();
        return;
      }
      const batch = tasks.map((task, index) => ({
        playerId: task.playerId,
        kind: task.kind,
        action: results[index] as Action,
      }));
      if (this.hold || (!this.running && !this.stepping)) {
        this.pendingBallot = batch;
        this.commit();
        return;
      }
      this.applyBallot(batch);
      this.commit();
    } finally {
      this.inFlight = false;
      this.persist(this);
      if (this.resumeAfterFlight && this.running && !this.pumpActive) {
        this.resumeAfterFlight = false;
        void this.pump();
      }
    }
  }
  private async solicit(task: Task): Promise<Action | null> {
    const g = this.game,
      s = g.s;
    const packet = g.packet(task);
    const previousErrors = s.audits
      .filter(
        (a) =>
          a.atEvent === s.events.length &&
          a.playerId === task.playerId &&
          a.kind === task.kind &&
          a.error &&
          !a.response,
      )
      .map((a) => a.error!);
    const errors = [...new Set(previousErrors)].slice(-5);
    let correction: string | undefined = errors.length ? errors.join("；") : undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.closed) return null;
      if (!this.running && !this.stepping && attempt > 0) return null;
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
        if (this.closed) return null;
        audit.elapsedMs = reply.elapsedMs;
        audit.inputTokens = reply.inputTokens;
        audit.outputTokens = reply.outputTokens;
        s.usage.elapsedMs += reply.elapsedMs;
        per.elapsedMs += reply.elapsedMs;
        per.inputTokens += reply.inputTokens ?? 0;
        per.outputTokens += reply.outputTokens ?? 0;
        if (reply.inputTokens === undefined || reply.outputTokens === undefined) {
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
            (reply.inputTokens * c.inputPrice + reply.outputTokens * c.outputPrice) / 1e6;
        action = normalizeAction(reply.action, task.kind);
        outputError = reply.outputError;
      } catch (e) {
        if (this.closed) return null;
        audit.elapsedMs = Date.now() - started;
        s.usage.elapsedMs += audit.elapsedMs;
        per.elapsedMs += audit.elapsedMs;
        per.unknownUsage++;
        per.failures++;
        s.usage.unknownUsage++;
        const reason = e instanceof Error ? e.message : "请求失败";
        audit.error =
          reason.includes("HTTP") ||
          reason.includes("配置") ||
          reason.includes("超时") ||
          reason.startsWith("流式")
            ? reason.slice(0, 120)
            : "请求失败或超时，请检查本机网络及模型配置";
        s.audits.push(audit);
        s.usage.failures++;
        this.error = audit.error;
        this.running = false;
        return null;
      }
      try {
        if (
          outputError &&
          outputError !== "缺少 assessment 私有局势快照；请补充 suspects、trusted、intent，不要编造依据"
        )
          throw new Error(outputError);
        if (action && typeof action === "object" && !Array.isArray(action)) {
          try {
            if (outputError) throw new Error(outputError);
            g.validate(action, task);
          } catch (reviewError) {
            const reason = reviewError instanceof Error ? reviewError.message : "";
            if (!/assessment|同一快照/.test(reason)) throw reviewError;
            const { assessment: _discarded, ...decision } = action as Action;
            g.validate(decision, task);
            action = decision;
            audit.error = "私有局势判断格式不合规，本次未保存；游戏行动已单独校验通过。";
          }
        } else g.validate(action, task);
      } catch (e) {
        const reason = e instanceof Error ? e.message : "行动格式不合法";
        if (!errors.includes(reason)) errors.push(reason);
        if (errors.length > 5) errors.shift();
        correction = errors.join("；");
        audit.error = reason;
        per.failures++;
        s.audits.push(audit);
        s.usage.failures++;
        if (attempt === 2) {
          this.error = `连续 3 次非法输出：${correction}`;
          this.running = false;
          return null;
        }
        continue;
      }
      audit.response = action as Action;
      s.audits.push(audit);
      return action as Action;
    }
    return null;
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
    if (this.pendingBallot?.length) {
      const batch = this.pendingBallot;
      this.pendingBallot = null;
      this.applyBallot(batch);
      this.commit();
      return;
    }
    const open = s.tasks;
    const ballotKind = open[0]?.kind;
    if (
      (ballotKind === "vote" || ballotKind === "sheriffVote") &&
      open.every((task) => task.kind === ballotKind)
    ) {
      await this.advanceBallot(open.map((task) => ({ ...task })));
      return;
    }
    const task = { ...g.task()! },
      packet = g.packet(task);
    this.inFlight = true;
    this.persist(this);
    // Remember failures for this exact task, including across a manual retry
    // or an explicit restore. Never carry a different player's errors forward.
    const previousErrors = s.audits.filter(a => a.atEvent === s.events.length &&
      a.playerId === task.playerId && a.kind === task.kind && a.error && !a.response)
      .map(a => a.error!);
    const errors = [...new Set(previousErrors)].slice(-5);
    let correction: string | undefined = errors.length ? errors.join("；") : undefined;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (this.closed) return;
        if (!this.running && !this.stepping && attempt > 0) return;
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
        this.clearDraft();
        const draftSequence = ++this.draftSequence;
        const started = Date.now();
        let action: unknown;
        let outputError: string | undefined;
        try {
          const reply = await (
            this.provider ?? (s.mode === "demo" ? demoProvider : modelProvider)
          )(packet, this.abort.signal, correction, agent, text => {
            if (this.closed || draftSequence !== this.draftSequence ||
                !["speak", "lastWords", "wolfDiscuss"].includes(task.kind)) return;
            this.draft = {playerId: task.playerId, kind: task.kind, text: [...text].slice(0, MAX_SPEECH_CHARS).join(""), attempt: draftSequence};
            this.onDraftChange();
          });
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
          action = normalizeAction(reply.action, task.kind);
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
            reason.includes("超时") || reason.startsWith("流式")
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
          // The game decision must pass the same strict validation. A malformed
          // optional private review is discarded, never repaired or invented.
          if (outputError && outputError !== "缺少 assessment 私有局势快照；请补充 suspects、trusted、intent，不要编造依据") throw new Error(outputError);
          if (action && typeof action === "object" && !Array.isArray(action)) {
            try {
              if (outputError) throw new Error(outputError);
              g.validate(action, task);
            } catch (reviewError) {
              const reason = reviewError instanceof Error ? reviewError.message : "";
              if (!/assessment|同一快照/.test(reason)) throw reviewError;
              const { assessment: _discarded, ...decision } = action as Action;
              g.validate(decision, task);
              action = decision;
              audit.error = "私有局势判断格式不合规，本次未保存；游戏行动已单独校验通过。";
            }
          } else g.validate(action, task);
        } catch (e) {
          this.clearDraft();
          const reason = e instanceof Error ? e.message : "行动格式不合法";
          if (!errors.includes(reason)) errors.push(reason);
          if (errors.length > 5) errors.shift();
          correction = errors.join("；");
          audit.error = reason;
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
      this.draftSequence++;
      this.clearDraft();
      this.inFlight = false;
      this.persist(this);
      if (this.resumeAfterFlight && this.running && !this.pumpActive) {
        this.resumeAfterFlight = false;
        void this.pump();
      }
    }
  }
}
