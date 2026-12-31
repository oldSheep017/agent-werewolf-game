import { budgetSummary } from "./request-budget";
import { DEFAULT_WIN_RULE, isWinRule, isWolf, judgeVictory, victoryText, type WinRule } from "../shared/victory";
import { residents } from "../shared/residents";
import { legacyResidents } from "./legacy-residents";
import { speechIndex } from "./public-record";
import { publicTurn } from "./awareness";
import type { AISettings } from "../shared/ai-settings";
import { checkSeats, resizeSeats, type SeatChoice } from "../shared/lineup";
import { seatEmotion } from "./werewolf-emotion";
import type { Emotion } from "./character-engine/emotion";
import { validPlan, type WolfPlan } from "./wolf-plan";
import { publicExchange } from "./character-engine/exchange";
import { goodRead } from "./good-read";
import { coordination } from "./coordination";
import { initialSoul, soulReference } from "./souls";
import { memorySource, packetCognition, publicDeclarations, seatReview, type Source } from "./cognition";
import { randomInt, randomUUID } from "node:crypto";
import { DEMO_AGENTS, BRANDS, type AgentSpec } from "../shared/agents";
import {
  ROLE_NAMES, SIZES, rolesFor, rosterFor, WOLF_KING_RULE, GUARD_WITCH_RULE, FOOL_RULE, hunterRule,
  type Role, type GameSize, type Board,
} from "../shared/boards";
export { ROLE_NAMES, SIZES, BOARDS, rolesFor, type Role, type GameSize, type Board } from "../shared/boards";

export const MAX_SPEECH_CHARS = 500;
export const MAX_MONOLOGUE_CHARS = 48;
export type Mode = "demo" | "model";
export type Kind = import("../shared/action-admission").ActionKind;
export type Stage = "ready" | "night" | "day" | "tie" | "finished";

export const CAST = residents.map(({ id, name, color, tag, style }) => ({ id, name, color, tag, style }));
// 模型从本局信息包获取身份配置，规则面板另列全部可选板型。
const SHERIFF_RULE = [
  "警长竞选",
  "十二人局首日白天开始前进行警长竞选：每位存活玩家表态是否上警，上警者依次发表警上发言，随后表态是否退水；仅一人坚持竞选时直接当选，多人坚持时由非候选玩家投票。无人参选、全员退水、无人得票或最高票平票时无警长。警长的放逐票计 1.5 票，并决定之后每轮发言从警左或警右开始。警长死亡或被放逐后移交或撕毁警徽：新警长1.5票并重选方向。",
];
const WOLF_KING_SECTION = ["白狼王自爆", WOLF_KING_RULE];
function boardRules(has: (role: Role) => boolean, sheriff: boolean, winRule?: WinRule) {
  return [
    [
      "阵营与胜负",
      "身份由程序随机分配。" + (winRule ? victoryText(winRule) : "对局配置可选择人数优势、屠边或屠城。双方同时全灭判平局，狼人全部出局则好人胜。"),
    ],
    [
      "夜间行动",
      `每名存活狼人简短私密讨论一次，再分别选择一名存活玩家作为袭击目标（默认可选非狼人；也可选择同伴甚至自己，用于自刀战术，但不强制）。票数多的目标直接采用；最高票并列时，程序只在并列目标中等概率抽取，并记录规则裁决；一名狼人存活时直接采用其选择。预言家查验一名其他存活玩家，只得知狼人 / 好人，允许重复查验。${has("guard") ? "守卫每夜守护一名存活玩家（可守护自己），不能连续两夜守护同一人；被守护者当夜可免于狼人袭击。" + GUARD_WITCH_RULE : ""}`,
    ],
    [
      "女巫用药",
      "解药、毒药各一瓶，每晚最多用一种，也可不用药。解药尚在时可知当夜被袭击者，仅首夜可自救。毒药可选任一存活玩家，包括自己；解药不能解除毒药。",
    ],
    [
      "统一结算",
      `夜初存活的玩家均能完成本夜行动，包括当夜被袭击或被毒杀者。${has("guard") ? "守卫只能挡下狼人袭击，不能抵消毒药。" : ""}夜间统一结算并检查胜负；仅公开死亡名单，不公开身份或死因。白天放逐导致出局时先检查胜负，已分胜负则直接结束。若对局继续，由被放逐者在技能${sheriff ? "和警徽" : ""}处理完毕后发表一次公开遗言。${has("hunter") ? hunterRule(has("wolfKing")) : ""}${has("fool") ? FOOL_RULE : ""}夜间死亡没有遗言。没有情侣等扩展机制。`,
    ],
    ...(sheriff ? [SHERIFF_RULE] : []),
    ...(has("wolfKing") ? [WOLF_KING_SECTION] : []),
    [
      "发言与投票",
      `首日从随机起点按座位顺序发言，次日起点顺移一位。${sheriff ? "十二人局有警长时，每轮从警长开始按警长选择的方向（警左或警右）发言。" : ""}每次发言最多 ${MAX_SPEECH_CHARS} 字，策略摘要最多 80 字。有投票权的玩家同时投票，可以弃票，不可自投。公开发言不限制投票目标，所有放逐票收齐后统一公开。全员弃票则无人放逐。`,
    ],
    [
      "平票处理",
      "最高票平票者各补充发言一次，其余存活玩家再投一次，只能投平票候选人或弃票。再次平票、全员弃票或无人有资格投票时，当日不放逐。放逐结束后检查胜负。",
    ],
    [
      "控制与预算",
      "默认最多 8 轮、模型行动请求上限 120 次（含重试和提前推理）。额度不足时暂停，不改判胜负。单次请求默认 45 秒超时，非法输出默认最多重试 2 次，可在全局设置中调整新局参数；接口异常或连续非法输出会暂停，不代替玩家选择。达到轮数上限时中止，已有结算胜负优先。",
    ],
    [
      "视角与记录",
      "普通观战只显示公开事件；上帝视角可看身份、私有情报、夜间行动和策略摘要（模型自述，不代表事实）。死亡玩家停止接收新情报。回放严格按当时事件展示，结束后的身份揭晓不会提前出现。演示模式是规则机器人，不是真实 AI。",
    ],
  ];
}
export function gameRulesFor({ size, board, winRule = DEFAULT_WIN_RULE }: Pick<Packet, "size" | "board" | "winRule">) {
  const roles = rosterFor(size, board).map(r => r.role);
  // 观战、回放与接口预算只面向用户，不占用玩家的发言记忆窗口。
  return boardRules(role => roles.includes(role), size === 12, winRule)
    .filter(([title]) => title !== "控制与预算" && title !== "视角与记录");
}

function describeBoard(size: GameSize, board: Board = "standard") {
  return rosterFor(size, board).map(({ name, count }) => `${name}×${count}`).join("、");
}
export const RULES = [
  ["身份配置", [
    ...SIZES.map((size) => `${size} 人标准局：${describeBoard(size)}。`),
    `12 人白狼王局：${describeBoard(12, "wolfKing")}。`,
  ].join("")],
  ...boardRules(() => true, true),
];

