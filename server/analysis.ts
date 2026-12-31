import { DEFAULT_WIN_RULE, victory } from "../shared/victory";
import { publicDeclarations, seatReview, type SeatReview } from "./cognition";
import { seatQuality, sumQuality, type Quality } from "./quality";
import { displayName, ROLE_NAMES, type Event, type Player, type Role, type State } from "./engine";

export type AnalysisPlayer = {
  id: string;
  seat: number;
  name: string;
  portrait?: string;
  color: string;
  brand: string | null;
  role: Role;
  roleName: string;
  camp: "狼人阵营" | "好人阵营";
  alive: boolean;
  deathRound: number | null;
  deathCause: string | null;
  score: number;
  grade: string;
  summary: string;
  highlights: string[];
  diary: AnalysisDiaryDay[];
  review: SeatReview;
  quality: Quality;
  stats: {
    speeches: number;
    votes: number;
    correctVotes: number;
    wrongVotes: number;
    checks: number;
    wolfChecks: number;
    saves: number;
    successfulPoisons: number;
    guardSaves: number;
    goodShots: number;
    wolfShots: number;
  };
};

export type AnalysisSpeech = {
  label: string;
  text: string;
};

export type AnalysisDiaryDay = {
  round: number;
  entries: AnalysisSpeech[];
};

export type AnalysisDay = {
  round: number;
  title: string;
  night: string[];
  day: string[];
  outcome: string;
};

export type PostgameAnalysis = {
  gameId: string;
  mode: State["mode"];
  createdAt: string;
  result: NonNullable<State["result"]>;
  resultLabel: string;
  rounds: number;
  summary: string;
  scoringNote: string;
  quality: Quality;
  days: AnalysisDay[];
  players: AnalysisPlayer[];
};

type Stat = AnalysisPlayer["stats"];
type Death = { round: number; cause: string };

const RESULT_LABELS: Record<NonNullable<State["result"]>, string> = {
  good: "好人阵营获胜",
  wolves: "狼人阵营获胜",
  draw: "双方同时全灭，本局平局",
  aborted: "对局中止：已达到轮数上限",
};

const isWolf = (role: Role) => role === "wolf" || role === "wolfKing";
const campOf = (role: Role): AnalysisPlayer["camp"] =>
  isWolf(role) ? "狼人阵营" : "好人阵营";
const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const nameOf = (players: Player[], id: string | null | undefined) =>
  players.find((p) => p.id === id)?.name ?? "未知玩家";

function eventData<T>(event: Event | undefined): T | undefined {
  if (!event?.data || typeof event.data !== "object") return undefined;
  return event.data as T;
}

function emptyStats(): Stat {
  return {
    speeches: 0,
    votes: 0,
    correctVotes: 0,
    wrongVotes: 0,
    checks: 0,
    wolfChecks: 0,
    saves: 0,
    successfulPoisons: 0,
    guardSaves: 0,
    goodShots: 0,
    wolfShots: 0,
  };
}

// 分数仍是 1–10。称号大约每 0.4 分一档，用来代替原来的字母等级。
const RANK_NAMES: { min: number; name: string }[] = [
  { min: 9.6, name: "封神" },
  { min: 9.2, name: "带飞" },
  { min: 8.8, name: "屠版" },
  { min: 8.4, name: "王牌" },
  { min: 8.0, name: "节奏位" },
  { min: 7.6, name: "逻辑鬼才" },
  { min: 7.2, name: "关键一票" },
  { min: 6.8, name: "稳定输出" },
  { min: 6.4, name: "尽力了" },
  { min: 6.0, name: "及格线" },
  { min: 5.6, name: "划水" },
  { min: 5.2, name: "随波逐流" },
  { min: 4.8, name: "迷之发言" },
  { min: 4.4, name: "找不着北" },
  { min: 4.0, name: "反向带票" },
  { min: 3.6, name: "坑队友" },
  { min: 3.2, name: "坑B" },
  { min: 2.8, name: "自爆卡车" },
  { min: 2.4, name: "反向MVP" },
  { min: 2.0, name: "送分机器" },
  { min: 1.5, name: "电子宠物" },
  { min: 0, name: "空气玩家" },
];

function gradeOf(score: number): string {
  return RANK_NAMES.find((rank) => score >= rank.min)?.name ?? "空气玩家";
}

