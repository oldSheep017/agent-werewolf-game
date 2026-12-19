import { NightHost } from "./night-host";
import type { SpeechFile } from "../shared/voices";
import { stageScenes, shotDuration } from "../shared/stage-scenes";
import { parseAI, type AISettings } from "../shared/ai-settings";
import { SpeechClock } from "./speech-clock";
import { defaultPace, type Pace } from "../shared/pace";
import { failedSeats } from "./recovery";
import type { SeatChoice } from "../shared/lineup";
import {
  Game,
  view,
  replayChapters,
  MAX_SPEECH_CHARS,
  MAX_MONOLOGUE_CHARS,
  type Action,
  type Audit,
  type Board,
  type GameSize,
  type Mode,
  type Persona,
  type State,
  type Task,
} from "./engine";
import type { AgentSpec } from "../shared/agents";
import { ContextOverflow, estimateTokens, prepareContext } from "./context-window";
import { messages, config, demoProvider, modelProvider, type Provider, type Reply } from "./provider";
import type { Emotion } from "../shared/emotion";
export type HumanSpeech=(packet:ReturnType<Game["packet"]>,signal:AbortSignal)=>Promise<string>;
export type SpeechDraft = {
  waiting?:"thinking"|"human";
  audio?: SpeechFile & {cue:number; paused?:boolean; streaming?:boolean};
  voiceError?:string; preparing?:boolean; emotion?: Pick<Emotion, "mood" | "intensity">; playerId: string; kind: string; text: string; attempt: number; eventId?: number };