export type Persona = (typeof CAST)[number] & { portrait?: string; soul?: string; quote?: string };
export type Player = Persona & {
  personaId?: string;
  role: Role;
  alive: boolean;
  seat?: number;
  agent?: AgentSpec;
};
export type Task = { kind: Kind; playerId: string; runoff?: boolean; sheriff?: boolean };
export type Assessment = {
  suspects: { playerId: string; reason: string }[];
  trusted: { playerId: string; reason: string }[];
  intent: string;
};
export type Mind = {
  suspects: Assessment["suspects"];
  trusted: Assessment["trusted"];
  intent?: string;
};
export type AssessmentSnapshot = {
  eventId: number;
  round: number;
  stage: Stage;
  playerId: string;
  kind: Kind;
  assessment: Assessment;
};
export type Action = {
  wolfPlan?: WolfPlan;
  type: Kind;
  targetId?: string | null;
  text?: string;
  potion?: "none" | "antidote" | "poison";
  agree?: boolean;
  direction?: "left" | "right";
  strategySummary: string;
  monologue?: string;
  assessment?: Assessment;
};
export type Event = {
  id: number;
  round: number;
  stage: Stage;
  type: string;
  text: string;
  audience: "public" | "god" | string[];
  playerId?: string;
  data?: unknown;
};
export type ModelUsage = {
  calls: number;
  failures: number;
  elapsedMs: number;
  inputTokens: number;
  outputTokens: number;
  unknownUsage: number;
};
export type Usage = {
  byModel?: Record<string, ModelUsage>;
  calls: number;
  failures: number;
  elapsedMs: number;
  inputTokens: number;
  outputTokens: number;
  unknownUsage: number;
  estimatedCost: number;
  costAvailable: boolean;
};
export type Audit = {
  ballotShape?: ReturnType<typeof import("./ballot-repair").ballotShape>;
  origin?: "initial" | "automatic" | "resume";
  transportFailure?: "timeout" | import("./model-transport").TransientKind;
  // Wall time in this dispatch sequence, including retries and backoff.
  actionElapsedMs?: number;
  timing?: import("./model-timeout").RequestTiming;
  styleFeedback?: string;
  tacticsVersion?: "p1" | "p1.1" | "p1.2" | "p1.3" | "p1.4" | "p1.4-r3" | "p0.1.1" | "p0.1.2" | "p0.1.3" | "p0.1.4";
  awareness?: import("../shared/awareness").RuleId;
  context?: import("./context-window").ContextStats;
  modelId?: string;
  agentId?: string;
  atEvent: number;
  playerId: string;
  kind: Kind;
  packet: Packet;
  response?: Action;
  error?: string;
  elapsedMs: number;
  inputTokens?: number;
  outputTokens?: number;
};
type Acquaintance = { name: string; shared: number; recollection?: string };
export type Monologue = {
  emotion?: Emotion;
  eventId: number;
  playerId: string;
  round: number;
  stage: Stage;
  kind: Kind;
  text: string;
};
export type State = {
  modelPlans?: import("../shared/model-level").ModelPlan[];
  openingMemories?: Record<string, Acquaintance[]>;
  id: string;
  createdAt: string;
  nightStartedAt?: string;
  mode: Mode;
  round: number;
  stage: Stage;
  players: Player[];
  events: Event[];
  monologues?: Monologue[];
  tasks: Task[];
  night: {
    victim: string | null;
    wolfVotes: Record<string, string>;
    potion: "none" | "antidote" | "poison";
    poison: string | null;
    guard: string | null;
  };
  potions: { antidote: boolean; poison: boolean };
  votes: Record<string, string | null>;
  candidates: string[];
  runoff: boolean;
  firstSeat: number;
  lastGuard: string | null;
  hunter: { id: string; after: "night" | "day"; lastWords?: boolean } | null;
  fool: string | null;
  sheriff: string | null;
  sheriffStage: "signup" | "speak" | "withdraw" | "vote" | null;
  sheriffSignups: string[];
  sheriffWithdrawn: string[];
  sheriffVotes: Record<string, string | null>;
  sheriffCandidates: string[];
  sheriffDirection: "left" | "right" | null;
  /** 离席警长待移交的警徽；after 记录移交/撕毁结算后的去向。旧存档缺省视为 null。 */
  badge?:
    | { from: string; after: "speeches" | "night" }
    | { from: string; after: "lastWords"; lastWordsId: string }
    | null;
  result: null | "good" | "wolves" | "draw" | "aborted";
  /** 缺省视为标准板，兼容没有该字段的旧存档。 */
  board?: Board;
  limits: { rounds: number; calls: number; ai?: AISettings; winRule?: WinRule };
  usage: Usage;
  requestBudget?: import("./request-budget").BudgetLedger;
  audits: Audit[];
};
type ClaimIndex<T> = T extends unknown ? Omit<T, "quote"> : never;
export type Packet = {
  focus?: import("../shared/model-level").Focus[];
  turn?: ReturnType<typeof publicTurn>;
  speechIndex?: ReturnType<typeof speechIndex>;
  history?: { claims: ClaimIndex<import("./cognition").Declaration>[] };
  emotion?: Emotion;
  acquaintances?: Acquaintance[];
  player: {
    id: string;
    name: string;
    role: Role;
    style: string;
    soulVersion?: string;
    personality?: string;
    quote?: string;
    agentId?: string;
    modelId?: string;
  };
  teammates?: { id: string; name: string }[];
  size: number;
  winRule?: WinRule;
  board?: Board;
  composition: string;
  absent: string;
  round: number;
  stage: Stage;
  roster: { id: string; name: string; alive: boolean }[];
  memory: (Event & { source?: Source })[];
  // 老存档、外部探针可能只提供原始事件。
  exchange?: ReturnType<typeof publicExchange>;
  goodRead?: ReturnType<typeof goodRead>;
  coordination?: ReturnType<typeof coordination>;
  cognition?: ReturnType<typeof packetCognition>;
  // 只属于该玩家的当前心思。第一拍为 null，之后是他上一拍交回的 assessment。
  // 投票请求不带上一拍的 intent，避免模型抄旧票口。
  mind: Mind | null;
  task: {
    type: Kind;
    legalTargets: string[];
    allowAbstain: boolean;
    potions?: {
      antidote: boolean;
      poison: boolean;
      victim: string | null;
      canSave: boolean;
    };
  };
};
// The referee and offline replay need only this allowlist, never the prompt or memories.
export type ValidationPacket = {
  player: Pick<Packet["player"], "id" | "role">;
  roster: Pick<Packet["roster"][number], "id" | "alive">[];
  task: Packet["task"];
};
const alive = (s: State) => s.players.filter((p) => p.alive);
// 从该玩家自己的私有快照里取最近一份，克隆后放入下一拍请求。
function voteMind(mind: Assessment | null): Packet["mind"] {
  if (!mind || (!mind.suspects.length && !mind.trusted.length)) return null;
  return { suspects: mind.suspects, trusted: mind.trusted };
}
function currentMind(s: State, playerId: string): Assessment | null {
  for (let i = s.events.length - 1; i >= 0; i--) {
    const event = s.events[i];
    if (event.type !== "assessment" || event.playerId !== playerId) continue;
    const data = event.data as { assessment?: Assessment } | undefined;
    return data?.assessment ? structuredClone(data.assessment) : null;
  }
  return null;
}
export function visible(e: Event, id: string) {
  return (
    e.audience === "public" ||
    (Array.isArray(e.audience) && e.audience.includes(id))
  );
}
function shuffle<T>(items: readonly T[], draw: (limit: number) => number): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
export class Game {
  s: State;
  constructor(
    mode: Mode = "demo",
    limits: State["limits"] = { rounds: 8, calls: 120 },
    pool: readonly AgentSpec[] = DEMO_AGENTS,
    size: GameSize = 6,
    board: Board = "standard",
    cast: readonly Persona[] = CAST,
    seats: SeatChoice[] = resizeSeats([], size),
    private readonly draw: (limit: number) => number = randomInt,
  ) {
    if (limits.winRule !== undefined && !isWinRule(limits.winRule)) throw new Error("不支持的胜负规则");
    if (!SIZES.includes(size)) throw new Error("仅支持六人、九人、十二人局");
    if (board === "wolfKing" && size !== 12) throw new Error("白狼王板子仅支持十二人局");
    if (!pool.length) throw new Error("请先启用至少一个模型");
    if (
      (mode === "demo" && pool.length < size) ||
      new Set(pool.map((a) => a.id)).size !== pool.length ||
      pool.some((a) => !(a.brand in BRANDS))
    )
      throw new Error(`Agent 池配置无效，请检查标识和头像`);
    if (
      mode === "model" &&
      pool !== DEMO_AGENTS &&
      (pool.some((a) => !a.modelId) ||
        new Set(pool.map((a) => a.modelId)).size !== pool.length)
    )
      throw new Error("真实模型池必须具有不同模型 ID");
    checkSeats(seats, size, mode === "demo");
    const people = new Map(cast.map(p => [p.id, p]));
    if (cast.length < size || people.size !== cast.length) throw new Error("人物数量不足或编号重复");
    const locked = new Set(seats.map(s => s.person).filter(Boolean));
    const free = shuffle(cast.filter(p => !locked.has(p.id)), draw);
    const personas = seats.map((seat, i) => {
      const person = seat.person ? people.get(seat.person) : free.pop();
      if (!person) throw new Error(`第 ${i + 1} 席的人物不存在，请重新配置`);
      return person;
    });

    // Count manual picks first. Random seats draw from the least used models.
    const counts = new Map(pool.map(a => [a, 0]));
    const picked = seats.map((seat, i) => {
      if (!seat.model) return undefined;
      const agent = pool.find(a => a.modelId === seat.model);
      if (!agent) throw new Error(`第 ${i + 1} 席的模型未启用，请重新配置`);
      counts.set(agent, counts.get(agent)! + 1);
      return agent;
    });
    for (const i of shuffle(seats.map((_, i) => i).filter(i => !picked[i]), draw)) {
      const min = Math.min(...counts.values());
      const candidates = pool.filter(a => counts.get(a) === min);
      const agent = candidates[draw(candidates.length)];
      picked[i] = agent;
      counts.set(agent, min + 1);
    }
    const roles = shuffle(rolesFor(size, board), draw);
    this.s = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      mode,
      board,
      round: 0,
      stage: "ready",
      players: personas.map((p, i) => ({
        personaId: p.id,
        soul: p.soul ?? initialSoul(p.id), quote: p.quote,
        name: p.name, tag: p.tag, color: p.color, style: p.style, portrait: p.portrait,
        id: `p${i + 1}`,
        seat: i + 1,
        agent: { ...picked[i]! },
        role: roles[i],
        alive: true,
      })),
      events: [],
      tasks: [],
      night: {
        victim: null,
        wolfVotes: {},
        potion: "none",
        poison: null,
        guard: null,
      },
      potions: { antidote: true, poison: true },
      votes: {},
      candidates: [],
      runoff: false,
      firstSeat: draw(size),
      lastGuard: null,
      hunter: null,
      fool: null,
      sheriff: null,
      sheriffStage: null,
      sheriffSignups: [],
      sheriffWithdrawn: [],
      sheriffVotes: {},
      sheriffCandidates: [],
      sheriffDirection: null,
      badge: null,
      result: null,
      limits,
      usage: {
        byModel: {},
        calls: 0,
        failures: 0,
        elapsedMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        unknownUsage: 0,
        estimatedCost: 0,
        costAvailable: false,
      },
      audits: [],
    };
    this.add("welcome", `${size} 位玩家已入席。阅读规则后，揭开这一夜的序幕。`);
  }
  name(id: string | null) {
    const player = this.s.players.find((p) => p.id === id);
    return player ? displayName(player) : "无人";
  }
  add(
    type: string,
    text: string,
    audience: Event["audience"] = "public",
    playerId?: string,
    data?: unknown,
  ) {
    this.s.events.push({
      id: this.s.events.length,
      round: this.s.round,
      stage: this.s.stage,
      type,
      text,
      audience,
      playerId,
      data,
    });
  }
  begin() {
    if (this.s.stage === "ready") this.night();
  }
  night() {
    const s = this.s;
    s.round++;
    s.stage = "night";
    s.nightStartedAt = new Date().toISOString();
    s.votes = {};
    s.candidates = [];
    s.runoff = false;
    s.night = {
      victim: null,
      wolfVotes: {},
      potion: "none",
      poison: null,
      guard: null,
    };
    this.add("night", `第 ${s.round} 夜，天黑请闭眼。`);
    const wolves = alive(s).filter((p) => isWolf(p.role));
    s.tasks = [
      ...wolves.map((p) => ({ kind: "wolfDiscuss" as Kind, playerId: p.id })),
      ...wolves.map((p) => ({ kind: "wolfVote" as Kind, playerId: p.id })),
      ...alive(s)
        .filter((p) => p.role === "witch")
        .map((p) => ({ kind: "potion" as Kind, playerId: p.id })),
      ...alive(s)
        .filter((p) => p.role === "seer")
        .map((p) => ({ kind: "inspect" as Kind, playerId: p.id })),
      ...alive(s)
        .filter((p) => p.role === "guard")
        .map((p) => ({ kind: "guard" as Kind, playerId: p.id })),
    ];
  }
  checkWin() {
    const result = judgeVictory(this.s.players, this.s.limits.winRule);
    if (result) this.finish(result);
    return !!this.s.result;
  }
  finish(result: NonNullable<State["result"]>) {
    const s = this.s;
    s.result = result;
    s.stage = "finished";
    s.tasks = [];
    this.add(
      "result",
      {
        good: "好人阵营获胜",
        wolves: "狼人阵营获胜",
        draw: "双方同时全灭，本局平局",
        aborted: "对局中止：已达到轮数上限",
      }[result],
    );
    this.add(
      "reveal",
      "终幕揭晓：" +
        s.players.map((p) => `${p.name} · ${ROLE_NAMES[p.role]}`).join("，"),
    );
  }
  task() {
    return this.s.tasks[0] ?? null;
  }
  packet(task: Task = this.task()!): Packet {
    if (!task) throw new Error("当前没有玩家行动");
    const s = this.s,
      p = s.players.find((p) => p.id === task.playerId)!;
    if (
      !p?.alive &&
      task.kind !== "hunterShoot" &&
      task.kind !== "lastWords" &&
      task.kind !== "badgeHandover"
    )
      throw new Error("死亡玩家不能获得新请求");
    let targets = alive(s)
      .filter((x) => x.id !== p.id)
      .map((x) => x.id);
    // 允许狼人自刀：可袭击任意存活玩家，包括同伴甚至自己（用于自刀战术）。
    if (task.kind === "wolfVote") targets = alive(s).map((x) => x.id);
    if (task.kind === "potion" || task.kind === "hunterShoot")
      targets = alive(s).map((x) => x.id);
    if (task.kind === "wolfBomb")
      targets = alive(s)
        .filter((x) => x.id !== p.id)
        .map((x) => x.id);
    if (task.kind === "guard") {
      targets = alive(s)
        .map((x) => x.id)
        .filter((id) => id !== s.lastGuard);
      if (!targets.length) targets = alive(s).map((x) => x.id);
    }
    if (task.kind === "vote" && task.runoff)
      targets = s.candidates.filter((id) => id !== p.id);
    if (task.kind === "sheriffVote")
      targets = s.sheriffCandidates.filter((id) => id !== p.id);
    const abstain =
      task.kind === "vote" ||
      task.kind === "sheriffVote" ||
      task.kind === "wolfBomb" ||
      task.kind === "badgeHandover";
    if (
      task.kind === "speak" ||
      task.kind === "lastWords" ||
      task.kind === "wolfDiscuss" ||
      task.kind === "sheriffSignup" ||
      task.kind === "sheriffWithdraw" ||
      task.kind === "sheriffDirection"
    )
      targets = [];
    const counts = new Map<Role, number>();
    for (const x of s.players)
      counts.set(x.role, (counts.get(x.role) ?? 0) + 1);
    const composition = (Object.keys(ROLE_NAMES) as Role[])
      .filter((r) => counts.has(r))
      .map((r) => `${ROLE_NAMES[r]}×${counts.get(r)}`)
      .join("、");
    const absent = (Object.keys(ROLE_NAMES) as Role[])
      .filter((r) => !counts.has(r))
      .map((r) => ROLE_NAMES[r])
      .join("、");
    const packet: Packet = {
      player: {
        id: p.id,
        name: displayName(p),
        role: p.role,
        style: p.style,
        ...soulReference(p.personaId, p.soul),
        ...((task.kind === "speak" || task.kind === "lastWords") && p.quote ? { quote: p.quote } : {}),
        agentId: p.agent?.id,
        modelId: p.agent?.modelId ?? undefined,
      },
      size: s.players.length,
      board: s.board ?? "standard",
      winRule: s.limits.winRule ?? DEFAULT_WIN_RULE,
      composition,
      absent,
      round: s.round,
      stage: s.stage,
      roster: s.players.map((x) => ({ id: x.id, name: displayName(x), alive: x.alive })),
      memory: s.events
        // 旧存档的自动认狼标记仅保留在回放中，玩家只收到原始发言。
        .filter((e) => e.type !== "exposure" && visible(e, p.id))
        .map((e) => {
          const copy = { ...structuredClone(e), source: memorySource(e) };
          if (task.kind !== "vote" && task.kind !== "sheriffVote") return copy;
          const data = copy.data as { assessment?: Assessment } | undefined;
          if (copy.type === "assessment" && data?.assessment)
            delete (data.assessment as { intent?: string }).intent;
          return copy;
        }),
      mind:
        task.kind === "vote" || task.kind === "sheriffVote"
          ? voteMind(currentMind(s, p.id))
          : currentMind(s, p.id),
      task: {
        type: task.kind,
        legalTargets: targets,
        allowAbstain: abstain,
      },
    };
    const focus = s.mode === "model" && s.modelPlans?.find(plan => plan.model === p.agent?.modelId)?.focus;
    if (Array.isArray(focus) && focus.length) packet.focus = focus;
    if (p.personaId && (task.kind === "speak" || task.kind === "lastWords")) {
      const notes = s.openingMemories?.[p.personaId];
      if (notes?.length) packet.acquaintances = structuredClone(notes);
    }
    packet.cognition = packetCognition(packet.player, packet.memory, packet.roster, packet.board);
    if (isWolf(p.role))
      packet.teammates = s.players
        .filter((x) => isWolf(x.role) && x.id !== p.id)
        .map((x) => ({ id: x.id, name: displayName(x) }));
    if (["speak","vote","lastWords","sheriffVote"].includes(task.kind)) packet.turn=publicTurn(s,task);
    if (packet.turn) packet.speechIndex = speechIndex(packet);
    const exchange = publicExchange(packet);
    if (exchange) packet.exchange = exchange;
    const context = coordination(packet);
    if (context) packet.coordination = context;
    const read = goodRead(packet);
    if (read) packet.goodRead = read;
    packet.emotion = seatEmotion(packet);
    if (task.kind === "potion")
      packet.task.potions = {
        ...s.potions,
        victim: s.potions.antidote ? s.night.victim : null,
        canSave:
          s.potions.antidote &&
          !!s.night.victim &&
          (s.night.victim !== p.id || s.round === 1),
      };
    return packet;
  }
  validate(action: unknown, task: Task = this.task()!): Packet {
    return Game.validatePacket(action, this.packet(task));
  }
  // Historical audits contain the exact task and legal targets seen at decision time.
  static validatePacket<P extends ValidationPacket>(action: unknown, p: P): P {
    if (!action || typeof action !== "object" || Array.isArray(action))
      throw new Error("行动必须是 JSON 对象");
    const a = action as Action, task = {kind:p.task.type};
    const allowed = ["type", "targetId", "text", "potion", "agree", "direction", "strategySummary", "assessment", "monologue"];
    if (task.kind==="wolfDiscuss" && isWolf(p.player.role)) {
      allowed.push("wolfPlan");
      if (a.wolfPlan!==undefined && !validPlan(a.wolfPlan,new Set(p.roster.filter(x=>x.alive).map(x=>x.id)),p.player.id))
        throw new Error("wolfPlan 只含 duty（lead/support/hide/distance）和可选的 attack、push。目标须在场，push 不能指向自己。");
    }
    const extra = Object.keys(a).filter((k) => !allowed.includes(k));
    if (extra.length) {
      const fields =
        task.kind === "speak" || task.kind === "lastWords" || task.kind === "wolfDiscuss"
          ? "type、text、strategySummary"
          : task.kind === "potion"
            ? "type、potion、targetId、strategySummary"
            : task.kind === "sheriffSignup" || task.kind === "sheriffWithdraw"
              ? "type、agree、strategySummary"
              : task.kind === "sheriffDirection"
                ? "type、direction、strategySummary"
                : "type、targetId、strategySummary";
      throw new Error(
        `${extra.includes("intent") ? "intent 属于 assessment 内部字段，不能放在顶层；" : ""}未允许字段：${extra
          .slice(0, 5)
          .map((k) => k.slice(0, 24))
          .join(
            "、",
          )}。本次只允许 ${fields}、assessment 和 monologue（可省略），返回行动值，不要返回 schema 或包装对象`,
      );
    }
    if (a.type !== task.kind) throw new Error("行动类型不属于当前阶段");
    if (
      typeof a.strategySummary !== "string" ||
      [...a.strategySummary].length > 80
    )
      throw new Error("策略摘要必须为 0—80 字");
    if (a.assessment !== undefined) {
      const x = a.assessment;
      if (!x || typeof x !== "object" || Array.isArray(x) ||
          Object.keys(x).some(k => !["suspects", "trusted", "intent"].includes(k)))
        throw new Error("assessment 必须是 suspects、trusted、intent 组成的对象");
      if (typeof x.intent !== "string" || !x.intent.trim() || [...x.intent].length > 60)
        throw new Error("assessment.intent 必须为 1—60 字的简短意图");
      for (const field of ["suspects", "trusted"] as const) {
        if (!Array.isArray(x[field]) || x[field].length > 2)
          throw new Error("assessment 的怀疑与信任列表各最多两人，暂无判断时填空数组");
        const ids = new Set<string>();
        for (const item of x[field]) {
          if (!item || typeof item !== "object" || Array.isArray(item) ||
              Object.keys(item).some(k => !["playerId", "reason"].includes(k)) ||
              typeof item.playerId !== "string" || item.playerId === p.player.id ||
              !p.roster.some(r => r.id === item.playerId) || ids.has(item.playerId) ||
              typeof item.reason !== "string" || !item.reason.trim() || [...item.reason].length > 60)
            throw new Error("assessment 的对象必须为其他席位的唯一 playerId 及 1—60 字 reason；可评价已死亡玩家");
          ids.add(item.playerId);
        }
      }
      if (x.suspects.some(i => x.trusted.some(t => t.playerId === i.playerId)))
        throw new Error("同一快照不能同时怀疑并信任同一玩家；未定可不列出");
    }
    if (task.kind === "speak" || task.kind === "lastWords" || task.kind === "wolfDiscuss") {
      if (
        typeof a.text !== "string" ||
        !a.text.trim() ||
        [...a.text].length > MAX_SPEECH_CHARS
      )
        throw new Error(`发言必须为 1—${MAX_SPEECH_CHARS} 字`);
      if (a.targetId !== undefined || a.potion !== undefined)
        throw new Error("发言不能携带技能或投票");
    } else if (
      task.kind === "sheriffSignup" ||
      task.kind === "sheriffWithdraw"
    ) {
      if (typeof a.agree !== "boolean")
        throw new Error("上警或退水表态必须给出 agree：true 或 false");
      if (
        a.targetId !== undefined ||
        a.potion !== undefined ||
        a.text !== undefined
      )
        throw new Error("上警或退水表态不能携带目标、技能或发言");
    } else if (task.kind === "sheriffDirection") {
      if (a.direction !== "left" && a.direction !== "right")
        throw new Error(
          "警长必须选择发言方向：direction 为 left（警左）或 right（警右）",
        );
      if (
        a.targetId !== undefined ||
        a.potion !== undefined ||
        a.text !== undefined
      )
        throw new Error("发言方向选择不能携带目标、技能或发言");
    } else {
      if (a.text !== undefined) throw new Error("技能或投票不能携带公开发言");
      if (task.kind === "potion") {
        const pot = p.task.potions!;
        if (!["none", "antidote", "poison"].includes(a.potion!))
          throw new Error("必须选择不用药、解药或毒药");
        if (a.potion === "none") {
          if (a.targetId !== null) throw new Error("不用药时目标必须为 null");
        }
        if (
          a.potion === "antidote" &&
          (!pot.canSave || a.targetId !== pot.victim)
        )
          throw new Error("不能使用解药或目标非法");
        if (
          a.potion === "poison" &&
          (!pot.poison || !p.task.legalTargets.includes(a.targetId!))
        )
          throw new Error("毒药目标或余量非法");
      } else {
        if (a.potion !== undefined) throw new Error("此阶段不能用药");
        if (
          ((task.kind === "vote" || task.kind === "sheriffVote") && a.targetId === p.player.id) ||
          (!(a.targetId === null && p.task.allowAbstain) &&
          !p.task.legalTargets.includes(a.targetId!))
        )
          throw new Error(
            `目标非法：targetId收到${typeof a.targetId === "string" ? JSON.stringify(a.targetId).slice(0, 60) : typeof a.targetId}。只允许实际座位ID ${JSON.stringify([...p.task.legalTargets, ...(p.task.allowAbstain ? [null] : [])])}；不可填写名字、enum或对象`,
          );
      }
    }
    return p;
  }
  afterSpeech(action:Action):Game {
    if(action.type!=="speak"||this.task()?.kind!=="speak"||this.s.tasks[1]?.kind!=="speak")
      throw Error("仅允许预览连续发言");
    const preview:Game=Object.create(Game.prototype);
    preview.s=structuredClone({...this.s,audits:[]});
    preview.apply(action);
    return preview;
  }
  apply(a: Action) {
    const s = this.s,
      t = this.task();
    if (!t) throw new Error("当前没有待执行行动");
    const { emotion } = this.validate(a, t);
    const p = s.players.find((x) => x.id === t.playerId)!;
    this.add("strategy", a.strategySummary, [p.id], p.id, { kind: t.kind });
    if (a.assessment) this.add("assessment", "局势判断快照（模型自述）", [p.id], p.id,
      { kind: t.kind, assessment: structuredClone(a.assessment) });
    switch (t.kind) {
      case "wolfDiscuss":
        this.add(
          "wolfDiscuss",
          a.text!,
          s.players
            .filter((x) => x.alive && isWolf(x.role))
            .map((x) => x.id),
          p.id,
          a.wolfPlan ? {wolfPlan:structuredClone(a.wolfPlan)} : undefined,
        );
        break;
      case "wolfVote":
        s.night.wolfVotes[p.id] = a.targetId!;
        this.add(
          "wolfVote",
          `选择袭击 ${this.name(a.targetId!)}`,
          [p.id],
          p.id,
          { targetId: a.targetId },
        );
        break;
      case "inspect": {
        const role = s.players.find((x) => x.id === a.targetId)!.role;
        this.add(
          "inspect",
          `${this.name(a.targetId!)} 的查验结果：${isWolf(role) ? "狼人" : "好人"}`,
          [p.id],
          p.id,
          {
            targetId: a.targetId,
            alignment: isWolf(role) ? "wolf" : "good",
          },
        );
        break;
      }
      case "potion":
        s.night.potion = a.potion!;
        if (a.potion === "antidote") s.potions.antidote = false;
        if (a.potion === "poison") {
          s.potions.poison = false;
          s.night.poison = a.targetId!;
        }
        this.add(
          "potion",
          a.potion === "none"
            ? "本夜不用药"
            : `使用${a.potion === "poison" ? "毒药" : "解药"}：${this.name(a.targetId!)}`,
          [p.id],
          p.id,
          { potion: a.potion, targetId: a.targetId },
        );
        break;
      case "speak":
        this.add("speech", a.text!, "public", p.id, t.sheriff ? { sheriff: true } : undefined);
        break;
      case "lastWords":
        this.add("lastWords", a.text!, "public", p.id);
        break;
      case "vote":
        s.votes[p.id] = a.targetId ?? null;
        this.add(
          "sealedVote",
          `已封存选票：${a.targetId ? this.name(a.targetId) : "弃票"}`,
          [p.id],
          p.id,
          { targetId: a.targetId },
        );
        break;
      case "guard":
        s.night.guard = a.targetId!;
        this.add(
          "guard",
          `守护 ${this.name(a.targetId!)}`,
          [p.id],
          p.id,
          { targetId: a.targetId },
        );
        break;
      case "hunterShoot": {
        const victim = s.players.find((x) => x.id === a.targetId)!;
        victim.alive = false;
        if (s.sheriff === victim.id && s.hunter) {
          s.badge = s.hunter.lastWords
            ? { from: victim.id, after: "lastWords", lastWordsId: s.hunter.id }
            : { from: victim.id, after: "speeches" };
          s.sheriff = null;
        }
        this.add(
          "hunterShoot",
          `${this.name(p.id)} 开枪带走 ${this.name(a.targetId!)}`,
          "public",
          p.id,
          { targetId: a.targetId },
        );
        break;
      }
      case "wolfBomb": {
        if (!a.targetId) {
          this.add("wolfBomb", "本次不自爆。", [p.id], p.id, { declined: true });
          break;
        }
        const victim = s.players.find((x) => x.id === a.targetId)!;
        p.alive = false;
        victim.alive = false;
        const badgeFrom = [p.id, victim.id].find((id) => id === s.sheriff);
        if (badgeFrom) {
          s.badge = { from: badgeFrom, after: "night" };
          s.sheriff = null;
        }
        this.add(
          "wolfBomb",
          `${this.name(p.id)} 自爆出局，带走 ${this.name(a.targetId)}。今日剩余发言和投票取消。`,
          "public",
          p.id,
          { targetId: a.targetId },
        );
        s.tasks = [];
        break;
      }
      case "sheriffSignup":
        if (a.agree) s.sheriffSignups.push(p.id);
        this.add(
          "sheriffSignup",
          `${this.name(p.id)} ${a.agree ? "上警" : "不上警"}。`,
          "public",
          p.id,
          { agree: a.agree },
        );
        break;
      case "sheriffWithdraw":
        if (a.agree) s.sheriffWithdrawn.push(p.id);
        this.add(
          "sheriffWithdraw",
          `${this.name(p.id)} ${a.agree ? "退水，退出竞选" : "坚持竞选"}。`,
          "public",
          p.id,
          { agree: a.agree },
        );
        break;
      case "sheriffVote":
        s.sheriffVotes[p.id] = a.targetId ?? null;
        this.add(
          "sheriffVote",
          `警长票已封存：${a.targetId ? this.name(a.targetId) : "弃票"}`,
          [p.id],
          p.id,
          { targetId: a.targetId },
        );
        break;
      case "sheriffDirection":
        s.sheriffDirection = a.direction!;
        this.add(
          "sheriffDirection",
          `${this.name(p.id)} 决定从${a.direction === "left" ? "警左" : "警右"}开始发言。`,
          "public",
          p.id,
          { direction: a.direction },
        );
        break;
      case "badgeHandover":
        if (a.targetId) {
          s.sheriff = a.targetId;
          s.sheriffDirection = null;
          this.add(
            "badge",
            `${this.name(p.id)} 将警徽移交给 ${this.name(a.targetId)}，${this.name(a.targetId)} 成为新警长，选择发言方向。`,
            "public",
            p.id,
            { from: p.id, to: a.targetId },
          );
        } else {
          this.add(
            "badge",
            `${this.name(p.id)} 撕毁警徽，本局不再有警长。`,
            "public",
            p.id,
            { from: p.id, destroyed: true },
          );
        }
        break;
    }
    // 独白仅随已提交的行动存档。独立于 events，连本人后续的模型请求也不会收到。
    const line = typeof a.monologue === "string" ? a.monologue.trim() : "";
    if (line || (emotion?.intensity && t.kind !== "wolfBomb")) {
      (s.monologues ??= []).push({
        eventId: s.events.at(-1)!.id, playerId: p.id, round: s.round, stage: s.stage, kind: t.kind,
        emotion, text: [...line].slice(0, MAX_MONOLOGUE_CHARS).join(""),
      });
    }
    const bombed = t.kind === "wolfBomb" && !!a.targetId;
    s.tasks.shift();
    if (bombed) {
      if (this.checkWin()) return;
      if (s.badge) {
        this.queueBadge();
        return;
      }
      if (s.round >= s.limits.rounds) this.finish("aborted");
      else this.night();
      return;
    }
    if (t.kind === "badgeHandover") {
      if (s.sheriff) s.tasks = [{ kind: "sheriffDirection", playerId: s.sheriff }];
      else this.resumeAfterBadge();
      return;
    }
    if (t.kind === "lastWords") {
      this.proceedAfterExile();
      return;
    }
    if (t.kind === "sheriffDirection") {
      if (s.badge) this.resumeAfterBadge();
      else s.tasks = this.exileSpeeches();
    }
    if (t.kind === "wolfVote" && !s.tasks.some((x) => x.kind === "wolfVote")) {
      const options = Object.values(s.night.wolfVotes);
      const tally = new Map<string, number>();
      for (const id of options) tally.set(id, (tally.get(id) ?? 0) + 1);
      const max = Math.max(0, ...tally.values());
      const top = [...tally.keys()].filter((id) => tally.get(id) === max);
      s.night.victim = top.length ? top[this.draw(top.length)] : null;
      const tied = top.length > 1;
      const label = !options.length
        ? "狼人共同目标"
        : tied
          ? "狼人最高票平票，程序在并列目标中等概率抽取"
          : max < options.length
            ? "狼人按票数采用多数"
            : "狼人共同目标";
      this.add(
        "wolfChoice",
        `${label}：${this.name(s.night.victim)}`,
        s.players.filter((p) => p.alive && isWolf(p.role)).map((p) => p.id),
        undefined,
        { victim: s.night.victim, options },
      );
    }
    if (t.kind === "hunterShoot" && s.hunter) {
      const next = s.hunter;
      s.hunter = null;
      // 技能结算后先判胜负：分出胜负直接结束，被放逐者的遗言也不再进行。
      if (this.checkWin()) return;
      if (next.lastWords) {
        if (s.badge) {
          this.queueBadge();
          return;
        }
        s.tasks = [{ kind: "lastWords", playerId: next.id }];
        return;
      }
      if (next.after === "night") {
        if (s.round >= s.limits.rounds) this.finish("aborted");
        else this.night();
      } else if (s.badge) {
        this.queueBadge();
      } else if (this.shouldRunSheriff()) {
        this.startSheriff();
      } else {
        s.tasks = this.exileSpeeches();
      }
    }
  }
  // 放逐发言：白狼王仍在场时，每位玩家开口前都可以自爆。警上与平票发言不插入。
  exileSpeeches(): Task[] {
    const king = alive(this.s).find((p) => p.role === "wolfKing");
    const speaks = this.order().map((playerId) => ({ kind: "speak" as Kind, playerId }));
    if (!king) return speaks;
    const bomb = { kind: "wolfBomb" as Kind, playerId: king.id };
    return speaks.flatMap((speak) => [bomb, speak]);
  }
  shouldRunSheriff() {
    const s = this.s;
    return (
      s.players.length === 12 && s.round === 1 && !s.sheriff && !s.sheriffStage
    );
  }
  startSheriff() {
    const s = this.s;
    s.sheriffStage = "signup";
    s.sheriffSignups = [];
    s.sheriffWithdrawn = [];
    s.sheriffVotes = {};
    s.sheriffCandidates = [];
    s.sheriffDirection = null;
    s.tasks = alive(s).map((p) => ({ kind: "sheriffSignup", playerId: p.id }));
    this.add(
      "sheriff",
      "第一夜结束，开始警长竞选：每位存活玩家表态是否上警。",
      "public",
    );
  }
  settleSheriff() {
    const s = this.s;
    if (s.sheriffStage === "signup") {
      if (!s.sheriffSignups.length) {
        this.add("sheriff", "无人上警，本局没有警长。", "public");
        this.endSheriff();
        return;
      }
      s.sheriffStage = "speak";
      const order = this.order();
      s.tasks = order
        .filter((id) => s.sheriffSignups.includes(id))
        .map((playerId) => ({ kind: "speak", playerId, sheriff: true }));
      this.add(
        "sheriff",
        `${s.sheriffSignups.length} 名玩家上警，依次发表警上发言。`,
        "public",
      );
      return;
    }
    if (s.sheriffStage === "speak") {
      s.sheriffStage = "withdraw";
      s.tasks = s.sheriffSignups.map((playerId) => ({
        kind: "sheriffWithdraw",
        playerId,
      }));
      this.add("sheriff", "警上发言结束，上警玩家表态是否退水。", "public");
      return;
    }
    if (s.sheriffStage === "withdraw") {
      const candidates = s.sheriffSignups.filter(
        (id) => !s.sheriffWithdrawn.includes(id),
      );
      if (!candidates.length) {
        this.add("sheriff", "所有上警玩家均退水，本局没有警长。", "public");
        this.endSheriff();
        return;
      }
      if (candidates.length === 1) {
        this.electSheriff(candidates[0]);
        return;
      }
      s.sheriffStage = "vote";
      s.sheriffCandidates = candidates;
      s.sheriffVotes = {};
      s.tasks = alive(s)
        .filter((p) => !candidates.includes(p.id))
        .map((p) => ({ kind: "sheriffVote", playerId: p.id }));
      this.add(
        "sheriff",
        `${candidates.length} 名玩家继续竞选，警下玩家投票选出警长。`,
        "public",
      );
      return;
    }
    if (s.sheriffStage === "vote") {
      const tally: Record<string, number> = {};
      for (const target of Object.values(s.sheriffVotes))
        if (target) tally[target] = (tally[target] ?? 0) + 1;
      const max = Math.max(0, ...Object.values(tally));
      const top = Object.keys(tally).filter((id) => tally[id] === max);
      if (top.length === 1) this.electSheriff(top[0]);
      else {
        this.add("sheriff", "警长投票平票，本局没有警长。", "public");
        this.endSheriff();
      }
      return;
    }
  }
  electSheriff(id: string) {
    const s = this.s;
    s.sheriff = id;
    s.sheriffStage = null;
    s.sheriffDirection = null;
    s.tasks = [{ kind: "sheriffDirection", playerId: id }];
    this.add("sheriff", `${this.name(id)} 当选警长，选择发言方向。`, "public");
  }
  endSheriff() {
    const s = this.s;
    s.sheriffStage = null;
    s.tasks = this.exileSpeeches();
  }
  queueBadge() {
    const s = this.s;
    const from = s.badge!.from;
    this.add(
      "badge",
      `警长 ${this.name(from)} 已离席，警徽由其移交或撕毁。`,
      "public",
      from,
    );
    s.tasks = [{ kind: "badgeHandover", playerId: from }];
  }
  resumeAfterBadge() {
    const s = this.s;
    const badge = s.badge!;
    s.badge = null;
    if (badge.after === "lastWords") {
      // 旧存档未单独记录遗言归属，按本轮放逐事件恢复。
      const playerId = badge.lastWordsId ?? (s.events.find(
        e => e.round === s.round && e.type === "exile",
      )?.data as { exiled?: string } | undefined)?.exiled ?? badge.from;
      s.tasks = [{ kind: "lastWords", playerId }];
      return;
    }
    if (badge.after === "night") {
      this.proceedAfterExile();
      return;
    }
    s.tasks = this.exileSpeeches();
  }
  settle() {
    const s = this.s;
    if (s.tasks.length || s.result || s.stage === "ready") return;
    if (s.sheriffStage) {
      this.settleSheriff();
      return;
    }
    if (s.stage === "night") {
      const dead = new Set<string>();
      const guarded =
        s.night.guard != null &&
        s.night.victim != null &&
        s.night.guard === s.night.victim;
      const saved = s.night.potion === "antidote";
      // 同守同救（奶穿）：守护与解药叠加反而致死，只有一层保护才存活。
      const pierced = guarded && saved;
      const wolfKilled =
        s.night.victim && guarded === saved ? s.night.victim : null;
      if (wolfKilled) dead.add(wolfKilled);
      if (s.night.poison) dead.add(s.night.poison);
      const poisoned =
        !!s.night.poison &&
        s.players.find((p) => p.id === s.night.poison)?.role === "hunter"
          ? s.night.poison
          : null;
      if (guarded && !saved)
        this.add(
          "guardSaved",
          `守卫守护了 ${this.name(s.night.guard!)}，挡下了狼人的袭击。`,
          "god",
          alive(s).find((p) => p.role === "guard")?.id,
          { targetId: s.night.guard },
        );
      if (pierced)
        this.add(
          "guardPierced",
          `守卫守护与女巫解药同时落在 ${this.name(s.night.victim!)} 身上，同守同救，该玩家仍死亡。`,
          "god",
          alive(s).find((p) => p.role === "guard")?.id,
          { targetId: s.night.victim },
        );
      s.lastGuard = s.night.guard;
      for (const p of s.players) if (dead.has(p.id)) p.alive = false;
      if (s.sheriff && dead.has(s.sheriff)) {
        s.badge = { from: s.sheriff, after: "speeches" };
        s.sheriff = null;
      }
      s.stage = "day";
      this.add(
        "dawn",
        dead.size
          ? `天亮了。昨夜离席：${[...dead].map((id) => this.name(id)).join("、")}。`
          : "天亮了。昨夜平安，无人离席。",
        "public",
        undefined,
        { dead: [...dead] },
      );
      if (this.checkWin()) return;
      const hunter =
        wolfKilled &&
        !pierced &&
        wolfKilled !== poisoned &&
        s.players.find((p) => p.id === wolfKilled)?.role === "hunter"
          ? wolfKilled
          : null;
      if (hunter) {
        s.hunter = { id: hunter, after: "day" };
        s.tasks = [{ kind: "hunterShoot", playerId: hunter }];
        this.add(
          "hunterTrigger",
          `${this.name(hunter)} 昨夜被狼人袭击，作为猎人开枪带走一名存活玩家。`,
          "public",
        );
        return;
      }
      if (s.badge) {
        this.queueBadge();
        return;
      }
      if (this.shouldRunSheriff()) {
        this.startSheriff();
        return;
      }
      s.tasks = this.exileSpeeches();
    } else if (!s.runoff && s.stage === "day" && !Object.keys(s.votes).length) {
      s.tasks = alive(s)
        .filter((p) => p.id !== s.fool)
        .map((p) => ({ kind: "vote", playerId: p.id }));
      this.add("voting", "发言结束，所有存活玩家同时投票。");
    } else if (s.stage === "tie" && !Object.keys(s.votes).length) {
      s.tasks = alive(s)
        .filter((p) => !s.candidates.includes(p.id) && p.id !== s.fool)
        .map((p) => ({ kind: "vote", playerId: p.id, runoff: true }));
      this.add("voting", "补充发言结束，其余玩家进行第二轮投票。");
      if (!s.tasks.length) this.endDay(null, "无人有资格投票，今日不放逐。");
    } else {
      const tally: Record<string, number> = {};
      const weight = (voter: string) => (s.sheriff === voter ? 1.5 : 1);
      for (const [voter, target] of Object.entries(s.votes))
        if (target) tally[target] = (tally[target] ?? 0) + weight(voter);
      this.add(
        "votes",
        Object.entries(s.votes)
          .map(
            ([id, target]) =>
              `${this.name(id)} → ${this.name(target) === "无人" ? "弃票" : this.name(target)}`,
          )
          .join("；"),
        "public",
        undefined,
        { votes: { ...s.votes }, tally, runoff: s.runoff },
      );
      const max = Math.max(0, ...Object.values(tally));
      const top = Object.keys(tally).filter((id) => tally[id] === max);
      if (top.length === 1) this.endDay(top[0]);
      else if (top.length > 1 && !s.runoff) {
        s.stage = "tie";
        s.runoff = true;
        s.candidates = top;
        s.votes = {};
        s.tasks = this.order()
          .filter((id) => top.includes(id))
          .map((playerId) => ({ kind: "speak", playerId, runoff: true }));
        this.add(
          "tie",
          `最高票平票：${top.map((id) => this.name(id)).join("、")}，进入补充发言。`,
        );
      } else
        this.endDay(
          null,
          max ? "再次平票，今日不放逐。" : "全部弃票，今日不放逐。",
        );
    }
  }
  order() {
    const s = this.s;
    const n = s.players.length;
    const seq = Array.from(
      { length: n },
      (_, i) => s.players[(s.firstSeat + s.round - 1 + i) % n],
    );
    const sheriff =
      s.sheriff &&
      s.players.find((p) => p.id === s.sheriff)?.alive &&
      s.sheriffDirection;
    if (sheriff) {
      if (s.sheriffDirection === "left") seq.reverse();
      const idx = seq.findIndex((p) => p.id === s.sheriff);
      if (idx > 0) seq.push(...seq.splice(0, idx));
    }
    return seq.filter((p) => p.alive).map((p) => p.id);
  }
  endDay(id: string | null, text?: string) {
    const s = this.s;
    const exiled = id ? s.players.find((p) => p.id === id)! : null;
    if (exiled?.role === "fool" && !s.fool) {
      s.fool = exiled.id;
      this.add(
        "exile",
        `${this.name(id)} 被放逐，翻牌为白痴，免于放逐但失去投票权。`,
        "public",
        undefined,
        { exiled: id, foolReveal: true },
      );
      if (this.checkWin()) return;
      if (s.round >= s.limits.rounds) {
        this.finish("aborted");
        return;
      }
      this.night();
      return;
    }
    if (exiled) exiled.alive = false;
    this.add(
      "exile",
      text ?? `${this.name(id)} 被放逐，身份暂不公开。`,
      "public",
      undefined,
      { exiled: id },
    );
    // 放逐后先检查胜负：若已分出胜负则直接结束，不再处理技能或遗言。
    if (this.checkWin()) return;
    if (exiled && s.sheriff === exiled.id) {
      s.badge = { from: exiled.id, after: "lastWords", lastWordsId: exiled.id };
      s.sheriff = null;
    }
    if (exiled?.role === "hunter") {
      // 技能先行：猎人先开枪，遗言推迟到开枪结算之后。被放逐的白狼王不能自爆。
      s.hunter = { id: exiled.id, after: "night", lastWords: true };
      s.tasks = [{ kind: "hunterShoot", playerId: exiled.id }];
      this.add(
        "hunterTrigger",
        `${this.name(exiled.id)} 被放逐，作为猎人开枪带走一名存活玩家。`,
        "public",
      );
      return;
    }
    if (exiled) {
      if (s.badge) {
        this.queueBadge();
        return;
      }
      s.tasks = [{ kind: "lastWords", playerId: exiled.id }];
      return;
    }
    this.proceedAfterExile();
  }
  // 遗言或技能结算完毕后统一推进：再次检查胜负，未分胜负则进入下一夜。
  proceedAfterExile() {
    const s = this.s;
    if (this.checkWin()) return;
    if (s.round >= s.limits.rounds) {
      this.finish("aborted");
      return;
    }
    this.night();
  }
}

