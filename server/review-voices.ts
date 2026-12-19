import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { modelPool } from "./catalog";
import { buildPostgameAnalysis, type PostgameAnalysis } from "./analysis";
import { validId } from "./archive-store";
import type { State } from "./engine";
import { completeChat } from "./provider";
import type { AgentSpec } from "../shared/agents";

export type VoiceReviewer = {
  id: string;
  label: string;
  modelId: string | null;
  seated: boolean;
};

export type VoiceReview = {
  status: "pending" | "ready" | "error";
  updatedAt: string;
  reviewer: VoiceReviewer | null;
  overview: string;
  days: { round: number; commentary: string }[];
  players: { id: string; commentary: string }[];
  remarks: { playerId: string; text: string; error?: string }[];
  error?: string;
};

export type ChatComplete = (agent: AgentSpec, system: string, user: string) => Promise<string>;

const jobs = new Map<string, Promise<VoiceReview | null>>();

function clip(text: string, limit: number) {
  const chars = [...text.trim()];
  return chars.length <= limit ? chars.join("") : chars.slice(0, limit).join("");
}

export const reviewing = (id: string) => jobs.has(id);
function pendingShell(): VoiceReview {
  return {
    status: "pending",
    updatedAt: new Date().toISOString(),
    reviewer: null,
    overview: "",
    days: [],
    players: [],
    remarks: [],
  };
}

function reviewerPool(state: State): AgentSpec[] {
  const pool = modelPool();
  if (pool.length) return pool;
  // All switches may have been turned off after this game started.
  const seated = new Map<string, AgentSpec>();
  for (const { agent } of state.players) {
    if (agent?.modelId) seated.set(agent.modelId, agent);
  }
  return [...seated.values()];
}

export function pickReviewer(
  seatedModelIds: readonly string[],
  pool: readonly AgentSpec[],
  random: () => number = Math.random,
): { agent: AgentSpec; seated: boolean } | null {
  const usable = pool.filter((agent) => agent.modelId);
  if (!usable.length) return null;
  const outside = usable.filter((agent) => !seatedModelIds.includes(agent.modelId!));
  const source = outside.length ? outside : usable;
  const index = Math.min(source.length - 1, Math.floor(random() * source.length));
  return { agent: source[index], seated: outside.length === 0 };
}

function reference(report: PostgameAnalysis) {
  return {
    result: report.resultLabel,
    summary: report.summary,
    scoringNote: report.scoringNote,
    days: report.days,
    players: report.players.map((player) => ({
      id: player.id,
      seat: player.seat,
      name: player.name,
      roleName: player.roleName,
      camp: player.camp,
      alive: player.alive,
      deathRound: player.deathRound,
      deathCause: player.deathCause,
      score: player.score,
      grade: player.grade,
      summary: player.summary,
      highlights: player.highlights,
      diary: player.diary.map((day) => ({
        round: day.round,
        entries: day.entries.map((entry) => ({ label: entry.label, text: clip(entry.text, 280) })),
      })),
    })),
  };
}

const reviewerSystem = [
  "你是这局狼人杀的局外点评。你没有参加游戏。",
  "下面的 JSON 是程序根据完整存档算好的事实、分数和称号，只能当作参照，不能改写死亡、投票、身份、分数或称号。",
  "请写：overview 为 2 到 4 句全局点评；days 为每一天一条 commentary，2 到 4 句，round 必须使用材料里的轮次；players 为每位玩家一条 commentary，2 到 4 句，id 必须使用材料里的座位 id，评语要顺着已有分数和称号写。",
  "不要写玩家的赛后自白，那会由他们自己说。不要使用 # 标题或列表。只返回 JSON，形如 {\"overview\":\"\",\"days\":[{\"round\":1,\"commentary\":\"\"}],\"players\":[{\"id\":\"p1\",\"commentary\":\"\"}]}。",
].join("");

function playerSystem(name: string) {
  return [
    `你就是刚刚打完这局的 ${name}。游戏已经结束，身份已经公开。`,
    "用你自己的口气说 2 到 4 句赛后想说的话：可以承认局内的谎、解释当时为什么这么做、或对结果表态。",
    "复盘时区分当时已知和终局才知道的事。顺序发言不能插话，未获发言或回应机会不能算沉默、回避；统一揭票不代表投票先后。只根据材料里你自己的经历和终局公开身份来说，不要替别人发言，不要改判。",
    "想强调一句时只用 **这几个字**。不要写 # 标题或列表。只返回 JSON：{\"text\":\"\"}。",
  ].join("");
}

function parseJson(raw: string): unknown {
  const text = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1").trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function textOf(value: unknown, limit: number) {
  return typeof value === "string" && value.trim() ? clip(value, limit) : "";
}