function buildDiary(state: State, playerId: string): AnalysisDiaryDay[] {
  const days: AnalysisDiaryDay[] = [];
  for (let round = 1; round <= state.round; round++) {
    let speechNo = 0;
    const entries: AnalysisSpeech[] = [];
    for (const event of state.events) {
      if (event.round !== round || event.playerId !== playerId) continue;
      if (event.type === "lastWords") entries.push({ label: "遗言", text: event.text });
      else if (event.type === "speech") {
        speechNo++;
        entries.push({ label: speechNo === 1 ? "公开发言" : "补充发言", text: event.text });
      }
    }
    days.push({ round, entries });
  }
  return days;
}

function deathInfo(state: State): Map<string, Death> {
  const deaths = new Map<string, Death>();
  const poison = new Map<number, string>();
  const wolfVictim = new Map<number, string>();
  for (const event of state.events) {
    if (event.type === "potion") {
      const data = eventData<{ potion?: string; targetId?: string | null }>(event);
      if (data?.potion === "poison" && data.targetId) poison.set(event.round, data.targetId);
    }
    if (event.type === "wolfChoice") {
      const data = eventData<{ victim?: string | null }>(event);
      if (data?.victim) wolfVictim.set(event.round, data.victim);
    }
  }
  for (const event of state.events) {
    if (event.type === "dawn") {
      const dead = eventData<{ dead?: string[] }>(event)?.dead ?? [];
      for (const id of dead) {
        const cause = poison.get(event.round) === id
          ? "被女巫毒杀"
          : wolfVictim.get(event.round) === id
            ? "被狼人夜间袭击"
            : "夜间离席";
        deaths.set(id, { round: event.round, cause });
      }
    } else if (event.type === "exile") {
      const data = eventData<{ exiled?: string | null; foolReveal?: boolean }>(event);
      if (data?.exiled && !data.foolReveal)
        deaths.set(data.exiled, { round: event.round, cause: "被投票放逐" });
    } else if (event.type === "hunterShoot") {
      const data = eventData<{ targetId?: string | null }>(event);
      if (data?.targetId)
        deaths.set(data.targetId, { round: event.round, cause: "被猎人技能带走" });
    } else if (event.type === "wolfBomb") {
      const data = eventData<{ targetId?: string | null; declined?: boolean }>(event);
      if (!data?.declined && data?.targetId) {
        if (event.playerId)
          deaths.set(event.playerId, { round: event.round, cause: "自爆出局" });
        deaths.set(data.targetId, { round: event.round, cause: "被白狼王自爆带走" });
      }
    }
  }
  return deaths;
}

function roleSummary(player: Player, stats: Stat, foolRevealed: boolean): string {
  switch (player.role) {
    case "wolf":
      return `夜间参与狼队袭击投票，白天以隐藏身份参与发言与投票。`;
    case "wolfKing":
      return `夜间参与狼队袭击。放逐发言中可以自爆带走一名玩家，并跳过剩余发言和投票。`;
    case "seer":
      return `全场完成 ${stats.checks} 次查验，其中 ${stats.wolfChecks} 次确认目标是狼人。`;
    case "witch":
      return `使用解药 ${stats.saves} 次，毒药命中狼人 ${stats.successfulPoisons} 次。`;
    case "guard":
      return `成功挡下狼人袭击 ${stats.guardSaves} 次。`;
    case "hunter":
      return `开枪 ${stats.goodShots + stats.wolfShots} 次，命中狼人 ${stats.goodShots} 次。`;
    case "fool":
      return foolRevealed ? "被放逐后翻牌免死，但从此失去投票权。" : "以白痴身份隐藏到终局。";
    default:
      return `主要通过公开发言梳理信息，并参与白天投票。`;
  }
}