export function displayName(player: { name: string; style: string; personaId?: string }) {
  if (player.personaId) return player.name;
  return CAST.find(item => item.style === player.style || legacyResidents.get(item.id)?.style === player.style)?.name ?? player.name;
}
export type ReplayChapter = { key: string; label: string; cursor: number };

type ChapterFrame = Pick<State, "round" | "stage" | "sheriffStage" | "tasks" | "events">;

// 回放按比赛进程分段，不按每一帧。同一段里的后续帧沿用这一段的起点。
export function replayChapters(frames: ChapterFrame[]): ReplayChapter[] {
  const chapters: ReplayChapter[] = [];
  let previous = "";
  frames.forEach((frame, cursor) => {
    const chapter = chapterOf(frame);
    if (chapter.key === previous) return;
    previous = chapter.key;
    chapters.push({ ...chapter, cursor });
  });
  return chapters;
}

function chapterOf(frame: ChapterFrame): { key: string; label: string } {
  if (frame.stage === "ready") return { key: "ready", label: "未开局" };
  if (frame.stage === "finished") return { key: "finished", label: "终局" };
  const round = frame.round;
  if (frame.stage === "night") return { key: `${round}-night`, label: `第 ${round} 夜` };
  if (frame.sheriffStage === "signup") return { key: `${round}-sheriff-signup`, label: `第 ${round} 日上警` };
  if (frame.sheriffStage === "speak") return { key: `${round}-sheriff-speak`, label: `第 ${round} 日警上发言` };
  if (frame.sheriffStage === "withdraw") return { key: `${round}-sheriff-withdraw`, label: `第 ${round} 日退水` };
  if (frame.sheriffStage === "vote") return { key: `${round}-sheriff-vote`, label: `第 ${round} 日警长投票` };
  const kind = frame.tasks[0]?.kind;
  if (kind === "badgeHandover") return { key: `${round}-badge`, label: `第 ${round} 日警徽移交` };
  if (frame.stage === "tie") {
    return kind === "vote"
      ? { key: `${round}-tie-vote`, label: `第 ${round} 日平票投票` }
      : { key: `${round}-tie`, label: `第 ${round} 日平票` };
  }
  if (kind === "lastWords" || kind === "hunterShoot") return { key: `${round}-settle`, label: `第 ${round} 日结算` };
  if (kind === "vote") return { key: `${round}-vote`, label: `第 ${round} 日投票` };
  const last = frame.events.at(-1)?.type;
  if (last === "exile" || last === "votes") return { key: `${round}-settle`, label: `第 ${round} 日结算` };
  return { key: `${round}-day`, label: `第 ${round} 日发言` };
}

