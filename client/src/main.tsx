import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "@fontsource-variable/fraunces";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource/zcool-xiaowei/chinese-simplified-400.css";
import type { view, Role, Event, Audit } from "../../server/engine";
import { naturalSeats, publicViewpoint } from "./viewpoint";
import { VoteFlow } from "./VoteFlow";
import { ThemeProvider } from "@mui/material/styles";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import Slider from "@mui/material/Slider";
import Snackbar from "@mui/material/Snackbar";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import "./style.css";
import { playBombSting } from "./bomb-sting";
import { TheatreMusic } from "./TheatreMusic";
import { AssessmentTimeline } from "./Assessments";
import { PostgameAnalysisReport } from "./PostgameAnalysis";
import { Emphasized, mentionedIds, type SeatMention } from "./speech-mark";
import type { PostgameAnalysis } from "../../server/analysis";
import type { VoiceReview } from "../../server/review-voices";
import "./theatre-theme.css";
import { theatreTheme } from "./mui-theme";
import "./material.css";
import {
  RoleCard,
  RoleBadge,
  RoleGallery,
  IDENTITY_CARDS,
  cardImage,
  type CardVariant,
} from "./IdentityCards";
import { BRANDS, LEGACY_BRANDS, type AgentSpec } from "../../shared/agents";
type View = ReturnType<typeof view> & {
  cursor: number;
  frameCount: number;
  running: boolean;
  inFlight: boolean;
  pending: boolean;
  error: string | null;
  liveId: string;
  chapters?: { key: string; label: string; cursor: number }[];
};
type RecordItem = {
  id: string;
  createdAt: string;
  mode: string;
  round: number;
  result: string | null;
  frameCount: number;
};
type Config = {
  provider?: string;
  agents?: AgentSpec[];
  ready: boolean;
  model: string;
  priced: boolean;
  priceDate: string | null;
  rules: string[][];
};
const roles: Record<Role, string> = {
  wolf: "狼人",
  seer: "预言家",
  witch: "女巫",
  villager: "村民",
  guard: "守卫",
  hunter: "猎人",
  fool: "白痴",
  wolfKing: "白狼王",
};
const phases: Record<string, string> = {
  ready: "未开局",
  night: "夜间",
  day: "白天",
  tie: "平票",
  finished: "终局",
};
const tasks: Record<string, string> = {
  wolfDiscuss: "狼人私密讨论",
  wolfVote: "狼人选择目标",
  inspect: "预言家查验",
  potion: "女巫用药",
  guard: "守卫守护",
  hunterShoot: "猎人开枪",
  wolfBomb: "白狼王是否自爆",
  speak: "公开发言",
  lastWords: "放逐遗言",
  vote: "封存选票",
  sheriffSignup: "警长竞选·上警表态",
  sheriffWithdraw: "警长竞选·退水表态",
  sheriffVote: "警长竞选·警下投票",
  sheriffDirection: "警长选择发言方向",
};
const sheriffStages: Record<string, string> = {
  signup: "上警表态",
  speak: "警上发言",
  withdraw: "退水表态",
  vote: "警下投票",
};
const results: Record<string, string> = {
  good: "好人阵营获胜",
  wolves: "狼人阵营获胜",
  draw: "本局平局",
  aborted: "对局中止",
};
const SEAT_POSITIONS: Record<number, [number, number][]> = {
  6: [
    [50, 14],
    [82, 34],
    [82, 66],
    [50, 86],
    [18, 66],
    [18, 34],
  ],
  9: [
    [36.5, 20],
    [63.5, 20],
    [82, 34],
    [82, 56],
    [76, 73],
    [50, 80],
    [24, 73],
    [18, 56],
    [18, 34],
  ],
  12: [
    [40, 19],
    [60, 19],
    [75, 26],
    [82, 40],
    [82, 56],
    [75, 70],
    [63, 79],
    [37, 79],
    [25, 70],
    [18, 56],
    [18, 40],
    [25, 26],
  ],
};
// Seat labels sit on the outward side of the ring: above/below the top and
// bottom rows, left/right of the side seats, never across the tabletop.
function stanceKind(label: string) {
  if (label.startsWith("倾向投")) return "vote";
  if (label.startsWith("查杀")) return "kill";
  if (label.startsWith("怀疑") || label.startsWith("质疑")) return "doubt";
  if (label.startsWith("信任") || label.startsWith("金水") || label.startsWith("保")) return "trust";
  if (label.startsWith("站边")) return "side";
  if (label.startsWith("关注")) return "watch";
  if (label === "暂不站边") return "hold";
  return "muted";
}
function seatSide([x, y]: [number, number]): "n" | "s" | "e" | "w" {
  if (y < 32) return "n";
  if (y > 68) return "s";
  return x >= 50 ? "e" : "w";
}
// The engine reveals the full ballot only when voting ends. During a runoff
// the top-tallied players are exactly the ones being voted again, so they get
// the red "being voted" ring without exposing any private ballot early.
function runoffVoteIds(events: { type: string; data?: unknown }[], stage: string) {
  if (stage !== "tie") return new Set<string>();
  const latest = [...events].reverse().find((e) => e.type === "votes");
  const tally = (latest?.data as { tally?: Record<string, number> } | undefined)?.tally;
  if (!tally) return new Set<string>();
  const max = Math.max(0, ...Object.values(tally));
  return new Set(
    Object.entries(tally)
      .filter(([, count]) => count === max && count > 0)
      .map(([id]) => id),
  );
}
// Conservative labels from public speech only; ambiguous statements remain unclassified.
// 提取逻辑与回归语料测试见 ./viewpoint.ts。
const ROLE_KEY: Record<string, Role> = {
  狼人: "wolf",
  预言家: "seer",
  女巫: "witch",
  守卫: "guard",
  猎人: "hunter",
  白痴: "fool",
  白狼王: "wolfKing",
  村民: "villager",
};
const ROLE_ROSTER: Record<number, { name: string; count: number }[]> = {
  6: [
    { name: "狼人", count: 2 },
    { name: "预言家", count: 1 },
    { name: "女巫", count: 1 },
    { name: "村民", count: 2 },
  ],
  9: [
    { name: "狼人", count: 3 },
    { name: "预言家", count: 1 },
    { name: "女巫", count: 1 },
    { name: "猎人", count: 1 },
    { name: "村民", count: 3 },
  ],
  12: [
    { name: "狼人", count: 4 },
    { name: "预言家", count: 1 },
    { name: "女巫", count: 1 },
    { name: "猎人", count: 1 },
    { name: "白痴", count: 1 },
    { name: "村民", count: 4 },
  ],
};
const WOLF_KING_ROSTER: { name: string; count: number }[] = [
  { name: "狼人", count: 3 },
  { name: "白狼王", count: 1 },
  { name: "预言家", count: 1 },
  { name: "女巫", count: 1 },
  { name: "猎人", count: 1 },
  { name: "守卫", count: 1 },
  { name: "村民", count: 4 },
];
function rosterFor(size: number, board?: string) {
  if (board === "wolfKing") return WOLF_KING_ROSTER;
  return ROLE_ROSTER[size] ?? ROLE_ROSTER[6];
}
async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "本地服务请求失败");
  return d;
}
type RitualStep = { key: string; title: string; prompt: string; role?: string; icon?: string };
function RulesQuickStart() {
  return (
    <section className="rules-quick-start" aria-label="三步看懂对局">
      <h3>三步看懂这一局</h3>
      <ol>
        <li><b>入夜</b><span>玩家各自行动；天亮只公布离席情况，不揭晓身份或死因。</span></li>
        <li><b>白天</b><span>存活玩家依次发言、同时投票；平票时按详细规则加赛。</span></li>
        <li><b>胜负</b><span>狼人全部出局则好人胜；狼人不少于其他存活玩家则狼人胜。</span></li>
      </ol>
    </section>
  );
}
// 公开视角不按秒表走完报幕，也不在结算前宣称有人倒牌或即将天亮。
// 底部状态跟真实的请求、暂停和异常走，不显示座位。上帝视角才按真实环节高亮。
function NightRitual({
  round, god, taskKind, taskLabel, activeSeat, activeName,
  inFlight, running, pending, error, startedAt,
}: {
  round: number; god: boolean; taskKind: string | null; taskLabel: string;
  activeSeat: number | null; activeName: string; inFlight: boolean; running: boolean;
  pending: boolean; error: string | null; startedAt?: string | null; artStyle: CardVariant;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const startTime = startedAt ? Date.parse(startedAt) : NaN;
  const elapsed = Number.isFinite(startTime) ? Math.max(0, Math.floor((now - startTime) / 1000)) : null;
  const elapsedLabel = elapsed === null ? null : `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const steps = useMemo<RitualStep[]>(() => {
    const list: RitualStep[] = [
      { key: "closed", title: "天黑请闭眼", prompt: "所有人闭眼，夜晚开始", icon: "moon" },
      { key: "wolf", title: "狼人请睁眼", prompt: "确认同伴，商定今晚的刀口", role: "wolf" },
      { key: "witch", title: "女巫请睁眼", prompt: "决定是否用药，也可以保留", role: "witch" },
      { key: "seer", title: "预言家请睁眼", prompt: "选择一名玩家查验身份", role: "seer" },
    ];
    list.push({ key: "dawn", title: "等待天亮", prompt: "只公布离席情况，不公开身份或死因", icon: "sun" });
    return list;
  }, []);
  const godIndex =
    taskKind === "wolfDiscuss" || taskKind === "wolfVote" ? 1
    : taskKind === "potion" ? 2
    : taskKind === "inspect" ? 3
    : -1;
  const holding = god && godIndex < 0;
  const current = god ? godIndex : -1;
  const paused = !running && !inFlight && !pending;
  const mascot = god && !holding && current >= 0 ? steps[current]?.role : undefined;
  return (
    <div className="night-ritual" role="status" aria-live="polite" aria-label="夜晚法官报幕">
      {mascot && <img key={mascot} className="ritual-mascot" src={`/ritual/${mascot}.png`} alt="" />}
      <div className="ritual-head">
        <span className="ritual-moon"><Icon name="moon" size={19} /></span>
        <div className="ritual-title"><strong>法官报幕</strong><small>第 {round} 夜{elapsedLabel ? ` · 入夜已过 ${elapsedLabel}` : ""}</small></div>
        {god && <span className="ritual-god">上帝视角</span>}
      </div>
      <ol className="ritual-steps">
        {steps.map((s, i) => {
          const state = !god
            ? "ambient"
            : holding
              ? "done"
              : i < current
                ? "done"
                : i === current
                  ? "current"
                  : "todo";
          return (
            <li key={s.key} className={"ritual-step " + state}>
              <span className="ritual-icon">
                {s.role ? <img src={`/ritual/${s.role}.png`} alt="" draggable={false} /> : <Icon name={s.icon!} size={17} />}
              </span>
              <span className="ritual-text"><b>{s.title}</b><small>{s.prompt}</small></span>
              <span className="ritual-mark" aria-hidden="true">
                {state === "done" ? "✓" : state === "current" ? <i className="ritual-pulse" /> : null}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="ritual-foot">
        {god && holding ? (
          <span className="ritual-hold">等待下一环节<i className="ritual-breath" /></span>
        ) : error ? (
          <span className="ritual-warn">请求异常 · 等待重试</span>
        ) : paused ? (
          <span className="ritual-paused">已暂停 · 点「继续」推进</span>
        ) : (
          <span className="ritual-loading">{inFlight ? "夜间行动进行中 · 等待回应" : "夜间行动进行中 · 下一步天亮公布"}<i className="ritual-dots"><b /><b /><b /></i></span>
        )}
        {god && !holding && current >= 0 && taskKind && (
          <span className="ritual-precise">真实环节：{taskLabel}{activeSeat ? ` · ${activeSeat}号位 ${activeName}` : ""}</span>
        )}
      </div>
    </div>
  );
}
function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    cards: (
      <>
        <rect x="8" y="5" width="12" height="16" rx="2" />
        <path d="M5 17H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9" />
        <path d="m12 11 2-2 2 2-2 3Z" />
      </>
    ),
    play: <path d="m9 5 11 7-11 7Z" />,
    pause: (
      <>
        <rect x="7" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none" />
        <rect x="13.6" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none" />
      </>
    ),
    step: (
      <>
        <path d="m5 5 10 7-10 7Z" />
        <path d="M19 5v14" />
      </>
    ),
    reset: (
      <>
        <path d="M4 10a8 8 0 1 1 1 8M4 4v6h6" />
      </>
    ),
    eye: (
      <>
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    book: (
      <>
        <path d="M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3ZM12 6v15" />
      </>
    ),
    archive: (
      <>
        <path d="M4 8h16v12H4ZM3 3h18v5H3ZM9 12h6" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" />
      </>
    ),
    moon: <path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z" />,
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M20 4l-2 2M6 18l-2 2" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    menu: (
      <>
        <path d="M4 7h16" />
        <path d="M4 12h16" />
        <path d="M4 17h16" />
      </>
    ),
    gear: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="m9 3 6 0 1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Z" />
      </>
    ),
    arrow: <path d="m8 5 7 7-7 7" />,
    check: <path d="m5 12 4 4L20 5" />,
    tomb: (
      <>
        <path d="M8 21V12a4 4 0 0 1 8 0v9" />
        <path d="M6 21h12" />
        <path d="M12 14v3" />
      </>
    ),
    speech: <path d="M5 6h14v9H9l-4 3Z" />,
    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.moon}
    </svg>
  );
}
function Wolf({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 86"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="m12 8 17 14 11-4 11 4L68 8l-4 37-24 32-24-32Z"
        fill="currentColor"
        opacity=".1"
      />
      <path
        d="m12 8 17 14 11-4 11 4L68 8l-4 37-24 32-24-32ZM29 22 23 43l17 14 17-14-6-21M23 43l-7 2m41-2 7 2M40 57v20M23 43l17-5 17 5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="m27 42 7 3m12 0 7-3m-18 12h10l-5 5Z"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}
function brandFor(agent: AgentSpec | undefined, index: number) {
  return BRANDS[agent?.brand ?? LEGACY_BRANDS[index] ?? "openai"];
}
function agentLabel(player: View["players"][number], index: number) {
  return player.agent?.label ?? brandFor(undefined, index).name;
}
function Avatar({
  agent,
  index,
  color,
  dead = false,
}: {
  agent?: AgentSpec;
  index: number;
  color: string;
  dead?: boolean;
}) {
  const brand = brandFor(agent, index);
  return (
    <div
      className={"portrait agent-avatar" + (dead ? " dead" : "")}
      style={
        {
          background: brand.background,
          "--agent-accent": color,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <img src={`/icons/brands/${brand.icon}.svg`} alt="" draggable={false} />
    </div>
  );
}
// 以 requestAnimationFrame 平滑推进逐字显示：把「网络到达多少字」和「画面显示到第几字」
// 解耦，按约 60fps 匀速追向最新文本，避免模型分片忽快忽慢造成的卡顿感。
function seatMentions(players: View["players"]): SeatMention[] {
  return players.map((player, index) => {
    const seat = player.seat ?? index + 1;
    const brand = brandFor(player.agent, index);
    const aliases = [`${seat}号玩家`, `${seat}号`];
    if (seat < 10) aliases.push(`0${seat}号`);
    if (player.name) aliases.push(player.name);
    return { id: player.id, aliases, icon: `/icons/brands/${brand.icon}.svg`, background: brand.background };
  });
}
function RevealedSpeech({ text, live, seats }: { text: string; live: boolean; seats?: SeatMention[] }) {
  const chars = useMemo(() => [...text], [text]);
  const [count, setCount] = useState(live ? 0 : chars.length);
  const pos = useRef(live ? 0 : chars.length);
  useEffect(() => {
    if (!live) {
      pos.current = chars.length;
      setCount(chars.length);
      return;
    }
    pos.current = Math.min(pos.current, chars.length);
    setCount(Math.floor(pos.current));
    let raf = 0;
    const step = () => {
      const gap = chars.length - pos.current;
      if (gap <= 0) return;
      pos.current = Math.min(chars.length, pos.current + Math.min(3, Math.max(0.5, gap * 0.18)));
      setCount(Math.floor(pos.current));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [chars, live]);
  return (
    <>
      <Emphasized text={naturalSeats(live ? chars.slice(0, count).join("") : text)} seats={seats} />
      {live && <i className="stream-caret" aria-hidden="true" />}
    </>
  );
}
type DraftUpdate = {liveId: string; draft: {playerId: string; kind: string; text: string; attempt: number} | null};
const ROUND_MARKS = [1, 4, 8, 12].map((value) => ({ value, label: String(value) }));
const BUDGET_MARKS = [1, 50, 100, 150, 200].map((value) => ({ value, label: String(value) }));
function Lobby({
  config,
  mode,
  size,
  board,
  maxRounds,
  budget,
  busy,
  notice,
  artStyle,
  modal,
  records,
  onMode,
  onSize,
  onBoard,
  onRounds,
  onBudget,
  onArtStyle,
  onModal,
  onStart,
  onOpenArchive,
  onOpenRecord,
  onNotice,
}: {
  config: Config | null;
  mode: string;
  size: number;
  board: "standard" | "wolfKing";
  maxRounds: number;
  budget: number;
  busy: boolean;
  notice: string;
  artStyle: CardVariant;
  modal: string | null;
  records: RecordItem[];
  onMode: (mode: "demo" | "model") => void;
  onSize: (size: number) => void;
  onBoard: (board: "standard" | "wolfKing") => void;
  onRounds: (rounds: number) => void;
  onBudget: (calls: number) => void;
  onArtStyle: (style: CardVariant) => void;
  onModal: (modal: string | null) => void;
  onStart: () => void;
  onOpenArchive: () => void;
  onOpenRecord: (id: string) => void;
  onNotice: (text: string) => void;
}) {
  const roster = rosterFor(size, board);
  const faces = roster
    .map((item) => ROLE_KEY[item.name])
    .filter((role): role is Role => Boolean(role));
  const poolCount = config?.agents?.length ?? 0;
  const modelSeatLine =
    config?.ready && poolCount > 0
      ? `从 ${poolCount} 个候选模型随机入席 ${size} 人`
      : "尚未配置模型，可以先看演示局";
  const stylePicker = (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={artStyle}
      onChange={(_, next: CardVariant | null) => {
        if (next) onArtStyle(next);
      }}
      aria-label="身份卡画风"
      sx={{ mb: 2 }}
    >
      <ToggleButton value="flat">扁平插画</ToggleButton>
      <ToggleButton value="anime">动画插画</ToggleButton>
      <ToggleButton value="storybook">暖色绘本</ToggleButton>
    </ToggleButtonGroup>
  );
  return (
    <ThemeProvider theme={theatreTheme(false)}>
      <div className="app is-day">
        <main className="lobby">
          <section className="lobby-title" aria-label="月下疑局">
            <div className="lobby-hero-row">
              {faces.map((role, index) => (
                <span key={role} className="lobby-card" style={{ animationDelay: `${index * 0.18}s` }}>
                  <img src={cardImage(role, artStyle)} alt="" />
                </span>
              ))}
            </div>
            <h1>月下疑局</h1>
            <p className="lobby-lead">模型围坐一张圆桌，程序担任裁判。</p>
          </section>
          <nav className="lobby-nav" aria-label="首页菜单">
            <button
              type="submit"
              form="lobby-setup"
              className="is-primary"
              disabled={busy || (mode === "model" && !config?.ready)}
            >
              {busy ? "正在入席…" : "入席开演"}
            </button>
            <button type="button" onClick={() => onModal("rules")}>游戏规则</button>
            <button type="button" onClick={() => void onOpenArchive()}>本机档案</button>
            <button type="button" onClick={() => onModal("config")}>
              模型接入
              <span className={"config-dot " + (config?.ready ? "ready" : "")} />
            </button>
          </nav>
          <form
            id="lobby-setup"
            className="lobby-setup"
            onSubmit={(e) => {
              e.preventDefault();
              onStart();
            }}
          >
            <ToggleButtonGroup
              className="lobby-segment lobby-segment-mode"
              exclusive
              value={mode}
              onChange={(_, next: "demo" | "model" | null) => {
                if (next) onMode(next);
              }}
              aria-label="对局模式"
            >
              <ToggleButton value="demo">演示</ToggleButton>
              <ToggleButton value="model" disabled={!config?.ready}>真实模型</ToggleButton>
            </ToggleButtonGroup>
            <ToggleButtonGroup
              className="lobby-segment lobby-segment-size"
              exclusive
              value={board === "wolfKing" ? "wolfKing" : size}
              onChange={(_, next: number | "wolfKing" | null) => {
                if (next === "wolfKing") {
                  onSize(12);
                  onBoard("wolfKing");
                } else if (next) {
                  onSize(next);
                  onBoard("standard");
                }
              }}
              aria-label="局内人数"
            >
              {[6, 9, 12].map((n) => (
                <ToggleButton key={n} value={n}>{n} 人</ToggleButton>
              ))}
              <ToggleButton value="wolfKing">白狼王</ToggleButton>
            </ToggleButtonGroup>
            <p className="lobby-roster">
              {roster.map((r) => `${r.name} × ${r.count}`).join(" · ")}
            </p>
            <div className="lobby-limits">
              <div className="lobby-slider">
                <div className="lobby-slider-head">
                  <span>最长轮数</span>
                </div>
                <Slider
                  className="lobby-moon-slider"
                  min={1}
                  max={12}
                  step={1}
                  marks={ROUND_MARKS}
                  valueLabelDisplay="on"
                  value={maxRounds}
                  onChange={(_, value) => onRounds(value as number)}
                  aria-label="最长轮数"
                />
              </div>
              <div className="lobby-slider">
                <div className="lobby-slider-head">
                  <span>请求预算</span>
                </div>
                <Slider
                  className="lobby-moon-slider"
                  min={1}
                  max={200}
                  step={1}
                  marks={BUDGET_MARKS}
                  valueLabelDisplay="on"
                  value={budget}
                  onChange={(_, value) => onBudget(value as number)}
                  aria-label="请求预算"
                />
              </div>
            </div>
            <p className="lobby-status">
              <span className={"config-dot " + (config?.ready ? "ready" : "")} />
              {config?.ready ? modelSeatLine : "尚未配置模型，可以先看演示局"}
            </p>
            <p className="lobby-footnote">入席仅建局，进圆桌后点击开始演出</p>
          </form>
        </main>
        <Snackbar
          open={!!notice}
          autoHideDuration={6500}
          onClose={() => onNotice("")}
          anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        >
          <Alert severity="info" variant="filled" onClose={() => onNotice("")} sx={{ fontSize: 13 }}>
            {notice}
          </Alert>
        </Snackbar>
        <Dialog
          open={modal === "rules" || modal === "identities" || modal === "config" || modal === "archive"}
          onClose={() => onModal(null)}
          fullWidth
          maxWidth={false}
          aria-label={modal === "rules" ? "完整游戏规则" : modal === "identities" ? "身份图鉴" : modal === "archive" ? "本机档案" : "模型接入"}
          slotProps={{
            paper: {
              className: "theatre-dialog lobby-dialog",
              sx: { width: modal === "rules" || modal === "identities" ? 820 : 620, maxWidth: "calc(100% - 32px)" },
            },
          }}
        >
          <IconButton className="dialog-close" aria-label="关闭" onClick={() => onModal(null)}>
            <Icon name="close" />
          </IconButton>
          <DialogContent className="dialog-body">
            {modal === "rules" && (
              <>
                <span className="eyebrow">BEFORE THE CURTAIN RISES</span>
                <h2>一张圆桌，{size} 个秘密。</h2>
                <p className="modal-intro">本剧场使用自定义 {size} 人规则，由程序裁判执行。</p>
                <RulesQuickStart />
                <div className="role-roster">
                  {roster.map((r) => (
                    <span key={r.name}>
                      {r.name} <b>× {r.count}</b>
                    </span>
                  ))}
                </div>
                <Button variant="text" onClick={() => onModal("identities")} sx={{ mt: 1, mb: 2 }}>
                  查看身份图鉴
                </Button>
                <div className="rules-list">
                  {config?.rules.map(([title, text], i) => (
                    <article key={title}>
                      <span>0{i + 1}</span>
                      <div>
                        <h3>{title}</h3>
                        <p>{text}</p>
                      </div>
                    </article>
                  ))}
                </div>
                <Button variant="contained" fullWidth onClick={() => onModal(null)} sx={{ mt: 3, minHeight: 48 }}>
                  知道了
                </Button>
              </>
            )}
            {modal === "identities" && (
              <>
                <span className="eyebrow">IDENTITY CARD COLLECTION</span>
                <h2>八种身份，八种立场。</h2>
                <p className="modal-intro">本局启用的身份见下方席位数量；实际玩家身份会在终局揭晓。</p>
                {stylePicker}
                <RoleGallery
                  variant={artStyle}
                  counts={Object.fromEntries(roster.map((r) => [ROLE_KEY[r.name], r.count]))}
                />
                <Button variant="text" onClick={() => onModal("rules")} sx={{ mt: 2 }}>
                  返回游戏规则
                </Button>
              </>
            )}
            {modal === "config" && (
              <>
                <span className="eyebrow">MODEL CONNECTION</span>
                <h2>多模型接入</h2>
                <p className="modal-intro">
                  {config?.ready ? `已配置：${config.model}` : "当前尚未配置。演示模式仍可完整运行。"}
                </p>
                <div className="config-card">
                  <Icon name="lock" />
                  <p>密钥只由本机服务端读取，不经过网页表单，也不进入玩家记忆和导出记录。</p>
                </div>
                <ol className="config-steps">
                  <li>
                    在项目目录将 <code>.env.example</code> 复制为 <code>.env</code>。
                  </li>
                  <li>
                    填写 <code>MODEL_PROVIDER=siliconflow</code>、<code>MODEL_BASE_URL</code> 和 <code>MODEL_API_KEY</code>。
                  </li>
                  <li>候选模型在 models.json 中配置；重启后回到大厅，选择“真实模型”。</li>
                </ol>
                {!!config?.agents?.length && (
                  <div className="model-pool-list">
                    {config.agents.map((agent) => (
                      <div key={agent.id}>
                        <img src={`/icons/brands/${BRANDS[agent.brand].icon}.svg`} alt="" />
                        <div>
                          <b>{agent.label}</b>
                          <code>{agent.modelId}</code>
                        </div>
                        <span>已验证连通</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            {modal === "archive" && (
              <>
                <span className="eyebrow">LOCAL ARCHIVE</span>
                <h2>留在本机的故事</h2>
                <p className="modal-intro">历史档案只供回放，不会恢复模型调用。</p>
                {records.length === 0 ? (
                  <p className="lobby-footnote">还没有存档。入席并推进一局后，会留在这里。</p>
                ) : (
                  <List disablePadding sx={{ mt: 1, maxHeight: 450, overflow: "auto" }}>
                    {records.map((r) => (
                      <ListItemButton key={r.id} onClick={() => onOpenRecord(r.id)} sx={{ minHeight: 44, py: 1.5 }}>
                        <div>
                          <b>
                            {new Date(r.createdAt).toLocaleString("zh-CN", { hour12: false })}
                          </b>
                          <span className="archive-meta">
                            {r.mode === "demo" ? "演示机器人" : "真实模型"} · 第 {r.round} 轮 ·{" "}
                            {r.result ? results[r.result] : "未完结"}
                          </span>
                        </div>
                      </ListItemButton>
                    ))}
                  </List>
                )}
              </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </ThemeProvider>
  );
}
function App() {
  const [liveDraft, setLiveDraft] = useState<DraftUpdate | null>(null);
  const [heldSpeech, setHeldSpeech] = useState<{gameId: string; playerId: string; text: string; kind: string} | null>(null);
  const lastSpeechSeen = useRef("");
  const lastBombSeen = useRef("");
  const [bombFx, setBombFx] = useState<{ id: number; from: string; to: string } | null>(null);
  const [artStyle, setArtStyle] = useState<CardVariant>(() =>
    localStorage.getItem("theater-card-style-v2") === "anime" ? "anime" : localStorage.getItem("theater-card-style-v2") === "flat" ? "flat" : "storybook",
  );
  const [v, setV] = useState<View | null>(null),
    [config, setConfig] = useState<Config | null>(null),
    [god, setGod] = useState(false),
    [cursor, setCursor] = useState<number | null>(null),
    [recordId, setRecordId] = useState<string | null>(null),
    [modal, setModal] = useState<string | null>(null),
    [entered, setEntered] = useState(false),
    [booting, setBooting] = useState(true),
    [selected, setSelected] = useState<string | null>(null),
    [tab, setTab] = useState("record"),
    [records, setRecords] = useState<RecordItem[]>([]),
    [analysis, setAnalysis] = useState<(PostgameAnalysis & { voices: VoiceReview | null }) | null>(null),
    [analysisLoading, setAnalysisLoading] = useState(false),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [mode, setMode] = useState("demo"),
    [size, setSize] = useState(6),
    [board, setBoard] = useState<"standard" | "wolfKing">("standard"),
    [maxRounds, setMaxRounds] = useState(8),
    [budget, setBudget] = useState(120),
    [playing, setPlaying] = useState(false),
    [immersive, setImmersive] = useState(false),
    [logOpen, setLogOpen] = useState(true);
  const logRef = useRef<HTMLDivElement>(null),
    requestSerial = useRef(0),
    context = useRef(""),
    modeTouched = useRef(false),
    bootGen = useRef(0);
  context.current = `${god}:${cursor}:${recordId}`;
  const muiTheme = useMemo(() => theatreTheme(v?.stage === "night"), [v?.stage]);
  async function refresh() {
    const serial = ++requestSerial.current,
      key = context.current;
    try {
      const query = new URLSearchParams({ god: String(god) });
      if (cursor !== null) query.set("cursor", String(cursor));
      if (recordId) query.set("id", recordId);
      const next = await api<View | { lobby?: boolean }>("state?" + query);
      if (serial !== requestSerial.current || key !== context.current) return;
      if ("lobby" in next && next.lobby) {
        setEntered(false);
        setV(null);
        return;
      }
      setV(next as View);
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  useEffect(() => {
    void api<Config>("config")
      .then((c) => {
        setConfig(c);
        if (c.ready && !modeTouched.current) setMode("model");
      })
      .catch((e) => setNotice(e.message));
  }, []);
  useEffect(() => {
    let cancel = false;
    const gen = bootGen.current;
    void api<View | { lobby?: boolean }>("state")
      .then((next) => {
        if (cancel || gen !== bootGen.current || ("lobby" in next && next.lobby)) return;
        setV(next as View);
        setEntered(true);
      })
      .catch((e) => {
        if (!cancel) setNotice((e as Error).message);
      })
      .finally(() => {
        if (!cancel) setBooting(false);
      });
    return () => {
      cancel = true;
    };
  }, []);
  useEffect(() => {
    setLiveDraft(null);
    if (cursor !== null || recordId || !v || v.id !== v.liveId) return;
    const key = context.current, gameId = v.id;
    const source = new EventSource("/api/speech-stream?god=" + god);
    source.onmessage = event => {
      if (context.current !== key) return;
      try {
        const update = JSON.parse(event.data) as DraftUpdate;
        if (update.liveId !== gameId) { setLiveDraft(null); return; }
        setLiveDraft(update);
        if (!update.draft) void refresh();
      } catch { /* Ignore malformed transport events, never game actions. */ }
    };
    return () => source.close();
  }, [god, cursor, recordId, v?.id]);
  useEffect(() => {
    if (!entered) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 650);
    return () => clearInterval(timer);
  }, [god, cursor, recordId, entered]);
  useEffect(() => {
    if (cursor === null && !recordId && logRef.current)
      logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [v?.events.length, tab]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () =>
        setCursor((c) => {
          if (!v) return c;
          const next = (c ?? 0) + 1;
          if (next >= v.frameCount - 1) {
            setPlaying(false);
            return v.frameCount - 1;
          }
          return next;
        }),
      950,
    );
    return () => clearInterval(timer);
  }, [playing, v?.frameCount]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!immersive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setImmersive(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersive]);
  const replay = cursor !== null || !!recordId;
  function changeView(next: boolean) {
    setGod(next);
    if (!next) {
      if (modal === "analysis") setModal(null);
      setTab("record");
      setV((prev) =>
        prev
          ? {
              ...prev,
              events: prev.events.filter((e) => e.audience === "public"),
              players: prev.players.map((p) => {
                const { role, ...rest } = p;
                return prev.stage === "finished" ? p : rest;
              }),
              activeId: prev.stage === "night" ? null : prev.activeId,
              taskKind: prev.stage === "night" ? null : prev.taskKind,
              privateState: null,
              assessments: prev.stage === "finished" ? prev.assessments : [],
              usage:
                prev.stage === "finished"
                  ? prev.usage
                  : { ...prev.usage, byModel: undefined },
              error: prev.error
                ? "当前请求未成功，已暂停。可重试，详情见上帝视角。"
                : null,
            }
          : prev,
      );
    }
  }
  const seeking =
    !!v &&
    ((cursor !== null && cursor !== v.cursor) ||
      (recordId !== null && recordId !== v.id));
  async function control(action: string) {
    if (!v) return;
    setBusy(true);
    try {
      await api(action, { id: v.liveId });
      await refresh();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function openArchive() {
    try {
      setRecords(await api<RecordItem[]>("records"));
      setModal("archive");
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  async function openAnalysis() {
    if (!v) return;
    setAnalysisLoading(true);
    setAnalysis(null);
    try {
      const query = new URLSearchParams({ id: v.id });
      setAnalysis(await api<PostgameAnalysis & { voices: VoiceReview | null }>("analysis?" + query));
      setModal("analysis");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setAnalysisLoading(false);
    }
  }
  async function newGame() {
    bootGen.current++;
    setBusy(true);
    try {
      await api("new", { mode, rounds: maxRounds, calls: budget, size, board });
      requestSerial.current++;
      setRecordId(null);
      setCursor(null);
      setPlaying(false);
      setSelected(null);
      setModal(null);
      setEntered(true);
      setV(null);
      setNotice("新一局已入席，点击开始演出。");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function exportGame() {
    if (!v) return;
    try {
      const data = await api(
        "export?" + new URLSearchParams({ id: v.id, god: String(god) }),
      );
      const a = document.createElement("a"),
        url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        );
      a.href = url;
      a.download = `月下疑局-${v.id.slice(0, 8)}-${god ? "上帝视角-含秘密" : "普通观战"}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice("已导出当前视角的记录。");
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  useEffect(() => {
    if (!god && v?.stage !== "finished" && tab === "assessments") setTab("record");
  }, [god, v?.stage, tab]);
  useEffect(() => {
    if (modal !== "analysis" || analysis?.voices?.status !== "pending") return;
    const id = analysis.gameId;
    const timer = setInterval(() => {
      void api<PostgameAnalysis & { voices: VoiceReview | null }>("analysis?" + new URLSearchParams({ id }))
        .then(setAnalysis)
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [modal, analysis?.gameId, analysis?.voices?.status]);
  useEffect(() => {
    setHeldSpeech(null);
    const speech = v?.events.filter(e => (e.type === "speech" || e.type === "lastWords")).at(-1);
    const marker = v ? v.id + ":" + (speech?.id ?? "none") : "";
    const previous = lastSpeechSeen.current;
    lastSpeechSeen.current = marker;
    if (!v || !speech?.playerId || cursor !== null || recordId ||
        !previous.startsWith(v.id + ":") || previous === marker) return;
    setHeldSpeech({gameId: v.id, playerId: speech.playerId, text: speech.text, kind: speech.type});
    const timer = setTimeout(() => setHeldSpeech(null), 2400);
    return () => clearTimeout(timer);
  }, [v?.id, v?.events.filter(e => (e.type === "speech" || e.type === "lastWords")).at(-1)?.id, cursor, recordId]);
  useEffect(() => {
    const bomb = [...(v?.events ?? [])].reverse().find((e) => e.type === "wolfBomb" && e.audience === "public");
    const target = (bomb?.data as { targetId?: string } | undefined)?.targetId;
    const marker = v ? `${v.id}:${bomb?.id ?? "none"}` : "";
    const previous = lastBombSeen.current;
    lastBombSeen.current = marker;
    if (!v || cursor !== null || recordId || !bomb?.playerId || !target) return;
    if (!previous.startsWith(v.id + ":") || previous === marker) return;
    setBombFx({ id: bomb.id, from: bomb.playerId, to: target });
    playBombSting();
    const timer = setTimeout(() => setBombFx((current) => (current?.id === bomb.id ? null : current)), 1400);
    return () => clearTimeout(timer);
  }, [v?.id, v?.events.filter((e) => e.type === "wolfBomb" && e.audience === "public").at(-1)?.id, cursor, recordId]);
  if (!entered) {
    if (booting)
      return (
        <div className="loading">
          <Wolf size={72} />
          <h1>月下疑局</h1>
          <p>{notice || "正在打开大厅…"}</p>
        </div>
      );
    return (
      <Lobby
        config={config}
        mode={mode}
        size={size}
        board={board}
        maxRounds={maxRounds}
        budget={budget}
        busy={busy}
        notice={notice}
        artStyle={artStyle}
        modal={modal}
        records={records}
        onMode={(next) => {
          modeTouched.current = true;
          setMode(next);
        }}
        onSize={setSize}
        onBoard={setBoard}
        onRounds={setMaxRounds}
        onBudget={setBudget}
        onArtStyle={(next) => {
          setArtStyle(next);
          localStorage.setItem("theater-card-style-v2", next);
        }}
        onModal={setModal}
        onStart={() => void newGame()}
        onOpenArchive={() => void openArchive()}
        onOpenRecord={(id) => {
          setRecordId(id);
          setCursor(0);
          setPlaying(false);
          setEntered(true);
          setModal(null);
        }}
        onNotice={setNotice}
      />
    );
  }
  if (!v)
    return (
      <div className="loading">
        <Wolf size={72} />
        <h1>月下疑局</h1>
        <p>{notice || "正在布置剧场…"}</p>
      </div>
    );
  const active = v.players.find((p) => p.id === v.activeId),
    night = v.stage === "night",
    ended = v.stage === "finished",
    groupVote =
      !ended &&
      !active &&
      (v.taskKind === "vote" || v.taskKind === "sheriffVote"),
    balloting =
      !groupVote && (v.taskKind === "vote" || v.taskKind === "sheriffVote");
  const eventList = v.events
    .filter((e) => god || e.audience === "public")
    .filter((e) =>
      tab === "votes"
        ? ["votes", "tie", "exile"].includes(e.type)
        : tab === "private"
          ? e.audience !== "public"
          : e.audience === "public",
    );
  const eventGroups = eventList.reduce<{ key: string; phase: string; title: string; events: typeof eventList }[]>((groups, event) => {
    const key = `${event.round}-${event.stage}`;
    const last = groups.at(-1);
    if (last?.phase === key) last.events.push(event);
    else groups.push({
      key: `${key}-${groups.length}`,
      phase: key,
      title: event.stage === "finished" ? "终局" : event.stage === "ready" ? "开场" : `第 ${event.round} ${event.stage === "night" ? "夜" : "日"}${event.stage === "tie" ? " · 平票" : ""}`,
      events: [event],
    });
    return groups;
  }, []);
  const draft = !replay && !seeking && liveDraft?.liveId === v.id &&
    (god || ["speak", "lastWords"].includes(liveDraft.draft?.kind ?? "")) ? liveDraft.draft : null;
  const replaySpeech = replay && ["speech", "lastWords"].includes(v.events.at(-1)?.type ?? "") ? v.events.at(-1) : null;
  const focusSpeech = draft?.text ? {playerId: draft.playerId, text: draft.text, live: true, kind: draft.kind, previous: false} :
    replaySpeech?.playerId ? {playerId: replaySpeech.playerId, text: replaySpeech.text, live: false, kind: replaySpeech.type, previous: false} :
    !replay && (v.stage === "day" || v.stage === "tie") && heldSpeech?.gameId === v.id ? {...heldSpeech, live: false, previous: true} : null;
  const mentions = seatMentions(v.players);
  const namedIds = new Set(focusSpeech ? mentionedIds(naturalSeats(focusSpeech.text), mentions) : []);
  const focusPlayer = !seeking && focusSpeech ? v.players.find(p => p.id === focusSpeech.playerId) : null;
  const selectedPlayer = v.players.find((p) => p.id === selected);
  const runoffIds = runoffVoteIds(v.events, v.stage);
  const status = replay
    ? "回放中"
    : v.inFlight
      ? v.running
        ? "等待响应"
        : "已暂停，请求还在完成"
      : v.pending
        ? "已暂停，有一份响应待提交"
        : v.running
          ? "进行中"
          : v.error
            ? "异常暂停"
            : ended
              ? "已结束"
              : "已暂停";
  const seatLabel = (id?: string | null) => {
    const player = v.players.find((item) => item.id === id);
    if (!player) return "";
    const seat = player.seat ?? v.players.findIndex((item) => item.id === id) + 1;
    return `${String(seat).padStart(2, "0")} ${player.name}`;
  };
  const matchTitle = ended
    ? results[v.result!]
    : focusSpeech?.previous
      ? `刚才：${seatLabel(focusSpeech.playerId)}`
    : groupVote
      ? "正在投票中"
      : active
        ? seatLabel(active.id)
        : night
          ? "夜间行动"
          : v.stage === "ready"
            ? "等待开始"
            : v.sheriffStage
              ? "警长竞选"
              : phases[v.stage];
  const matchDetail = v.error
    ? "当前请求没有完成"
    : focusSpeech?.previous
      ? active && (v.taskKind === "speak" || v.taskKind === "lastWords")
        ? `下一位：${seatLabel(active.id)} · 正在准备发言`
        : "上一段发言"
    : groupVote
      ? v.taskKind === "sheriffVote"
        ? "警长票一起揭晓"
        : "全部选票一起揭晓"
      : active
        ? (tasks[v.taskKind ?? ""] ?? "等待行动")
        : v.sheriffStage
        ? (sheriffStages[v.sheriffStage] ?? "进行中")
        : ended
          ? "身份已公开，可以回看这一局"
          : night
            ? "夜间行动进行中"
            : v.stage === "ready"
              ? "开始后进入第 1 夜"
              : `${v.players.filter((player) => player.alive).length} 人在场`;
  const goLive = () => {
    setRecordId(null);
    setCursor(null);
    setPlaying(false);
  };
  const played = cursor ?? v.cursor;
  const chapters = v.chapters ?? [];
  let currentChapter = chapters[0]?.key ?? "";
  for (const chapter of chapters) if (chapter.cursor <= played) currentChapter = chapter.key;
  const showChapter = async (target: number) => {
    if (!replay && v.running) await control("pause");
    setPlaying(false);
    setModal(null);
    if (!recordId && target >= v.frameCount - 1) goLive();
    else setCursor(target);
  };
  const stylePicker = (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={artStyle}
      onChange={(_, next: CardVariant | null) => {
        if (!next) return;
        setArtStyle(next);
        localStorage.setItem("theater-card-style-v2", next);
      }}
      aria-label="身份卡画风"
      sx={{ mb: 2 }}
    >
      <ToggleButton value="flat">扁平插画</ToggleButton>
      <ToggleButton value="anime">动画插画</ToggleButton>
      <ToggleButton value="storybook">暖色绘本</ToggleButton>
    </ToggleButtonGroup>
  );
  return (
    <ThemeProvider theme={muiTheme}>
    <div className={"app " + (night ? "is-night" : "is-day") + (immersive ? " is-immersive" : "") + (ended ? " is-finished" : "")}>
      {immersive && (
        <button className="immersive-exit" onClick={() => setImmersive(false)} aria-label="退出沉浸观战">
          退出沉浸 <Icon name="close" size={14} />
        </button>
      )}
      <header className="masthead">
        <div className="brand">
          <div className="brand-mark">
            <img src="/favicon.png" alt="" />
          </div>
          <div>
            <h1>
              月下疑局<span>智能体狼人杀剧场</span>
            </h1>
            <p>THE AGENT WEREWOLF THEATRE</p>
          </div>
        </div>
        <nav>
          <Button
            startIcon={<Icon name="cards" />}
            aria-label="身份图鉴"
            onClick={() => setModal("identities")}
          >
            <span className="nav-label">身份图鉴</span>
          </Button>
          <Button
            startIcon={<Icon name="book" />}
            aria-label="游戏规则"
            onClick={() => setModal("rules")}
          >
            <span className="nav-label">游戏规则</span>
          </Button>
          <Button
            startIcon={<Icon name="archive" />}
            aria-label="本机档案"
            onClick={openArchive}
          >
            <span className="nav-label">本机档案</span>
          </Button>
          <Button
            startIcon={<Icon name="gear" />}
            aria-label="模型接入"
            onClick={() => setModal("config")}
          >
            <span className="nav-label">模型接入</span>
            <span className={"config-dot " + (config?.ready ? "ready" : "")} />
          </Button>
          <Button
            startIcon={<Icon name="eye" />}
            aria-label="沉浸观战"
            onClick={() => setImmersive(true)}
          >
            <span className="nav-label">沉浸观战</span>
          </Button>
        </nav>
      </header>
      <div className="subhead">
        <div className="scene-title">
          <span className="live-dot" />
          <span>{v.mode === "demo" ? "演示对局" : "模型对局"}</span>
          <span className="slash">/</span>
          <span className="muted">{v.players.length} 人局</span>
          <span className="mode-tag">
            {v.mode === "demo"
              ? "规则机器人 · 非真实 AI"
              : config?.model || "独立模型请求"}
          </span>
        </div>
        <ToggleButtonGroup
          className="view-toggle"
          exclusive
          size="small"
          value={god ? "god" : "audience"}
          onChange={(_, next: "god" | "audience" | null) => {
            if (next) changeView(next === "god");
          }}
          aria-label="观战视角"
          sx={{
            background: "#8f8c7620",
            border: "1px solid var(--edge)",
            borderRadius: "30px",
            padding: "3px",
            gap: "2px",
            "& .MuiToggleButton-root": {
              border: 0,
              borderRadius: "24px",
              px: "14px",
              py: "7px",
              gap: "6px",
              fontSize: 11,
              color: "var(--soft-ink)",
            },
            "& .MuiToggleButton-root.Mui-selected": {
              background: "var(--paper)",
              color: "var(--ink)",
              boxShadow: "0 2px 8px #30362c12",
            },
            "& .MuiToggleButton-root.Mui-selected[value='god']": {
              background: "#1f4d3a",
              color: "#fff6e2",
            },
          }}
        >
          <ToggleButton value="audience">
            <Icon name="eye" size={15} />
            普通观战
          </ToggleButton>
          <ToggleButton value="god">
            <Icon name="lock" size={14} />
            上帝视角
          </ToggleButton>
        </ToggleButtonGroup>
        {!logOpen && (
          <button className="log-toggle" onClick={() => setLogOpen(true)} aria-label="展开记录栏">
            展开记录
          </button>
        )}
        <TheatreMusic night={night} active={replay ? playing : v.running} />
      </div>
      <section className="control-bar" aria-label="对局控制">
        <div className="playback-controls">
          <Button
            variant="contained"
            startIcon={
              <Icon name={replay && playing ? "pause" : "play"} size={17} />
            }
            disabled={busy || (!replay && (ended || v.running))}
            onClick={() => {
              if (replay) {
                setPlaying(!playing);
              } else void control("run");
            }}
          >
            {replay
              ? playing
                ? "暂停"
                : "播放"
              : v.stage === "ready"
                ? "开始"
                : v.error
                  ? "重试"
                  : "继续"}
          </Button>
          {!replay && (
            <>
              <Tooltip title="暂停后不再发起新请求">
                <span>
                  <IconButton
                    aria-label="暂停"
                    onClick={() => control("pause")}
                    disabled={busy || (!v.running && !v.inFlight)}
                    sx={{
                      border: "1px solid var(--edge)",
                      background: "var(--room)",
                      color: "var(--ink)",
                    }}
                  >
                    <Icon name="pause" />
                  </IconButton>
                </span>
              </Tooltip>
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<Icon name="step" />}
                onClick={() => control("step")}
                disabled={busy || v.running || v.inFlight || ended}
                sx={{
                  borderColor: "var(--edge)",
                  background: "var(--room)",
                  color: "var(--ink)",
                }}
              >
                单步
              </Button>
            </>
          )}
          {ended && (
            <Button
              variant="outlined"
              color="inherit"
              startIcon={<Icon name="book" />}
              onClick={() => void openAnalysis()}
              disabled={analysisLoading}
              sx={{
                borderColor: "var(--edge)",
                background: "var(--room)",
                color: "var(--ink)",
              }}
            >
              {analysisLoading ? "正在整理复盘…" : "上帝赛后复盘"}
            </Button>
          )}
          {replay && !recordId && (
            <Button variant="outlined" color="inherit" onClick={goLive} className="return-live-control">
              返回现场
            </Button>
          )}
          <span className="control-separator" />
          <Button
            variant="text"
            color="inherit"
            startIcon={<Icon name="reset" />}
            onClick={() => {
              setMode(v.mode);
              setSize(v.players.length);
              setMaxRounds(v.limits.rounds);
              setBudget(v.limits.calls);
              setModal("new");
            }}
            sx={{ color: "var(--soft-ink)" }}
          >
            重新开局
          </Button>
        </div>
        <p className="usage-line">
          {v.mode === "demo"
            ? `机器人决策 ${v.usage.calls} / ${v.limits.calls}`
            : `模型请求 ${v.usage.calls} · 参考预算 ${v.limits.calls}`}
          {" · "}耗时 {(v.usage.elapsedMs / 1000).toFixed(1)} 秒
          {" · "}
          {v.mode === "demo"
            ? "Token —"
            : `Token ${(v.usage.inputTokens + v.usage.outputTokens).toLocaleString()}${v.usage.unknownUsage ? " + 未知" : ""}`}
          {v.usage.costAvailable
            ? ` · ${v.usage.unknownUsage ? "已知费用" : "费用"} ¥${v.usage.estimatedCost.toFixed(4)}`
            : ""}
        </p>
      </section>
      <main className={"theatre-layout" + (seeking ? " is-seeking" : "") + (logOpen ? "" : " log-collapsed")}>
        <section
          className={"stage-panel" + (focusPlayer ? " has-focus" : "")}
          aria-label={`${v.players.length} 人圆桌剧场`}
        >
          <div className={"stage-top" + (ended ? ` victory-${v.result}` : "")}>
            <div>
              <h2 className={ended ? "is-result" : undefined}>
                {ended ? results[v.result!] : phases[v.stage]}
                {v.round ? <span>{`第 ${v.round} 轮`}</span> : null}
              </h2>
            </div>
            <div className="alive-count">
              <span>{v.players.filter((p) => p.alive).length}</span> / {v.players.length}{" "}
              <small>在场玩家</small>
            </div>
          </div>
          {replay && (
            <div className="replay-banner">
              <Icon name="archive" size={15} />
              正在回放 · 按当时视角展示
              <button onClick={goLive}>
                返回现场 <Icon name="arrow" size={13} />
              </button>
            </div>
          )}
          <div className={"arena" + (focusPlayer ? " has-speaker" : "") + (night && !focusPlayer ? " has-ritual" : "") + (balloting ? " is-balloting" : "") + (bombFx ? " is-bombing" : "")} data-seats={v.players.length}>
            {bombFx && (
              <div className="bomb-fx" aria-hidden="true">
                <span className="bomb-flash" />
                <span className="bomb-ring" />
                <span className="bomb-ring bomb-ring-late" />
              </div>
            )}
            <div className="orbit orbit-outer" />
            <div className="orbit orbit-inner" />
            <div className="table">
              <div className="table-art" aria-hidden="true">
                <img className="table-art-day" src="/tables/table-day-village.png" alt="" draggable={false} />
                <img className="table-art-night" src="/tables/table-night-village.png" alt="" draggable={false} />
              </div>
              <div className="table-border" />
              <div className="table-center">
                <div className="celestial">
                  <Icon name={night ? "moon" : "sun"} size={37} />
                </div>
                <span className="table-kicker">
                  {v.round ? `第 ${v.round} 轮 · ${ended ? "终局" : phases[v.stage]}` : "未开局"}
                </span>
                <h3>{matchTitle}</h3>
                {groupVote && !replay && (
                  <span className={"ballot-wait" + (v.inFlight ? " is-waiting" : "")} aria-hidden="true">
                    <i className="ritual-dots"><b /><b /><b /></i>
                  </span>
                )}
                <p>{matchDetail}</p>
              </div>
              <span className="table-label">局 {v.id.slice(0, 6).toUpperCase()}</span>
            </div>
            {v.players.map((p, i) => {
              const positions =
                SEAT_POSITIONS[v.players.length] ?? SEAT_POSITIONS[6];
              const isActive = p.alive && v.activeId === p.id && !focusSpeech?.previous;
              const acting = isActive && balloting;
              const seat = p.seat ?? i + 1;
              const position = positions[seat - 1];
              const side = seatSide(position);
              const speeches = v.events.filter(e => (e.type === "speech" || e.type === "lastWords") && e.playerId === p.id && e.audience === "public");
              const byRound = [...new Set(speeches.map(e => e.round))].sort((a, b) => b - a);
              const stance = speeches.length ? publicViewpoint(speeches[speeches.length - 1].text) : "";
              const stanceVisible = stance !== "" && stance !== "观点未明确";
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setSelected(p.id);
                    setModal("player");
                  }}
                  style={
                    {
                      left: position[0] + "%",
                      top: position[1] + "%",
                      "--person": p.color,
                    } as React.CSSProperties
                  }
                  className={
                    "player player-" +
                    i +
                    " label-" +
                    side +
                    (p.role
                      ? ` identity-known role-${p.role}`
                      : " identity-hidden") +
                    (isActive ? " active" : "") +
                    (acting ? " is-acting" : "") +
                    (focusPlayer?.id === p.id ? " is-speaking" : "") +
                    (namedIds.has(p.id) ? " is-named" : "") +
                    (runoffIds.has(p.id) ? " is-voted" : "") +
                    (bombFx && (p.id === bombFx.from || p.id === bombFx.to) ? " is-bombed" : "") +
                    (!p.alive ? " eliminated" : "")
                  }
                  data-role={p.role ?? "hidden"}
                  data-side={side}
                  data-half={position[1] < 50 ? "top" : "bottom"}
                  aria-label={`${p.name}，${p.role ? roles[p.role] : "身份未公开"}，${p.alive ? "存活" : "已淘汰"}${stanceVisible ? `，公开观点${stance}` : ""}，查看身份卡与记录`}
                >
                  <div className="player-portrait">
                    <Avatar
                      agent={p.agent}
                      index={i}
                      color={p.color}
                      dead={!p.alive}
                    />
                    {p.role && (
                      <span className="player-role-card" aria-hidden="true">
                        <img src={cardImage(p.role, artStyle)} alt="" />
                      </span>
                    )}
                    <span className="seat-number">
                      {String(seat).padStart(2, "0")}
                    </span>
                    {v.sheriff === p.id && (
                      <span className="sheriff-badge" title="警长 · 选票计 1.5 票">
                        警
                      </span>
                    )}
                  </div>
                  <div className="player-label">
                    {acting && (
                      <span className="seat-action">
                        {v.taskKind === "sheriffVote" ? "正在投警长" : "正在封存选票"}
                      </span>
                    )}
                    <div className="player-name">
                      <span title={p.name}>{p.name}</span>
                    </div>
                    {ended && p.role && <span className="player-role-name">{roles[p.role]}</span>}
                    {stanceVisible && (
                      <span
                        className="public-viewpoint"
                        data-kind={stanceKind(stance)}
                        title="根据公开发言提取，可能无法识别复杂表达"
                      >
                        {stance}
                      </span>
                    )}
                  </div>
                  <span className="viewpoint-history" role="tooltip">
                    <strong className="viewpoint-model">{agentLabel(p, i)}</strong>
                    <strong>公开观点时间轴</strong>
                    {byRound.length ? byRound.map(round => {
                      const item = speeches.filter(e => e.round === round).at(-1)!;
                      return <span className="viewpoint-history-item" key={round}><b>第 {round} 天</b><span>{publicViewpoint(item.text)}</span></span>;
                    }) : <span>暂无公开发言</span>}
                    <small>根据公开发言提取，不代表真实想法</small>
                  </span>
                </button>
              );
            })}
            {night && !focusPlayer && (
              <NightRitual
                round={v.round}
                god={god}
                taskKind={v.taskKind ?? null}
                taskLabel={tasks[v.taskKind ?? ""] ?? "等待行动"}
                activeSeat={active?.seat ?? null}
                activeName={active?.name ?? ""}
                inFlight={v.inFlight}
                running={v.running}
                pending={!!v.pending}
                error={v.error}
                startedAt={!replay ? v.nightStartedAt : null}
                artStyle={artStyle}
              />
            )}
            <VoteFlow
              events={v.events}
              god={god}
              seats={v.players.map((p, i) => {
                const seat = p.seat ?? i + 1;
                const at = (SEAT_POSITIONS[v.players.length] ?? SEAT_POSITIONS[6])[seat - 1] ?? [50, 50];
                return { id: p.id, name: p.name, color: p.color, seat, x: at[0], y: at[1] };
              })}
            />
            {focusPlayer && focusSpeech && <>
              <div className="speaker-scrim" aria-hidden="true" />
              <div className={"speaker-spotlight" + (focusSpeech.kind === "lastWords" ? " is-farewell" : " is-speech") + (focusSpeech.previous ? " is-previous" : "")} key={focusPlayer.id}>
                <span className={"spotlight-status" + (focusSpeech.kind === "lastWords" ? " is-farewell" : " is-speech") + (focusSpeech.previous ? " is-previous" : "")}>
                  <Icon name={focusSpeech.kind === "lastWords" ? "tomb" : "speech"} size={18} />
                  {focusSpeech.kind === "lastWords"
                    ? (focusSpeech.previous ? "刚才遗言" : replay && !focusSpeech.live ? "回放遗言" : "遗言")
                    : (focusSpeech.previous ? "刚才发言" : replay && !focusSpeech.live ? "回放发言" : "发言")}
                  {draft?.kind === "wolfDiscuss" ? " · 狼人私聊" : ""}
                </span>
                <div className="spotlight-avatar"><Avatar agent={focusPlayer.agent} index={v.players.findIndex(p => p.id === focusPlayer.id)} color={focusPlayer.color} /></div>
                <button className="spotlight-nameplate" onClick={() => {setSelected(focusPlayer.id); setModal("player");}}>
                  <span>{String(focusPlayer.seat ?? v.players.findIndex(p => p.id === focusPlayer.id) + 1).padStart(2, "0")} 号位</span>
                  <strong>{focusPlayer.name}</strong>
                </button>
                <div className="spotlight-dialogue" role="status" aria-live="polite" aria-label={focusPlayer.name + "的台词"}>
                  <p ref={(el) => {
                    if (!el || !focusSpeech.live) return;
                    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
                    if (nearBottom) el.scrollTop = el.scrollHeight;
                  }}><RevealedSpeech key={`${focusSpeech.playerId}:${focusSpeech.live ? "live" : "done"}`} text={focusSpeech.text} live={focusSpeech.live} seats={mentions} /></p>
                </div>
              </div>
            </>}
          </div>
          <div className="stage-notice">
          <div className="seat-roster" role="list" aria-label="座位名册">
            {v.players.map((p, i) => {
              const seat = p.seat ?? i + 1;
              const justSpoke = focusSpeech?.previous && focusPlayer?.id === p.id;
              const speaking = !focusSpeech?.previous && (focusPlayer?.id === p.id || (p.alive && v.activeId === p.id && (v.taskKind === "speak" || v.taskKind === "lastWords")));
              const awaitingSpeech = focusSpeech?.previous && p.alive && v.activeId === p.id && (v.taskKind === "speak" || v.taskKind === "lastWords");
              const acting = p.alive && v.activeId === p.id && balloting;
              const state = !p.alive ? "出局" : justSpoke ? "刚发言" : speaking ? "发言" : awaitingSpeech ? "待发言" : acting ? "投票" : v.sheriff === p.id ? "警长" : "在场";
              return (
                <button
                  key={p.id}
                  type="button"
                  role="listitem"
                  className={!p.alive ? "is-dead" : speaking ? "is-speaking" : acting ? "is-acting" : v.sheriff === p.id ? "is-sheriff" : ""}
                  onClick={() => {
                    setSelected(p.id);
                    setModal("player");
                  }}
                >
                  <b>{String(seat).padStart(2, "0")}</b>
                  <span>{p.name}</span>
                  <small>{state}</small>
                </button>
              );
            })}
          </div>
          <div className="stage-footnote">
            <span>{god ? "上帝视角包含身份和夜间行动" : "观众只能看到公开信息"}</span>
            <span>本机自动保存</span>
          </div>
          </div>
        </section>
        <aside className="chronicle">
          <div className="chronicle-heading">
            <div>
              <h2>对局记录</h2>
            </div>
            <span className="event-count">{tab === "assessments" ? `${(v.assessments ?? []).length} 份` : `${eventList.length} 条`}</span>
            <button
              className="log-toggle"
              onClick={() => setLogOpen((open) => !open)}
              aria-label={logOpen ? "收起记录栏" : "展开记录栏"}
              title={logOpen ? "收起记录栏，圆桌更宽" : "展开记录栏"}
            >
              {logOpen ? "收起" : "展开"}
            </button>
          </div>
          <Tabs
            className="chronicle-tabs"
            value={tab}
            onChange={(_, next: string) => setTab(next)}
            variant="scrollable"
            scrollButtons={false}
            aria-label="对局记录分类"
            sx={{
              px: 2.5,
              "& .MuiTab-root + .MuiTab-root": { ml: 2.5 },
            }}
          >
            <Tab value="record" label="公开记录" />
            <Tab value="votes" label="投票结果" />
            {(god || ended) && <Tab value="assessments" label="判断复盘" />}
            {god && <Tab value="private" label="私密情报" />}
          </Tabs>
          <div className="log-scroll" ref={logRef} aria-live="polite">
            {tab === "assessments" && (god || ended) && <AssessmentTimeline snapshots={seeking ? [] : v.assessments ?? []} players={v.players} round={v.round} />}
            {tab !== "assessments" && !eventList.length && (
              <div className="empty-log">
                <Icon name={tab === "private" ? "lock" : "book"} size={30} />
                <p>
                  {tab === "votes"
                    ? "选票还没有揭晓"
                    : tab === "private"
                      ? "还没有私密行动"
                      : "还没有公开记录"}
                </p>
                <small>行动结束后写在这里</small>
              </div>
            )}
            {tab !== "assessments" && eventGroups.map((group) => (
              <section className="log-phase" key={group.key} aria-label={group.title}>
                <h3 className="log-phase-title">{group.title}<span>{group.events.length} 条</span></h3>
                {group.events.map((e) => <EventCard key={e.id} event={e} players={v.players} />)}
              </section>
            ))}
          </div>
          <div className="referee">
            <div>
              <span className={"status-light " + (v.running ? "on" : "")} />
              <b>裁判</b>
              <span>{status}</span>
            </div>
            <p>
              {v.error ??
                (v.pending
                  ? "当前响应已保留，继续或单步后提交。"
                  : replay
                    ? "回放不会发起模型请求。"
                    : v.inFlight
                      ? "当前仅有 1 个请求在进行，暂停将停止后续调度。"
                      : `第 ${v.round} / ${v.limits.rounds} 轮`)}
            </p>
            {v.error && !replay && (
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                onClick={() => control("step")}
                disabled={busy || v.inFlight}
                sx={{
                  mt: 1,
                  borderColor: "var(--edge)",
                  color: "var(--accent)",
                }}
              >
                重试当前行动
              </Button>
            )}
          </div>
        </aside>
      </main>
      <section className="timeline">
        {chapters.length > 0 && (
          <div className="chapter-rail" role="tablist" aria-label="回放章节">
            {chapters.map((chapter) => (
              <button
                key={chapter.key}
                type="button"
                role="tab"
                aria-selected={chapter.key === currentChapter}
                className={chapter.key === currentChapter ? "is-current" : ""}
                onClick={() => void showChapter(chapter.cursor)}
              >
                {chapter.label}
              </button>
            ))}
          </div>
        )}
        <div className="timeline-scrub">
          <Button
            variant="text"
            color="inherit"
            size="small"
            startIcon={<Icon name="archive" size={15} />}
            onClick={() => void showChapter(0)}
          >
            开头
          </Button>
          <Slider
            aria-label="回放事件位置"
            min={0}
            max={Math.max(0, v.frameCount - 1)}
            value={cursor ?? v.cursor}
            valueLabelDisplay="auto"
            onChange={(_, value) => {
              if (v.running) void control("pause");
              setModal(null);
              setPlaying(false);
              setCursor(Number(value));
            }}
            sx={{ flex: 1, minWidth: 60, color: "var(--accent)" }}
          />
          <span>
            {(cursor ?? v.cursor) + 1} / {v.frameCount}
          </span>
          <Button
            variant="text"
            color="inherit"
            size="small"
            startIcon={<Icon name="download" size={14} />}
            onClick={exportGame}
          >
            导出{god ? "上帝视角" : "公开记录"}
          </Button>
        </div>
      </section>
      <footer className="page-footer">
        <span>{v.players.length} 个座位各自决策</span>
        <span>
          {v.mode === "demo"
            ? "演示对局不调用模型接口。"
            : "继续会一直推进，直到终局、暂停或请求失败。"}
        </span>
      </footer>
      <Snackbar
        open={!!notice}
        autoHideDuration={6000}
        onClose={() => setNotice("")}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          severity="info"
          variant="filled"
          onClose={() => setNotice("")}
          sx={{ fontSize: 12 }}
        >
          {notice}
        </Alert>
      </Snackbar>
      <Dialog
        open={!!modal}
        onClose={() => setModal(null)}
        fullWidth
        maxWidth={false}
        aria-label={modal === "rules" ? "完整游戏规则" : modal === "analysis" ? "上帝赛后复盘" : "剧场详情"}
        slotProps={{
          paper: {
            className: "theatre-dialog" + (night ? " is-night" : ""),
            sx: {
              width:
                modal === "analysis" ? 980 : modal === "rules" || modal === "identities" ? 820 : 620,
              maxWidth: "calc(100% - 32px)",
            },
          },
          backdrop: {
            sx: {
              backgroundColor: "#29372c66",
              backdropFilter: "blur(10px)",
            },
          },
        }}
      >
        <IconButton
          className="dialog-close"
          aria-label="关闭"
          onClick={() => setModal(null)}
        >
          <Icon name="close" />
        </IconButton>
        <DialogContent className="dialog-body">
            {modal === "identities" && (
              <>
                <span className="eyebrow">IDENTITY CARD COLLECTION</span>
                <h2>八种身份，八种立场。</h2>
                <p className="modal-intro">
                  狼人、女巫、预言家、村民、守卫、猎人、白痴、白狼王。实际玩家身份按观战视角展示。
                </p>
                {stylePicker}
                <RoleGallery variant={artStyle} />
                <Button variant="text" onClick={() => setModal("rules")} sx={{ mt: 2 }}>
                  返回游戏规则
                </Button>
              </>
            )}
            {modal === "analysis" && (
              analysis
                ? <PostgameAnalysisReport report={analysis} voices={analysis.voices} />
                : <div className="analysis-loading"><span className="ritual-breath" /><p>正在读取完整存档并整理赛程…</p></div>
            )}
            {modal === "rules" && (
              <>
                <span className="eyebrow">BEFORE THE CURTAIN RISES</span>
                <h2>一张圆桌，{v.players.length} 个秘密。</h2>
                <p className="modal-intro">
                  本剧场使用自定义 {v.players.length} 人规则，由程序裁判执行。
                </p>
                <RulesQuickStart />
                <div className="role-roster">
                  {rosterFor(v.players.length, v.board).map((r) => (
                    <span key={r.name}>
                      {r.name} <b>× {r.count}</b>
                    </span>
                  ))}
                </div>
                <Button variant="text" onClick={() => setModal("identities")} sx={{ mt: 1, mb: 2 }}>
                  查看身份图鉴
                </Button>
                <div className="rules-list">
                  {config?.rules.map(([title, text], i) => (
                    <article key={title}>
                      <span>0{i + 1}</span>
                      <div>
                        <h3>{title}</h3>
                        <p>{text}</p>
                      </div>
                    </article>
                  ))}
                </div>
                <Button
                  variant="contained"
                  fullWidth
                  endIcon={<Icon name="arrow" size={16} />}
                  onClick={() => {
                    localStorage.setItem("theater-rules-v1", "yes");
                    setModal(null);
                  }}
                  sx={{ mt: 3 }}
                >
                  已了解，进入剧场
                </Button>
              </>
            )}
            {modal === "new" && (
              <>
                <span className="eyebrow">A NEW STORY</span>
                <h2>重新拉开帷幕</h2>
                <p className="modal-intro">
                  本局已自动存入本机档案。新局会独立随机抽取 {size} 个不同
                  Agent、分配座位人物和身份。
                </p>
                <ToggleButtonGroup
                  exclusive
                  value={mode}
                  onChange={(_, next: "demo" | "model" | null) => {
                    if (next) setMode(next);
                  }}
                  aria-label="对局模式"
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 1.5,
                    my: 3,
                    "& .MuiToggleButton-root": {
                      flexDirection: "column",
                      alignItems: "flex-start",
                      justifyContent: "center",
                      textAlign: "left",
                      gap: "3px",
                      p: "16px 14px",
                      border: "1px solid var(--edge)",
                      borderRadius: "14px",
                      background: "var(--room)",
                      color: "var(--ink)",
                      "& b": { fontSize: 13, fontWeight: 600 },
                      "& span": {
                        fontSize: 10,
                        fontWeight: 400,
                        lineHeight: 1.5,
                        color: "var(--soft-ink)",
                      },
                    },
                    "& .MuiToggleButton-root.Mui-selected": {
                      borderColor: "var(--accent)",
                      background: "#80a38720",
                      color: "var(--ink)",
                    },
                  }}
                >
                  <ToggleButton value="demo">
                    <b>演示模式</b>
                    <span>规则机器人，不消耗接口额度</span>
                  </ToggleButton>
                  <ToggleButton value="model" disabled={!config?.ready}>
                    <b>真实模型</b>
                    <span>
                      {config?.ready
                        ? `从 ${config.agents?.length ?? 6} 个模型随机选 ${size}`
                        : "尚未配置 · 查看模型接入"}
                    </span>
                  </ToggleButton>
                </ToggleButtonGroup>
                <ToggleButtonGroup
                  exclusive
                  value={board === "wolfKing" ? "wolfKing" : size}
                  onChange={(_, next: number | "wolfKing" | null) => {
                    if (next === "wolfKing") {
                      setSize(12);
                      setBoard("wolfKing");
                    } else if (next) {
                      setSize(next);
                      setBoard("standard");
                    }
                  }}
                  aria-label="局内人数"
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "repeat(2, 1fr)",
                    gap: 1.5,
                    mb: 3,
                    "& .MuiToggleButton-root": {
                      flexDirection: "column",
                      alignItems: "flex-start",
                      justifyContent: "center",
                      textAlign: "left",
                      gap: "3px",
                      p: "14px 12px",
                      border: "1px solid var(--edge)",
                      borderRadius: "14px",
                      background: "var(--room)",
                      color: "var(--ink)",
                      "& b": { fontSize: 13, fontWeight: 600 },
                      "& span": {
                        fontSize: 10,
                        fontWeight: 400,
                        lineHeight: 1.5,
                        color: "var(--soft-ink)",
                      },
                    },
                    "& .MuiToggleButton-root.Mui-selected": {
                      borderColor: "var(--accent)",
                      background: "#80a38720",
                      color: "var(--ink)",
                    },
                  }}
                >
                  {[6, 9, 12].map((n) => (
                    <ToggleButton key={n} value={n}>
                      <b>{n} 人场</b>
                      <span>
                        {ROLE_ROSTER[n]
                          .map((r) => `${r.name === "村民" ? "民" : r.name[0]}${r.count}`)
                          .join(" ")}
                      </span>
                    </ToggleButton>
                  ))}
                  <ToggleButton value="wolfKing">
                    <b>白狼王</b>
                    <span>3狼1王 · 预女猎守 · 4民</span>
                  </ToggleButton>
                </ToggleButtonGroup>
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 2,
                    mt: 1,
                  }}
                >
                  <TextField
                    label="最长轮数"
                    type="number"
                    size="small"
                    value={maxRounds}
                    onChange={(e) => setMaxRounds(Number(e.target.value))}
                    slotProps={{ htmlInput: { min: 1, max: 12 } }}
                  />
                  <TextField
                    label="本局请求预算"
                    type="number"
                    size="small"
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    slotProps={{ htmlInput: { min: 1, max: 200 } }}
                  />
                </Box>
                <p className="help">
                  请求预算包含非法输出的重试，只作为用量参考。超出预算仍会继续演出；达到轮数上限时会中止本局，不会因此改判胜负。
                </p>
                <Button
                  variant="contained"
                  fullWidth
                  endIcon={<Icon name="arrow" size={16} />}
                  disabled={busy}
                  onClick={newGame}
                  sx={{ mt: 2.5 }}
                >
                  {board === "wolfKing" ? "开一局白狼王" : `让 ${size} 位玩家入席`}
                </Button>
              </>
            )}
            {modal === "config" && (
              <>
                <span className="eyebrow">MODEL CONNECTION</span>
                <h2>多模型接入</h2>
                <p className="modal-intro">
                  {config?.ready
                    ? `已配置：${config.model}`
                    : "当前尚未配置。演示模式仍可完整运行。"}
                </p>
                <div className="config-card">
                  <Icon name="lock" />
                  <p>
                    密钥只由本机服务端读取，不经过网页表单，也不进入玩家记忆和导出记录。
                  </p>
                </div>
                <ol className="config-steps">
                  <li>
                    在项目目录将 <code>.env.example</code> 复制为{" "}
                    <code>.env</code>。
                  </li>
                  <li>
                    填写 <code>MODEL_PROVIDER=siliconflow</code>、
                    <code>MODEL_BASE_URL</code> 和 <code>MODEL_API_KEY</code>
                    。地址以服务商给定的 API 基础路径为准，例如包含{" "}
                    <code>/v1</code>。
                  </li>
                  <li>
                    候选模型在 models.json
                    中配置；重启后重新开局，选择“真实模型”。
                  </li>
                </ol>
                <p className="help">
                  每局按所选人数随机抽不同模型，各玩家独立请求。单次超时
                  45 秒，正文上限 2400 Token；实际用量以接口返回为准。
                </p>
                {!!config?.agents?.length && (
                  <div className="model-pool-list">
                    {config.agents.map((agent) => (
                      <div key={agent.id}>
                        <img
                          src={`/icons/brands/${BRANDS[agent.brand].icon}.svg`}
                          alt=""
                        />
                        <div>
                          <b>{agent.label}</b>
                          <code>{agent.modelId}</code>
                        </div>
                        <span>已验证连通</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="price-note">
                  {config?.priced
                    ? `费用单价已配置，核验日期 ${config.priceDate}。估算不等于账单。`
                    : "未配置可靠价格，不显示估算费用。Token 以接口返回值为准；未返回时标记未知。"}
                </div>
              </>
            )}
            {modal === "archive" && (
              <>
                <span className="eyebrow">LOCAL ARCHIVE</span>
                <h2>留在本机的故事</h2>
                <p className="modal-intro">
                  每次推进自动保存。历史档案仅供回放，不会恢复模型调用。
                </p>
                <List
                  disablePadding
                  sx={{
                    mt: 2.5,
                    maxHeight: 450,
                    overflow: "auto",
                    "& .MuiListItemButton-root": {
                      px: 1,
                      py: 1.8,
                      gap: 1.5,
                      justifyContent: "space-between",
                      borderBottom: "1px solid var(--edge)",
                      borderRadius: 0,
                    },
                    "& b": {
                      display: "block",
                      fontSize: 12,
                      fontWeight: 600,
                      color: "var(--ink)",
                    },
                    "& .archive-meta": {
                      display: "block",
                      mt: 0.8,
                      fontSize: 10,
                      color: "var(--soft-ink)",
                    },
                    "& .archive-frames": {
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      fontSize: 10,
                      color: "var(--soft-ink)",
                      whiteSpace: "nowrap",
                    },
                  }}
                >
                  {records.map((r) => (
                    <ListItemButton
                      key={r.id}
                      onClick={async () => {
                        if (v?.running) await control("pause");
                        setRecordId(r.id);
                        setCursor(0);
                        setPlaying(false);
                        setEntered(true);
                        setModal(null);
                      }}
                    >
                      <div>
                        <b>
                          {new Date(r.createdAt).toLocaleString("zh-CN", {
                            hour12: false,
                          })}
                        </b>
                        <span className="archive-meta">
                          {r.mode === "demo" ? "演示机器人" : "真实模型"} · 第{" "}
                          {r.round} 轮 ·{" "}
                          {r.result ? results[r.result] : "未完结"}
                        </span>
                      </div>
                      <span className="archive-frames">
                        {r.frameCount} 帧 <Icon name="arrow" size={14} />
                      </span>
                    </ListItemButton>
                  ))}
                </List>
              </>
            )}
            {modal === "player" && selectedPlayer && (
              <>
                <div className="player-detail-head">
                  <Avatar
                    agent={selectedPlayer.agent}
                    index={v.players.findIndex((p) => p.id === selected)}
                    color={selectedPlayer.color}
                  />
                  <div>
                    <span className="eyebrow">
                      PLAYER {selectedPlayer.id.slice(1).padStart(2, "0")}
                    </span>
                    <h2>
                      {selectedPlayer.name}
                      <small>
                        {selectedPlayer.role
                          ? roles[selectedPlayer.role]
                          : "身份未公开"}
                      </small>
                    </h2>
                    <p>
                      {agentLabel(
                        selectedPlayer,
                        v.players.findIndex((p) => p.id === selected),
                      )}{" "}
                      · {selectedPlayer.style}
                    </p>
                    {selectedPlayer.agent?.modelId && (
                      <p className="agent-model-id">
                        {selectedPlayer.agent.modelId}
                      </p>
                    )}
                  </div>
                </div>
                {stylePicker}
                <div className="player-identity-panel">
                  <RoleCard role={selectedPlayer.role} variant={artStyle} />
                  <div className="identity-explanation">
                    <RoleBadge role={selectedPlayer.role} />
                    <p>
                      {selectedPlayer.role
                        ? IDENTITY_CARDS[selectedPlayer.role].summary
                        : "当前视角中该玩家身份尚未公开，终局后揭晓。"}
                    </p>
                    <small>
                      {selectedPlayer.role
                        ? god
                          ? "上帝视角 · 这份身份信息不会进入其他玩家的请求。"
                          : "终局已揭晓身份。"
                        : "公开发言中的自报身份仍是玩家说法，不会自动成为真实身份。"}
                    </small>
                  </div>
                </div>
                {selectedPlayer.agent?.modelId && (god || ended) && (
                  <div className="agent-usage-note">
                    本模型：
                    {v.usage.byModel?.[selectedPlayer.agent.modelId]?.calls ??
                      0}{" "}
                    次请求 ·{" "}
                    {(
                      (v.usage.byModel?.[selectedPlayer.agent.modelId]
                        ?.inputTokens ?? 0) +
                      (v.usage.byModel?.[selectedPlayer.agent.modelId]
                        ?.outputTokens ?? 0)
                    ).toLocaleString()}{" "}
                    Token（接口已返回的用量）
                  </div>
                )}
                {(god || ended) && <>
                  <h3 className="detail-label">每轮局势判断</h3>
                  <AssessmentTimeline snapshots={seeking ? [] : (v.assessments ?? []).filter(s => s.playerId === selected)} players={v.players} round={v.round} />
                </>}
                <h3 className="detail-label">公开发言历史</h3>
                <div className="history-list">
                  {v.events
                    .filter(
                      (e) => (e.type === "speech" || e.type === "lastWords") && e.playerId === selected,
                    )
                    .map((e) => (
                      <EventCard key={e.id} event={e} players={v.players} />
                    ))}
                  {!v.events.some(
                    (e) => (e.type === "speech" || e.type === "lastWords") && e.playerId === selected,
                  ) && (
                    <p className="help">
                      截至回放当前位置，该玩家尚未公开发言。
                    </p>
                  )}
                </div>
                {god && (
                  <>
                    <h3 className="detail-label">角色私有情报与策略摘要</h3>
                    <div className="history-list">
                      {v.events
                        .filter(
                          (e) =>
                            e.playerId === selected && e.audience !== "public",
                        )
                        .map((e) => (
                          <EventCard key={e.id} event={e} players={v.players} />
                        ))}
                      <p className="help">
                        策略摘要是模型或机器人的自述，不能自动当作事实。
                      </p>
                    </div>
                    <h3 className="detail-label">实际请求信息包 · 隔离审计</h3>
                    {v.privateState?.audits
                      .filter((a) => a.playerId === selected)
                      .map((a: Audit, i: number) => (
                        <details key={i} className="audit">
                          <summary>
                            第 {a.packet.round} 轮 · {tasks[a.kind]} ·{" "}
                            {a.modelId ?? "演示"}
                            {a.error ? " · 请求未成功" : ""}
                          </summary>
                          <pre>{JSON.stringify(a.packet, null, 2)}</pre>
                        </details>
                      ))}
                    {!v.privateState?.audits.some(
                      (a) => a.playerId === selected,
                    ) && <p className="help">该玩家尚无请求记录。</p>}
                  </>
                )}
              </>
            )}
          </DialogContent>
      </Dialog>
    </div>
    </ThemeProvider>
  );
}
function EventCard({
  event: e,
  players,
}: {
  event: Omit<Event, "audience"> & { audience: string };
  players: { id: string; name: string; color: string; seat?: number; role?: Role; alive?: boolean }[];
}) {
  const p = players.find((p) => p.id === e.playerId);
  const byId = (id: string | null) => players.find((p) => p.id === id);
  const seatChip = (id: string | null) => {
    const who = byId(id);
    if (!who) return null;
    const seat = who.seat ?? players.indexOf(who) + 1;
    return (
      <span className="seat-chip" aria-label={`${seat} 号位`}>
        {String(seat).padStart(2, "0")}
      </span>
    );
  };
  const system = [
    "welcome",
    "night",
    "dawn",
    "result",
    "reveal",
    "checkpoint",
    "voting",
    "tie",
    "exile",
  ].includes(e.type);
  const votes =
    e.type === "votes"
      ? (e.data as {
          votes: Record<string, string | null>;
          tally: Record<string, number>;
          runoff: boolean;
        })
      : null;
  return (
    <article
      className={
        "event " +
        (system ? "system-event " : "") +
        (e.audience !== "public" ? "private-event " : "") +
        (e.type === "result" ? "result-event " : "") +
        (["dawn", "votes", "exile", "tie", "wolfBomb", "hunterShoot", "hunterTrigger", "wolfVote", "inspect", "potion", "guard", "exposure"].includes(e.type) ? "key-event" : "")
      }
    >
      <div className="event-meta">
        <span>
          {e.audience !== "public" && <Icon name="lock" size={11} />}{" "}
          {p ? (
            <>
              <i style={{ background: p.color }} />
              {seatChip(p.id)}
              {p.name}
            </>
          ) : e.type === "votes" ? (
            "票箱揭晓"
          ) : (
            "裁判"
          )}
        </span>
        <time>
          {e.round
            ? `第 ${e.round} ${e.stage === "night" ? "夜" : "日"}`
            : "未开局"}
          {e.type === "strategy" ? " · 策略自述" : e.type === "lastWords" ? " · 遗言" : ""}
        </time>
      </div>
      {e.type === "reveal" && players.every((player) => player.role) ? (
        <div className="reveal-roster">
          {([
            { title: "狼人阵营", members: players.filter((player) => player.role === "wolf" || player.role === "wolfKing") },
            { title: "好人阵营", members: players.filter((player) => player.role !== "wolf" && player.role !== "wolfKing") },
          ]).map((camp) => (
            <div className="reveal-camp" key={camp.title}>
              <strong>{camp.title}</strong>
              <ul>{camp.members.map((player) => <li key={player.id}>{seatChip(player.id)}<span>{player.name}</span><b>{roles[player.role!]}</b></li>)}</ul>
            </div>
          ))}
        </div>
      ) : votes ? (
        <div className="vote-list">
          <span className="help">
            {votes.runoff ? "第二轮投票" : "第一轮投票"}
          </span>
          {Object.entries(votes.votes).map(([id, target]) => (
            <div key={id}>
              <span className="vote-who">
                {seatChip(id)}
                {byId(id)?.name}
              </span>
              <span className="vote-arrow">→</span>
              <b className="vote-target">
                {seatChip(target)}
                {byId(target)?.name ?? "弃票"}
              </b>
            </div>
          ))}
        </div>
      ) : (
        <p><Emphasized text={naturalSeats(e.text)} /></p>
      )}
    </article>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