function buildDays(state: State): AnalysisDay[] {
  const days: AnalysisDay[] = [];
  for (let round = 1; round <= state.round; round++) {
    const events = state.events.filter((event) => event.round === round);
    const night: string[] = [];
    const day: string[] = [];
    const dawn = events.find((event) => event.type === "dawn");
    if (dawn) night.push(dawn.text);

    const wolfVotes = events.filter((event) => event.type === "wolfVote");
    if (wolfVotes.length)
      night.push(`狼人袭击票：${wolfVotes.map((event) => {
        const target = eventData<{ targetId?: string }>(event)?.targetId;
        return `${nameOf(state.players, event.playerId)} → ${nameOf(state.players, target)}`;
      }).join("，")}。`);
    for (const type of ["wolfChoice", "inspect", "potion", "guardSaved", "guardPierced"]) {
      for (const event of events.filter((item) => item.type === type)) {
        const actor = type === "inspect" ? `预言家 ${nameOf(state.players, event.playerId)}：`
          : type === "potion" ? `女巫 ${nameOf(state.players, event.playerId)}：` : "";
        night.push(actor + event.text);
      }
    }

    const speeches = events.filter((event) => event.type === "speech");
    if (speeches.length)
      day.push(`${speeches.length} 人次完成公开发言：${speeches.map((event) => nameOf(state.players, event.playerId)).join("、")}。`);
    for (const event of events) {
      if (event.type === "sheriff" && /开始|上警|当选|没有警长|继续竞选|决定从/.test(event.text))
        day.push(event.text);
      if (event.type === "wolfBomb" && event.audience !== "public") continue;
      if (["tie", "votes", "exile", "hunterTrigger", "hunterShoot", "wolfBomb", "badge"].includes(event.type))
        day.push(event.text);
    }
    const lastWords = events.filter((event) => event.type === "lastWords");
    if (lastWords.length)
      day.push(`${lastWords.map((event) => nameOf(state.players, event.playerId)).join("、")} 发表放逐遗言。`);

    const result = events.find((event) => event.type === "result");
    const outcome = result?.text ?? (round < state.round ? "本轮结束，进入下一夜。" : "本局在此刻落幕。");
    days.push({
      round,
      title: `第 ${round} 夜 · 第 ${round} 日`,
      night: night.length ? night : ["本夜无额外行动记录。"],
      day: day.length ? day : ["本日没有公开发言或投票记录。"],
      outcome,
    });
  }
  return days;
}