export function view(s: State, god = false) {
  const reveal = s.stage === "finished";
  const declarations = publicDeclarations(s.events, s.players);
  const events = s.events
    .filter((e) => god || e.audience === "public")
    .map((e) => ({
      ...e,
      audience: e.audience === "public" ? "public" : "private",
    }));
  const t = s.tasks[0];
  const kind = t?.kind;
  const groupBallot =
    (kind === "vote" || kind === "sheriffVote") &&
    s.tasks.every((task) => task.kind === kind);
  return {
    id: s.id,
    createdAt: s.createdAt,
    nightStartedAt: s.nightStartedAt,
    mode: s.mode,
    board: s.board ?? "standard",
    round: s.round,
    stage: s.stage,
    result: s.result,
    limits: s.limits,
    requestBudget: s.requestBudget ? {...budgetSummary(s.requestBudget),lastAnomaly:god||reveal?s.requestBudget.lastAnomaly:undefined} : undefined,
    usage: { ...s.usage, byModel: god || reveal ? s.usage.byModel : undefined },
    players: s.players.map(({ role, soul, quote, ...p }) => ({
      ...p,
      name: displayName(p),
      ...(god || reveal ? { role } : {}),
    })),
    events,
    declarations,
    assessments: (god || reveal ? s.events.filter(e => e.type === "assessment") : []).map(e => {
      const data = e.data as {kind: Kind; assessment: Assessment};
      return {eventId: e.id, round: e.round, stage: e.stage, playerId: e.playerId!,
        kind: data.kind, assessment: data.assessment} satisfies AssessmentSnapshot;
    }),
    activeId: groupBallot || (kind === "wolfBomb" && !god)
      ? null
      : god || s.stage === "day" || s.stage === "tie"
        ? (t?.playerId ?? null)
        : null,
    taskKind: groupBallot
      ? (kind ?? null)
      : kind === "wolfBomb" && !god
        ? null
        : god || s.stage === "day" || s.stage === "tie"
          ? (t?.kind ?? null)
          : null,
    sheriff: s.sheriff,
    sheriffStage: s.sheriffStage,
    sheriffCandidates: s.sheriffCandidates,
    sheriffDirection: s.sheriffDirection,
    privateState: god
      ? {
          night: s.night,
          potions: s.potions,
          lastGuard: s.lastGuard,
          hunter: s.hunter,
          fool: s.fool,
          audits: s.audits,
          monologues: s.monologues ?? [],
          reviews: Object.fromEntries(s.players.map(p => [p.id, seatReview(p, s.events, declarations)])),
        }
      : null,
  };
}
