import { randomInt, randomUUID } from "node:crypto";
import { DEMO_AGENTS, BRANDS, type AgentSpec } from "../shared/agents";

export type Role = "wolf" | "seer" | "witch" | "villager";
export type Mode = "demo" | "model";
export type Kind =
  "wolfDiscuss" | "wolfVote" | "inspect" | "potion" | "speak" | "vote";
export type Stage = "ready" | "night" | "day" | "tie" | "finished";
export const ROLE_NAMES: Record<Role, string> = {
  wolf: "狼人",
  seer: "预言家",
  witch: "女巫",
  villager: "村民",
};
export const CAST = [
  {
    id: "p1",
    name: "沈砚",
    style: "谨慎，区分证据与猜测，表达简练",
    tag: "审慎的观察者",
    color: "#8caaa1",
  },
  {
    id: "p2",
    name: "林霁",
    style: "直接，愿意表态，也接受新证据",
    tag: "直觉与锋芒",
    color: "#b18a79",
  },
  {
    id: "p3",
    name: "许知微",
    style: "爱追问，寻找说法之间的矛盾",
    tag: "细节的追问者",
    color: "#929bb8",
  },
  {
    id: "p4",
    name: "陆远",
    style: "善于归纳，重视时间顺序",
    tag: "冷静的归纳者",
    color: "#b09c6b",
  },
  {
    id: "p5",
    name: "温澜",
    style: "温和但有立场，重视他人的回应",
    tag: "温和的说服者",
    color: "#a18dab",
  },
  {
    id: "p6",
    name: "周野",
    style: "简洁，提出可验证的假设",
    tag: "行动的倡议者",
    color: "#7c9db5",
  },
];
export const RULES = [
  [
    "身份与目标",
    "六人局：2 狼人、1 预言家、1 女巫、2 村民。身份由程序随机分配。无狼人存活时好人胜；狼人数量达到或超过其他存活人数时狼人胜；双方同时全灭为平局。",
  ],
  [
    "夜间行动",
    "每名存活狼人简短私密讨论一次，再分别选择一名存活非狼人。意见不一致时程序在所选目标中等概率抽取，并记录规则裁决；一名狼人存活时直接采用其选择。预言家查验一名其他存活玩家，只得知狼人 / 好人，允许重复查验。",
  ],
  [
    "女巫用药",
    "解药、毒药各一瓶，每晚最多用一种，也可不用药。解药尚在时可知当夜被袭击者，仅首夜可自救。毒药可选任一存活玩家，包括自己；解药不能解除毒药。",
  ],
  [
    "统一结算",
    "夜初存活的玩家均能完成本夜行动，包括当夜被袭击或被毒杀者。夜间统一结算并检查胜负；仅公开死亡名单，不公开身份或死因。没有警长、遗言、猎人、自爆、情侣等扩展机制。",
  ],
  [
    "发言与投票",
    "每天从随机起点按座位顺序发言，次日起点顺移一位。每次发言最多 180 字，策略摘要最多 80 字。存活玩家同时投票，可以弃票，不可自投；所有选票提交后一次公开。全员弃票则无人放逐。",
  ],
  [
    "平票处理",
    "最高票平票者各补充发言一次，其余存活玩家再投一次，只能投平票候选人或弃票。再次平票、全员弃票或无人有资格投票时，当日不放逐。放逐结束后检查胜负。",
  ],
  [
    "控制与预算",
    "默认最多 8 轮、120 次请求（含重试），每次最多输出 500 Token；45 秒超时，非法输出最多重试 2 次。接口异常或连续非法输出暂停，不代替玩家选择。达到轮数或请求上限标记对局中止，已产生的胜负优先。每次继续最多自动推进一轮，之后暂停。",
  ],
  [
    "视角与记录",
    "普通观战只显示公开事件；上帝视角可看身份、私有情报、夜间行动和策略摘要（模型自述，不代表事实）。死亡玩家停止接收新情报。回放严格按当时事件展示，结束后的身份揭晓不会提前出现。演示模式是规则机器人，不是真实 AI。",
  ],
];
export type Player = (typeof CAST)[number] & {
  role: Role;
  alive: boolean;
  seat?: number;
  agent?: AgentSpec;
};
export type Task = { kind: Kind; playerId: string; runoff?: boolean };
export type Action = {
  type: Kind;
  targetId?: string | null;
  text?: string;
  potion?: "none" | "antidote" | "poison";
  strategySummary: string;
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
export type State = {
  id: string;
  createdAt: string;
  mode: Mode;
  round: number;
  stage: Stage;
  players: Player[];
  events: Event[];
  tasks: Task[];
  night: {
    victim: string | null;
    wolfVotes: Record<string, string>;
    potion: "none" | "antidote" | "poison";
    poison: string | null;
  };
  potions: { antidote: boolean; poison: boolean };
  votes: Record<string, string | null>;
  candidates: string[];
  runoff: boolean;
  firstSeat: number;
  result: null | "good" | "wolves" | "draw" | "aborted";
  limits: { rounds: number; calls: number };
  usage: Usage;
  audits: Audit[];
};
export type Packet = {
  player: {
    id: string;
    name: string;
    role: Role;
    style: string;
    agentId?: string;
    modelId?: string;
  };
  teammates?: { id: string; name: string }[];
  round: number;
  stage: Stage;
  roster: { id: string; name: string; alive: boolean }[];
  memory: Event[];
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
const alive = (s: State) => s.players.filter((p) => p.alive);
export function visible(e: Event, id: string) {
  return (
    e.audience === "public" ||
    (Array.isArray(e.audience) && e.audience.includes(id))
  );
}
function shuffle<T>(items: readonly T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
export class Game {
  s: State;
  constructor(
    mode: Mode = "demo",
    limits = { rounds: 8, calls: 120 },
    pool: readonly AgentSpec[] = DEMO_AGENTS,
  ) {
    if (
      pool.length < 6 ||
      new Set(pool.map((a) => a.id)).size !== pool.length ||
      new Set(pool.map((a) => a.brand)).size !== pool.length ||
      pool.some((a) => !(a.brand in BRANDS))
    )
      throw new Error("Agent 池不足六个或有重复 / 无对应头像");
    if (
      mode === "model" &&
      pool !== DEMO_AGENTS &&
      (pool.some((a) => !a.modelId) ||
        new Set(pool.map((a) => a.modelId)).size !== pool.length)
    )
      throw new Error("真实模型池必须具有不同模型 ID");
    const picked = shuffle(pool).slice(0, 6);
    const personas = shuffle(CAST);
    const roles: Role[] = [
      "wolf",
      "wolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    for (let i = roles.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [roles[i], roles[j]] = [roles[j], roles[i]];
    }
    this.s = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      mode,
      round: 0,
      stage: "ready",
      players: personas.map((p, i) => ({
        ...p,
        id: `p${i + 1}`,
        seat: i + 1,
        agent: { ...picked[i] },
        name: picked[i].label,
        role: roles[i],
        alive: true,
      })),
      events: [],
      tasks: [],
      night: { victim: null, wolfVotes: {}, potion: "none", poison: null },
      potions: { antidote: true, poison: true },
      votes: {},
      candidates: [],
      runoff: false,
      firstSeat: randomInt(6),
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
    this.add("welcome", "六位玩家已入席。阅读规则后，揭开这一夜的序幕。");
  }
  name(id: string | null) {
    return this.s.players.find((p) => p.id === id)?.name ?? "无人";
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
    s.votes = {};
    s.candidates = [];
    s.runoff = false;
    s.night = { victim: null, wolfVotes: {}, potion: "none", poison: null };
    this.add("night", `第 ${s.round} 夜，天黑请闭眼。`);
    const wolves = alive(s).filter((p) => p.role === "wolf");
    s.tasks = [
      ...wolves.map((p) => ({ kind: "wolfDiscuss" as Kind, playerId: p.id })),
      ...wolves.map((p) => ({ kind: "wolfVote" as Kind, playerId: p.id })),
      ...alive(s)
        .filter((p) => p.role === "seer")
        .map((p) => ({ kind: "inspect" as Kind, playerId: p.id })),
      ...alive(s)
        .filter((p) => p.role === "witch")
        .map((p) => ({ kind: "potion" as Kind, playerId: p.id })),
    ];
  }
  checkWin() {
    const s = this.s,
      w = alive(s).filter((p) => p.role === "wolf").length,
      g = alive(s).length - w;
    if (!w && !g) this.finish("draw");
    else if (!w) this.finish("good");
    else if (w >= g) this.finish("wolves");
    return !!s.result;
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
        aborted: "对局中止：已达到轮数或调用预算上限",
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
    if (!p?.alive) throw new Error("死亡玩家不能获得新请求");
    let targets = alive(s)
      .filter((x) => x.id !== p.id)
      .map((x) => x.id);
    if (task.kind === "wolfVote")
      targets = alive(s)
        .filter((x) => x.role !== "wolf")
        .map((x) => x.id);
    if (task.kind === "potion") targets = alive(s).map((x) => x.id);
    if (task.kind === "vote" && task.runoff)
      targets = s.candidates.filter((id) => id !== p.id);
    if (task.kind === "speak" || task.kind === "wolfDiscuss") targets = [];
    const packet: Packet = {
      player: {
        id: p.id,
        name: p.name,
        role: p.role,
        style: p.style,
        agentId: p.agent?.id,
        modelId: p.agent?.modelId ?? undefined,
      },
      round: s.round,
      stage: s.stage,
      roster: s.players.map(({ id, name, alive }) => ({ id, name, alive })),
      memory: s.events
        .filter((e) => visible(e, p.id))
        .map((e) => structuredClone(e)),
      task: {
        type: task.kind,
        legalTargets: targets,
        allowAbstain: task.kind === "vote",
      },
    };
    if (p.role === "wolf")
      packet.teammates = s.players
        .filter((x) => x.role === "wolf" && x.id !== p.id)
        .map(({ id, name }) => ({ id, name }));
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
  validate(action: unknown, task: Task = this.task()!): void {
    if (!action || typeof action !== "object" || Array.isArray(action))
      throw new Error("行动必须是 JSON 对象");
    const a = action as Action,
      p = this.packet(task);
    const allowed = ["type", "targetId", "text", "potion", "strategySummary"];
    const extra = Object.keys(a).filter((k) => !allowed.includes(k));
    if (extra.length) {
      const fields =
        task.kind === "speak" || task.kind === "wolfDiscuss"
          ? "type、text、strategySummary"
          : task.kind === "potion"
            ? "type、potion、targetId、strategySummary"
            : "type、targetId、strategySummary";
      throw new Error(
        `未允许字段：${extra
          .slice(0, 5)
          .map((k) => k.slice(0, 24))
          .join(
            "、",
          )}。本次只允许 ${fields}，返回行动值，不要返回 schema 或包装对象`,
      );
    }
    if (a.type !== task.kind) throw new Error("行动类型不属于当前阶段");
    if (
      typeof a.strategySummary !== "string" ||
      [...a.strategySummary].length > 80
    )
      throw new Error("策略摘要必须为 0—80 字");
    if (task.kind === "speak" || task.kind === "wolfDiscuss") {
      if (
        typeof a.text !== "string" ||
        !a.text.trim() ||
        [...a.text].length > 180
      )
        throw new Error("发言必须为 1—180 字");
      if (a.targetId !== undefined || a.potion !== undefined)
        throw new Error("发言不能携带技能或投票");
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
          !(a.targetId === null && p.task.allowAbstain) &&
          !p.task.legalTargets.includes(a.targetId!)
        )
          throw new Error(
            `目标非法：targetId收到${typeof a.targetId === "string" ? JSON.stringify(a.targetId).slice(0, 60) : typeof a.targetId}。只允许实际座位ID ${JSON.stringify([...p.task.legalTargets, ...(p.task.allowAbstain ? [null] : [])])}；不可填写名字、enum或对象`,
          );
      }
    }
  }
  apply(a: Action) {
    const s = this.s,
      t = this.task();
    if (!t) throw new Error("当前没有待执行行动");
    this.validate(a, t);
    const p = s.players.find((x) => x.id === t.playerId)!;
    this.add("strategy", a.strategySummary, [p.id], p.id, { kind: t.kind });
    switch (t.kind) {
      case "wolfDiscuss":
        this.add(
          "wolfDiscuss",
          a.text!,
          s.players
            .filter((x) => x.alive && x.role === "wolf")
            .map((x) => x.id),
          p.id,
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
          `${this.name(a.targetId!)} 的查验结果：${role === "wolf" ? "狼人" : "好人"}`,
          [p.id],
          p.id,
          {
            targetId: a.targetId,
            alignment: role === "wolf" ? "wolf" : "good",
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
        this.add("speech", a.text!, "public", p.id);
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
    }
    s.tasks.shift();
    if (t.kind === "wolfVote" && !s.tasks.some((x) => x.kind === "wolfVote")) {
      const options = Object.values(s.night.wolfVotes);
      s.night.victim = options.length
        ? options[randomInt(options.length)]
        : null;
      this.add(
        "wolfChoice",
        `${new Set(options).size > 1 ? "狼人意见不一致，程序等概率抽取" : "狼人共同目标"}：${this.name(s.night.victim)}`,
        s.players.filter((p) => p.alive && p.role === "wolf").map((p) => p.id),
        undefined,
        { victim: s.night.victim, options },
      );
    }
  }
  settle() {
    const s = this.s;
    if (s.tasks.length || s.result || s.stage === "ready") return;
    if (s.stage === "night") {
      const dead = new Set<string>();
      if (s.night.victim && s.night.potion !== "antidote")
        dead.add(s.night.victim);
      if (s.night.poison) dead.add(s.night.poison);
      for (const p of s.players) if (dead.has(p.id)) p.alive = false;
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
      s.tasks = this.order().map((playerId) => ({ kind: "speak", playerId }));
    } else if (!s.runoff && s.stage === "day" && !Object.keys(s.votes).length) {
      s.tasks = alive(s).map((p) => ({ kind: "vote", playerId: p.id }));
      this.add("voting", "发言结束，所有存活玩家同时投票。");
    } else if (s.stage === "tie" && !Object.keys(s.votes).length) {
      s.tasks = alive(s)
        .filter((p) => !s.candidates.includes(p.id))
        .map((p) => ({ kind: "vote", playerId: p.id, runoff: true }));
      this.add("voting", "补充发言结束，其余玩家进行第二轮投票。");
      if (!s.tasks.length) this.endDay(null, "无人有资格投票，今日不放逐。");
    } else {
      const tally: Record<string, number> = {};
      for (const target of Object.values(s.votes))
        if (target) tally[target] = (tally[target] ?? 0) + 1;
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
    return Array.from(
      { length: 6 },
      (_, i) => s.players[(s.firstSeat + s.round - 1 + i) % 6],
    )
      .filter((p) => p.alive)
      .map((p) => p.id);
  }
  endDay(id: string | null, text?: string) {
    const s = this.s;
    if (id) s.players.find((p) => p.id === id)!.alive = false;
    this.add(
      "exile",
      text ?? `${this.name(id)} 被放逐，身份暂不公开。`,
      "public",
      undefined,
      { exiled: id },
    );
    if (this.checkWin()) return;
    if (s.round >= s.limits.rounds) {
      this.finish("aborted");
      return;
    }
    this.night();
  }
}

export function view(s: State, god = false) {
  const reveal = s.stage === "finished";
  const events = s.events
    .filter((e) => god || e.audience === "public")
    .map((e) => ({
      ...e,
      audience: e.audience === "public" ? "public" : "private",
    }));
  const t = s.tasks[0];
  return {
    id: s.id,
    createdAt: s.createdAt,
    mode: s.mode,
    round: s.round,
    stage: s.stage,
    result: s.result,
    limits: s.limits,
    usage: { ...s.usage, byModel: god || reveal ? s.usage.byModel : undefined },
    players: s.players.map(({ role, ...p }) => ({
      ...p,
      ...(god || reveal ? { role } : {}),
    })),
    events,
    activeId:
      god || s.stage === "day" || s.stage === "tie"
        ? (t?.playerId ?? null)
        : null,
    taskKind:
      god || s.stage === "day" || s.stage === "tie" ? (t?.kind ?? null) : null,
    privateState: god
      ? { night: s.night, potions: s.potions, audits: s.audits }
      : null,
  };
}