export function buildPostgameAnalysis(state: State): PostgameAnalysis {
  if (state.stage !== "finished" || !state.result)
    throw new Error("只有已结束的对局才能生成赛后复盘");

  const players = new Map(state.players.map((player) => [player.id, player]));
  const stats = new Map(state.players.map((player) => [player.id, emptyStats()]));
  const deaths = deathInfo(state);
  const foolRevealed = new Set(
    state.events
      .filter((event) => event.type === "exile" && eventData<{ foolReveal?: boolean }>(event)?.foolReveal)
      .map((event) => eventData<{ exiled?: string }>(event)?.exiled)
      .filter((id): id is string => !!id),
  );

  for (const event of state.events) {
    const actor = event.playerId ? players.get(event.playerId) : undefined;
    const stat = actor ? stats.get(actor.id) : undefined;
    if (event.type === "speech" && stat) stat.speeches++;
    if (event.type === "sealedVote" && actor && stat) {
      const targetId = eventData<{ targetId?: string | null }>(event)?.targetId;
      const target = targetId ? players.get(targetId) : undefined;
      if (!target) continue;
      stat.votes++;
      const correct = isWolf(actor.role) ? !isWolf(target.role) : isWolf(target.role);
      if (correct) stat.correctVotes++;
      else stat.wrongVotes++;
    }
    if (event.type === "inspect" && stat) {
      stat.checks++;
      if (eventData<{ alignment?: string }>(event)?.alignment === "wolf") stat.wolfChecks++;
    }
    if (event.type === "potion" && stat) {
      const data = eventData<{ potion?: string; targetId?: string | null }>(event);
      if (data?.potion === "antidote") stat.saves++;
      if (data?.potion === "poison") {
        const target = data.targetId ? players.get(data.targetId) : undefined;
        if (target && isWolf(target.role)) stat.successfulPoisons++;
      }
    }
    if (event.type === "hunterShoot" && stat) {
      const targetId = eventData<{ targetId?: string | null }>(event)?.targetId;
      const target = targetId ? players.get(targetId) : undefined;
      if (target) {
        if (isWolf(target.role)) stat.goodShots++;
        else stat.wolfShots++;
      }
    }
  }

  for (const event of state.events.filter((item) => item.type === "guardSaved")) {
    // 旧存档只记录挡刀结果，同一夜只有一次守护行动。无法唯一匹配时不推测。
    const target = eventData<{ targetId?: string }>(event)?.targetId;
    const actions = state.events.filter((item) =>
      item.round === event.round && item.type === "guard" && item.playerId &&
      (!event.playerId || item.playerId === event.playerId) &&
      (!target || eventData<{ targetId?: string }>(item)?.targetId === target),
    );
    if (actions.length !== 1) continue;
    const id = actions[0].playerId!;
    if (players.get(id)?.role === "guard") stats.get(id)!.guardSaves++;
  }

  const declarations = publicDeclarations(state.events, state.players);
  const analyses: AnalysisPlayer[] = state.players.map((player, index) => {
    const stat = stats.get(player.id)!;
    const review = seatReview(player, state.events, declarations);
    const death = deaths.get(player.id);
    const won = campOf(player.role) === "狼人阵营" ? state.result === "wolves" : state.result === "good";
    let score = 5;
    if (player.alive) score += 0.4;
    if (won) score += 1;
    score += Math.min(0.6, stat.speeches * 0.08);
    score += Math.min(2.4, stat.correctVotes * 0.8);
    score -= Math.min(1.2, stat.wrongVotes * 0.35);
    if (player.role === "seer")
      score += Math.min(1, stat.checks * 0.12 + stat.wolfChecks * 0.25);
    if (player.role === "witch") {
      score += Math.min(1.6, stat.saves * 0.8);
      score += Math.min(2.4, stat.successfulPoisons * 1.2);
    }
    if (player.role === "guard") score += Math.min(1.6, stat.guardSaves);
    score += Math.min(1.6, stat.goodShots * 1.2);
    score -= Math.min(1.6, stat.wolfShots * 1.2);
    if (player.role === "fool" && foolRevealed.has(player.id)) score += 0.6;
    score = round1(clamp(score, 1, 10));

    const highlights: string[] = [];
    if (won) highlights.push("阵营获胜");
    if (player.alive) highlights.push("存活至终局");
    if (stat.correctVotes)
      highlights.push(isWolf(player.role) ? `投票命中好人 ${stat.correctVotes} 次` : `投票命中狼人 ${stat.correctVotes} 次`);
    if (stat.wolfChecks) highlights.push(`查验确认狼人 ${stat.wolfChecks} 次`);
    if (stat.saves) highlights.push(`解药救人 ${stat.saves} 次`);
    if (stat.successfulPoisons) highlights.push(`毒药命中狼人 ${stat.successfulPoisons} 次`);
    if (stat.guardSaves) highlights.push(`守护挡刀 ${stat.guardSaves} 次`);
    if (stat.goodShots) highlights.push(`技能带走狼人 ${stat.goodShots} 名`);
    if (death) highlights.push(`第 ${death.round} 轮${death.cause}`);

    const fate = player.alive
      ? "最终存活"
      : death
        ? `第 ${death.round} 轮${death.cause}`
        : "最终出局";
    const voteText = stat.votes
      ? `全场有效投票 ${stat.votes} 次，${isWolf(player.role) ? "命中好人" : "命中狼人"} ${stat.correctVotes} 次。`
      : "全场没有留下有效投票。";
    const summary = `${displayName(player)} 以${ROLE_NAMES[player.role]}身份入场，${fate}。${roleSummary(player, stat, foolRevealed.has(player.id))}${voteText}`;

    return {
      id: player.id,
      seat: player.seat ?? index + 1,
      name: displayName(player),
      portrait: player.portrait,
      color: player.color,
      brand: player.agent?.brand ?? null,
      role: player.role,
      roleName: ROLE_NAMES[player.role],
      camp: campOf(player.role),
      alive: player.alive,
      deathRound: death?.round ?? null,
      deathCause: death?.cause ?? null,
      score,
      grade: gradeOf(score),
      summary,
      highlights: highlights.slice(0, 5),
      diary: buildDiary(state, player.id),
      review,
      quality: seatQuality(state, player.id, review, stat),
      stats: stat,
    };
  }).sort((a, b) => b.score - a.score || a.seat - b.seat);

  const totalSpeeches = state.events.filter((event) => event.type === "speech").length;
  const quality = sumQuality(analyses.map(p => p.quality));
  const resultLabel = RESULT_LABELS[state.result];
  const summary = `本局采用${victory[state.limits.winRule ?? DEFAULT_WIN_RULE].label}规则。${state.players.length} 位玩家共同完成 ${state.round} 轮赛程，产生 ${totalSpeeches} 人次公开发言与 ${quality.votes} 张非弃权放逐票。${resultLabel}。${state.result === "aborted" ? "本局未产生阵营胜负，评分仅用于复盘已发生的决策。" : "下列评分依据完整身份、夜间行动和投票结果事后计算，不等于模型自评。"}`;

  return {
    gameId: state.id,
    mode: state.mode,
    createdAt: state.createdAt,
    result: state.result,
    resultLabel,
    rounds: state.round,
    summary,
    quality,
    scoringNote: "评分口径：好人投票命中狼人、狼人投票命中好人、技能命中与阵营获胜会加分；误投会扣分。称号按分数分档。所有判断均使用终局身份与完整记录。",
    days: buildDays(state),
    players: analyses,
  };
}