const ACTION_KEYS = new Set([
  "type",
  "targetId",
  "text",
  "potion",
  "agree",
  "direction",
  "strategySummary",
  "monologue",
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
import { checkAwareness } from "./awareness";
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
  if (typeof clean.monologue === "string" && clean.monologue.trim())
    clean.monologue = [...clean.monologue.trim()].slice(0, MAX_MONOLOGUE_CHARS).join("");
  else delete clean.monologue;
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
  pace: Pace = { ...defaultPace };
  private draft: SpeechDraft | null = null;
  private draftSequence = 0;
  onDraftChange: () => void = () => {};
  speechDraft(god = false): SpeechDraft | null {
    if (this.closed || !this.draft || (!["speak", "lastWords"].includes(this.draft.kind) && !god)) return null;
    const { emotion, ...visible } = this.draft;
    return god && emotion ? { ...visible, emotion: { ...emotion } } : visible;
  }
  private clock?: SpeechClock;
  private captionSpeed(task: Task) {
    if (task.kind === "wolfDiscuss" && (!this.pace.showWolfChat || this.pace.fastNight)) return 0;
    return this.pace.captionSpeed ?? 0;
  }
  private startCaption(task: Task, attempt: number, prefix = "", emotion = this.game.packet(task).emotion) {
    this.clock?.stop();
    this.clock = new SpeechClock(() => this.captionSpeed(task), text => {
      this.draft = { playerId: task.playerId, kind: task.kind, text, attempt,
        emotion: emotion && { mood: emotion.mood, intensity: emotion.intensity } };
      this.onDraftChange();
    }, prefix);
    return this.clock;
  }
  // An adapter belongs to this match only. It receives a seat-visible packet and
  // resolves once with final text, never partial microphone transcripts.
  private humans=new Map<string,HumanSpeech>();
  private humanWait?:AbortController;
  setHumanSpeech(playerId:string,input?:HumanSpeech){
    if(!this.game.s.players.some(p=>p.id===playerId))throw Error("席位不存在");
    if(this.running||this.inFlight||this.pending)throw Error("请先暂停并等待当前行动完成");
    this.ahead=undefined;
    if(input)this.humans.set(playerId,input);
    else this.humans.delete(playerId);
  }
  private async receiveHuman(task:Task,input:HumanSpeech){
    const signal=(this.humanWait=new AbortController()).signal;
    this.inFlight=true;
    this.draft={playerId:task.playerId,kind:task.kind,text:"",attempt:++this.draftSequence,waiting:"human"};
    this.onDraftChange();
    try{
      const text=await Promise.race([input(this.game.packet(task),signal),
        new Promise<never>((_,reject)=>signal.addEventListener("abort",()=>reject(signal.reason),{once:true}))]);
      if(signal.aborted||this.closed)return;
      const action:Action={type:task.kind,text:text.trim(),strategySummary:"真人发言"};
      this.game.validate(action,task);
      this.game.apply(action);
      this.commit();
    }catch{
      if(!signal.aborted){this.error="真人发言未提交或格式不合法";this.running=false;}
    }finally{
      this.humanWait=undefined;
      this.inFlight=false;
      this.clearDraft();
    }
  }
  private ahead?:{key:string;started:number;result:Promise<{reply:Reply}|{error:unknown}>};
  private anticipate(action:Action){
    const state=this.game.s;
    const next=state.tasks[1];
    if(!this.running||this.hold||!this.pace.pipeline||!this.pace.voice||!this.narrate||
      this.ahead||action.type!=="speak"||next?.kind!=="speak"||
      this.humans.has(next.playerId)||state.usage.calls>=state.limits.calls)return;
    // Only a plain speech is deterministic. Never advance the live replay cursor.
    const preview=this.game.afterSpeech(action);
    const packet=preview.packet();
    const agent=preview.s.players.find(p=>p.id===next.playerId)?.agent;
    const prepared=state.mode==="model"?prepareContext(packet,agent?.contextWindow,
      p=>estimateTokens(messages(p,undefined,this.ai))):undefined;
    if(prepared?.context.blocked)return;
    const request=prepared?.packet??packet;
    const reserved=prepared?.context.reserved;
    const key=JSON.stringify([request,agent,reserved]);
    const provider=this.provider??(state.mode==="demo"?demoProvider:modelProvider);
    const started=Date.now();
    const result=provider(request,this.abort.signal,undefined,agent,undefined,this.ai,reserved)
      .then(reply=>({reply}),error=>({error}));
    this.ahead={key,started,result};
  }
  // Only a validated public line can reach the speech provider. No game packet leaves here.
  narrate?: (personaId:string,text:string,onStart?:(id:string)=>void)=>Promise<SpeechFile|null>;
  private voiceWait?: {cue:number;finish:()=>void};
  readonly host = new NightHost(() => this.onDraftChange());
  finishVoice(cue:unknown) {
    this.host.complete(cue);
    if(this.voiceWait?.cue===cue) this.voiceWait?.finish();
  }
  private spoken(task:Task) {
    return this.pace.voice && this.narrate && (task.kind==="speak" || task.kind==="lastWords");
  }
  private async speak(task:Task,text:string) {
    const prior=this.draft?.audio;
    let cue=++this.draftSequence;
    const personaId=this.game.s.players.find(p=>p.id===task.playerId)?.personaId;
    const base={playerId:task.playerId,kind:task.kind,attempt:cue};
    let streaming=false,earlyEnd=false;
    const start=(id:string)=>{
      if(this.closed||this.hold||!this.pace.voice)return;
      streaming=true;
      this.voiceWait={cue,finish:()=>{earlyEnd=true;}};
      this.draft={...base,text,audio:{cue,id,seconds:0,streaming:true}};
      this.onDraftChange();
    };
    let audio:SpeechFile|null;
    try {
      if(!personaId) throw new Error("缺少人物编号，已切换为字幕。");
      if(!prior) {
        this.draft={...base,text:"",preparing:true};
        this.onDraftChange();
      }
      audio=prior ?? await this.narrate!(personaId,text,this.pace.pipeline?start:undefined);
      if(!audio) return false;
    } catch(error) {
      this.voiceWait=undefined;
      if(!this.closed && !this.hold) {
        this.draft={...base,text:"",voiceError:error instanceof Error?error.message:"配音失败，已切换为字幕。"};
        this.onDraftChange();
      }
      return false;
    }
    this.voiceWait=undefined;
    if(this.closed || !this.pace.voice) return false;
    if(streaming && this.draft?.audio?.paused && !this.hold){
      // Resume requested while synthesis was still completing. Seek in the WAV.
      cue=++this.draftSequence;
      streaming=false;
      earlyEnd=false;
    }
    this.draft={...base,attempt:cue,text,audio:{cue,id:audio.id,seconds:audio.seconds,streaming:streaming&&!this.hold,paused:this.hold}};
    if(this.hold||earlyEnd){this.onDraftChange();return true;}
    await new Promise<void>(resolve=>{
      const finish=()=>{
        clearTimeout(timer);
        this.voiceWait=undefined;
        resolve();
      };
      const timer=setTimeout(finish,Math.ceil(audio.seconds*1000)+3500);
      this.voiceWait={cue,finish};
      this.onDraftChange();
    });
    return true;
  }
  private async present(task: Task, action: Action) {
    if(this.spoken(task)){
      // Preview is optional. A setup failure must not interrupt this line.
      try { this.anticipate(action); } catch { this.ahead=undefined; }
    }
    const voiced=!!(action.text && this.spoken(task) && !this.hold && await this.speak(task,action.text));
    if (!voiced && action.text && this.captionSpeed(task) && !this.hold && !this.closed) {
      const clock = this.clock ?? this.startCaption(task, ++this.draftSequence, this.draft?.text);
      await clock.finish(action.text);
    }
    this.clock?.stop();
    this.clock = undefined;
    if (this.closed) return;
    if (this.hold || (!this.running && !this.stepping)) {
      this.pending = action;
      this.commit();
      return;
    }
    this.game.apply(action);
    this.commit();
    if (this.running && this.draft && action.text && (voiced || this.captionSpeed(task))) {
      this.draft.eventId = this.game.s.events.at(-1)?.id;
      this.onDraftChange();
    } else this.clearDraft();
  }
  private clearDraft() {
    this.clock?.stop();
    this.clock = undefined;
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
  private readonly ai: AISettings;
  constructor(
    mode: Mode = "demo",
    limits: State["limits"] = { rounds: 8, calls: 120 },
    private provider?: Provider,
    private persist: (s: Session) => void = () => {},
    pool?: readonly AgentSpec[],
    size?: GameSize,
    restoredFrames?: State[],
    board: Board = "standard",
    cast?: readonly Persona[],
    seats?: SeatChoice[],
    memories?: (state: State) => State["openingMemories"],
  ) {
    this.ai = parseAI((restoredFrames?.at(-1)?.limits ?? limits).ai);
    this.game = new Game(mode, limits, pool, size, board, cast, seats);
    if (restoredFrames?.length) {
      this.frames = structuredClone(restoredFrames);
      this.game.s = structuredClone(this.frames[this.frames.length - 1]);
      const state = this.game.s;
      const task = this.game.task();
      if (task && !state.result) {
        // Applying any action emits a strategy event. Matching this event offset
        // therefore identifies a validated response that has not been applied.
        const current = state.audits.filter(a => a.atEvent === state.events.length);
        if (task.kind === "vote" || task.kind === "sheriffVote") {
          const batch = state.tasks.flatMap(t => {
            const action = current.find(a => a.kind === t.kind && a.playerId === t.playerId && a.response)?.response;
            if (!action) return [];
            this.game.validate(action, t);
            return [{ playerId: t.playerId, kind: t.kind, action }];
          });
          if (batch.length === state.tasks.length) this.pendingBallot = batch;
        } else {
          const saved = current.find(a => a.kind === task.kind && a.playerId === task.playerId && a.response);
          if (saved?.response) {
            this.game.validate(saved.response, task);
            this.pending = saved.response;
          }
        }
        const failed = failedSeats(state);
        const failure = current.reverse().find(a => failed.has(a.playerId) && a.error && !a.response);
        if (failure) this.error = failure.error!;
      }
    } else {
      const notes = memories?.(this.game.s);
      if (notes && Object.keys(notes).length) this.game.s.openingMemories = notes;
      this.commit();
    }
  }
  // Completed requests are append-only. Snapshot each packet once, separately
  // from live state, rather than cloning every preceding prompt on every turn.
  private readonly savedAudits = new WeakMap<Audit, Audit>();
  commit() {
    const { audits, ...rest } = this.game.s;
    const saved = audits.map(audit => {
      let copy = this.savedAudits.get(audit);
      if (!copy) {
        copy = structuredClone(audit);
        this.savedAudits.set(audit, copy);
      }
      return copy;
    });
    this.frames.push({ ...structuredClone(rest), audits: saved });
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
      pending: !!this.pending || !!this.pendingBallot,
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
      ...(cursor === undefined && this.show && {stageCue:this.show.id}),
      speechDraft: cursor === undefined ? this.speechDraft(god) : null,
    };
  }
  // Never persist presentation state or wait indefinitely for a browser.
  private show?: { id: number; finish: () => void };
  finishShow(id: unknown) {
    if (this.show && this.show.id === id) this.show.finish();
  }
  private playEvents(before: number) {
    if (this.closed || this.hold || !this.pace.scenes || this.pace.scenes === "off") return;
    const s = this.game.s;
    const list = stageScenes(s.events.slice(before), s.players.length);
    if (!list.length) return;
    const timeout = list.reduce((total, scene) => total + shotDuration(scene, this.pace.scenes === "simple", true, s.sheriff), 1800);
    return new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        this.show = undefined;
        resolve();
      };
      const timer = setTimeout(finish, timeout);
      this.show = { id:list[0].id, finish };
      this.onDraftChange();
    });
  }
  pause() {
    this.host.stop();
    this.humanWait?.abort();
    if(this.draft?.audio) {
      this.draft.audio.paused=true;
      this.onDraftChange();
    }
    this.voiceWait?.finish();
    this.show?.finish();
    this.clock?.stop();
    this.clock = undefined;
    this.hold = true;
    this.running = false;
    this.resumeAfterFlight = false;
    this.persist(this);
  }
  close() {
    this.closed = true;
    this.pause();
    this.ahead=undefined;
    this.abort.abort();
    this.clearDraft();
  }
  async step() {
    if (this.inFlight || this.stepping || this.running)
      throw new Error("请先暂停并等待当前请求完成");
    this.show?.finish();
    const before = this.game.s.events.length;
    this.stepping = true;
    this.hold = false;
    this.error = null;
    try {
      await this.advance();
      void this.playEvents(before);
    } finally {
      this.stepping = false;
      this.persist(this);
    }
  }
  run() {
    if (this.closed || this.game.s.result || this.running) return;
    this.error = null;
    this.hold = false;
    this.show?.finish();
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
        const before = this.game.s.events.length;
        const night = this.game.s.stage === "night";
        if (night && this.pace.nightHost && !this.pace.fastNight) {
          const state = this.game.s;
          const track = {
            round: state.round, size: state.players.length, board: state.board ?? "standard",
            details: this.pace.nightDetails ? () => this.game.s : undefined,
            synthesize: this.pace.voice && this.narrate
              ? (text: string) => this.narrate!("narrator", text) : undefined,
          };
          this.host.start(track);
          if (!this.game.task()) await this.host.dawn(track);
          else await this.host.beforeAction(track);
          if (!this.running || this.closed) break;
        }
        await this.advance();
        if (this.running) await this.playEvents(before);
        // Reading time is separate from the delay between actions.
        const last = this.game.s.events.at(-1)?.type;
        if (this.running && this.game.s.events.length > before &&
            (last === "speech" || last === "lastWords" || (last === "wolfDiscuss" && this.draft?.eventId))) {
          const start = performance.now();
          while (this.running && !this.closed) {
            const hold = this.draft?.audio && this.pace.pipeline ? Math.min(500,this.pace.holdMs) : this.pace.holdMs;
            const left = hold - (performance.now() - start);
            if (left <= 0) break;
            await new Promise(r => setTimeout(r, Math.min(100, left)));
          }
          if (this.running) this.clearDraft();
        }
        if (this.running) await new Promise((r) => setTimeout(r, night && this.pace.fastNight ? 0 : this.pace.actionMs));
      }
    } finally {
      if (this.game.s.result) this.running = false;
      this.host.stop();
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
  private prepareRequest(audit: Audit, agent?: AgentSpec, correction?: string, retryLimit?: number) {
    if (this.game.s.mode !== "model") return true;
    const prepared = prepareContext(audit.packet, agent?.contextWindow,
      p => estimateTokens(messages(p, correction, this.ai)), retryLimit);
    audit.packet = prepared.packet;
    audit.context = prepared.context;
    if (!prepared.context.blocked) return true;
    audit.error = this.error = "模型上下文配置不足以容纳必要事实，已暂停，请换用更大窗口的模型";
    this.game.s.audits.push(audit);
    this.running = false;
    return false;
  }

  // 放逐票和警长票同时请求。全部合法后才入账，避免桌上逐个点亮座位。
  private async advanceBallot(tasks: Task[]) {
    this.inFlight = true;
    this.persist(this);
    try {
      // 收齐前不产生游戏事件。当前事件位置和投票类型共同标识这一批，
      // 因而暂停、重试或从存档恢复时都能复用已校验的响应，不会跨轮或跨平票复用。
      const { events, audits } = this.game.s;
      const saved = new Map<string, Action>();
      for (const audit of audits) {
        if (audit.atEvent === events.length && audit.kind === tasks[0].kind && audit.response)
          saved.set(audit.playerId, audit.response);
      }
      const results = await Promise.all(tasks.map(async task => {
        const existing = saved.get(task.playerId);
        if (existing) return existing;
        const action = await this.solicit(task);
        // Keep partial votes on disk without advancing the public replay cursor.
        if (!this.closed && action) {
          // persist() serializes synchronously. Do not mutate a previous replay frame.
          this.frames.push(this.game.s);
          try { this.persist(this); }
          finally { this.frames.pop(); }
        }
        return action;
      }));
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
          (!a.agentId || a.agentId === packet.player.agentId) &&
          a.error &&
          !a.response,
      )
      .map((a) => a.error!);
    let retryLimit: number | undefined;
    const errors = [...new Set(previousErrors.filter(error => !error.startsWith("模型上下文")))].slice(-5);
    let correction: string | undefined = errors.length ? errors.join("；") : undefined;
    for (let attempt = 0; attempt <= this.ai.retries; attempt++) {
      if (this.closed) return null;
      if (!this.running && !this.stepping && attempt > 0) return null;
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
      const audit: Audit = {
        modelId: s.mode === "model" ? modelId : undefined,
        agentId: agent?.id,
        atEvent: s.events.length,
        playerId: task.playerId,
        kind: task.kind,
        packet: structuredClone(packet),
        elapsedMs: 0,
      };

      if (!this.prepareRequest(audit, agent, correction, retryLimit)) return null;
      s.usage.calls++;
      per.calls++;
      const started = Date.now();
      let action: unknown;
      let outputError: string | undefined;
      try {
        const reply = await (
          this.provider ?? (s.mode === "demo" ? demoProvider : modelProvider)
        )(audit.packet, this.abort.signal, correction, agent, undefined, this.ai, audit.context?.reserved);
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
        s.usage.costAvailable = s.mode === "model" && c.priced && s.players.every(p => p.agent?.id === "env-model" || !p.agent?.modelId);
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
        if (e instanceof ContextOverflow && audit.context && retryLimit === undefined && attempt < this.ai.retries) {
          retryLimit = audit.context.estimated;
          continue;
        }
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
        checkAwareness(audit,action as Action);
      } catch (e) {
        const reason = e instanceof Error ? e.message : "行动格式不合法";
        if (!errors.includes(reason)) errors.push(reason);
        if (errors.length > 5) errors.shift();
        correction = errors.join("；");
        audit.error = reason;
        per.failures++;
        s.audits.push(audit);
        s.usage.failures++;
        if (attempt === this.ai.retries) {
          this.error = `连续 ${attempt + 1} 次非法输出：${correction}`;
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
    if (this.draft?.eventId) this.clearDraft();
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
      this.inFlight = true;
      try { await this.present(g.task()!, a); }
      finally { this.inFlight = false; }
      return;
    }
    if (this.pendingBallot?.length) {
      const batch = this.pendingBallot;
      this.pendingBallot = null;
      this.applyBallot(batch);
      this.commit();
      return;
    }
    const current=g.task()!;
    const human=this.humans.get(current.playerId);
    if(human&&(current.kind==="speak"||current.kind==="lastWords")){
      this.ahead=undefined;
      return this.receiveHuman(current,human);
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
      a.playerId === task.playerId && a.kind === task.kind && (!a.agentId || a.agentId === packet.player.agentId) && a.error && !a.response)
      .map(a => a.error!);
    let retryLimit: number | undefined;
    const errors = [...new Set(previousErrors.filter(error => !error.startsWith("模型上下文")))].slice(-5);
    let correction: string | undefined = errors.length ? errors.join("；") : undefined;
    try {
      for (let attempt = 0; attempt <= this.ai.retries; attempt++) {
        if (this.closed) return;
        if (!this.running && !this.stepping && attempt > 0) return;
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
        const audit: Audit = {
          modelId: s.mode === "model" ? modelId : undefined,
          agentId: agent?.id,
          atEvent: s.events.length,
          playerId: task.playerId,
          kind: task.kind,
          packet: structuredClone(packet),
          elapsedMs: 0,
        };

        if (!this.prepareRequest(audit, agent, correction, retryLimit)) {
          this.commit();
          return;
        }
        s.usage.calls++;
        per.calls++;
        this.clearDraft();
        const draftSequence = ++this.draftSequence;
        const caption = ["speak", "lastWords", "wolfDiscuss"].includes(task.kind)
          ? this.startCaption(task, draftSequence, "", packet.emotion) : undefined;
        const ahead=this.ahead;
        this.ahead=undefined;
        const reuse=ahead && !correction && ahead.key===JSON.stringify([audit.packet,agent,audit.context?.reserved]) ? ahead : undefined;
        if(this.pace.pipeline && (task.kind==="speak"||task.kind==="lastWords")){
          this.draft={playerId:task.playerId,kind:task.kind,attempt:draftSequence,text:"",waiting:"thinking"};
          this.onDraftChange();
        }
        const started = reuse?.started??Date.now();
        let action: unknown;
        let outputError: string | undefined;
        try {
          const prefetched=reuse ? await reuse.result : undefined;
          if(prefetched && "error" in prefetched)throw prefetched.error;
          const reply = prefetched?prefetched.reply:await (
            this.provider ?? (s.mode === "demo" ? demoProvider : modelProvider)
          )(audit.packet, this.abort.signal, correction, agent, text => {
            if (this.closed || draftSequence !== this.draftSequence || this.hold) return;
            if (this.spoken(task)) return;
            caption?.update([...text].slice(0, MAX_SPEECH_CHARS).join(""));
          }, this.ai, audit.context?.reserved);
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
          s.usage.costAvailable = s.mode === "model" && c.priced && s.players.every(p => p.agent?.id === "env-model" || !p.agent?.modelId);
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
          if (e instanceof ContextOverflow && audit.context && retryLimit === undefined && attempt < this.ai.retries) {
            retryLimit = audit.context.estimated;
            continue;
          }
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
          checkAwareness(audit,action as Action);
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
          if (attempt === this.ai.retries) {
            this.error = `连续 ${attempt + 1} 次非法输出：${correction}`;
            this.running = false;
            return;
          }
          continue;
        }
        audit.response = action as Action;
        s.audits.push(audit);
        if (caption && (this.captionSpeed(task) || this.spoken(task)) && !this.hold) {
          // Save the validated reply before waiting for the viewer. Restoring it
          // must not charge another request or reveal a duplicate replay frame.
          this.frames.push(s);
          try { this.persist(this); }
          finally { this.frames.pop(); }
        }
        await this.present(task, action as Action);
        return;
      }
    } finally {
      this.draftSequence++;
      if (!this.draft?.eventId && !(this.pending && (this.captionSpeed(task) || this.draft?.audio))) this.clearDraft();
      this.inFlight = false;
      this.persist(this);
      if (this.resumeAfterFlight && this.running && !this.pumpActive) {
        this.resumeAfterFlight = false;
        void this.pump();
      }
    }
  }
}