export function parseReviewer(raw: string, report: PostgameAnalysis): Pick<VoiceReview, "overview" | "days" | "players"> | { error: string } {
  const value = parseJson(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "点评没有形成完整 JSON" };
  const body = value as Record<string, unknown>;
  const overview = textOf(body.overview, 600);
  if (!overview) return { error: "点评缺少总述" };
  const rounds = new Set(report.days.map((day) => day.round));
  const ids = new Set(report.players.map((player) => player.id));
  const days = Array.isArray(body.days)
    ? body.days.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const round = (item as { round?: unknown }).round;
        const commentary = textOf((item as { commentary?: unknown }).commentary, 500);
        if (typeof round !== "number" || !rounds.has(round) || !commentary) return [];
        return [{ round, commentary }];
      })
    : [];
  const players = Array.isArray(body.players)
    ? body.players.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const id = (item as { id?: unknown }).id;
        const commentary = textOf((item as { commentary?: unknown }).commentary, 500);
        if (typeof id !== "string" || !ids.has(id) || !commentary) return [];
        return [{ id, commentary }];
      })
    : [];
  return { overview, days, players };
}

export function parseRemark(raw: string): string | { error: string } {
  const value = parseJson(raw);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const text = textOf((value as { text?: unknown }).text, 400);
    if (text) return text;
  }
  return { error: "赛后发言没有形成可用的话" };
}

function voicePath(dir: string, id: string) {
  if (!validId(id)) throw new Error("记录编号不合法");
  return join(dir, `${id}.voices.json`);
}

export function readVoiceReview(dir: string, id: string): VoiceReview | null {
  try {
    const data = JSON.parse(readFileSync(voicePath(dir, id), "utf8")) as { schemaVersion?: number; review?: VoiceReview };
    if (data.schemaVersion !== 1 || !data.review) return null;
    return data.review;
  } catch {
    return null;
  }
}

function writeVoiceReview(dir: string, id: string, review: VoiceReview) {
  mkdirSync(dir, { recursive: true });
  const file = voicePath(dir, id);
  writeFileSync(file + ".tmp", JSON.stringify({ schemaVersion: 1, review }), { encoding: "utf8", mode: 0o600 });
  renameSync(file + ".tmp", file);
}

export function voiceSnapshot(dir: string, id: string): VoiceReview | null {
  const saved = readVoiceReview(dir, id);
  if (saved) return saved;
  if (jobs.has(id)) return pendingShell();
  return null;
}

async function generate(state: State, dir: string, complete: ChatComplete, pool: AgentSpec[]): Promise<VoiceReview> {
  const report = buildPostgameAnalysis(state);
  const seated = state.players.map((player) => player.agent?.modelId).filter((id): id is string => !!id);
  const picked = pickReviewer(seated, pool);
  const review: VoiceReview = {
    ...pendingShell(),
    reviewer: picked
      ? { id: picked.agent.id, label: picked.agent.label, modelId: picked.agent.modelId ?? null, seated: picked.seated }
      : null,
  };
  if (!picked) {
    review.status = "error";
    review.error = "模型池里没有可请的旁观模型";
    review.updatedAt = new Date().toISOString();
    writeVoiceReview(dir, state.id, review);
    return review;
  }
  const material = JSON.stringify(reference(report));
  const [host, ...remarks] = await Promise.all([
    complete(picked.agent, reviewerSystem, material).then(
      (raw) => parseReviewer(raw, report),
      (error: unknown) => ({ error: error instanceof Error ? error.message : "点评请求失败" }),
    ),
    ...state.players.map(async (player) => {
      const card = report.players.find((item) => item.id === player.id);
      if (!player.agent?.modelId || !card) return { playerId: player.id, text: "", error: "这位玩家没有可调用的模型" };
      const user = JSON.stringify({
        you: {
          id: card.id,
          name: card.name,
          seat: card.seat,
          roleName: card.roleName,
          camp: card.camp,
          alive: card.alive,
          summary: card.summary,
          diary: card.diary.map((day) => ({
            round: day.round,
            entries: day.entries.map((entry) => ({ label: entry.label, text: clip(entry.text, 500) })),
          })),
        },
        result: report.resultLabel,
        roster: report.players.map((item) => ({ seat: item.seat, name: item.name, roleName: item.roleName, alive: item.alive })),
      });
      try {
        const parsed = parseRemark(await complete(player.agent, playerSystem(card.name), user));
        return typeof parsed === "string"
          ? { playerId: player.id, text: parsed }
          : { playerId: player.id, text: "", error: parsed.error };
      } catch (error) {
        return { playerId: player.id, text: "", error: error instanceof Error ? error.message : "赛后发言请求失败" };
      }
    }),
  ]);
  if ("error" in host) review.error = host.error;
  else {
    review.overview = host.overview;
    review.days = host.days;
    review.players = host.players;
  }
  review.remarks = remarks;
  review.status = review.overview || remarks.some((item) => item.text) ? "ready" : "error";
  review.updatedAt = new Date().toISOString();
  writeVoiceReview(dir, state.id, review);
  return review;
}

export function beginVoiceReview(
  state: State,
  dir: string,
  complete: ChatComplete = (agent, system, user) => completeChat(agent, system, user),
  pool: AgentSpec[] = reviewerPool(state),
): Promise<VoiceReview | null> {
  if (state.mode !== "model" || state.stage !== "finished" || !state.result) return Promise.resolve(null);
  const saved = readVoiceReview(dir, state.id);
  if (saved) return Promise.resolve(saved);
  const running = jobs.get(state.id);
  if (running) return running;
  const job = generate(state, dir, complete, pool).finally(() => jobs.delete(state.id));
  jobs.set(state.id, job);
  return job;
}
