/// <reference types="vite/client" />
import { DEFAULT_WIN_RULE, victory, victoryText, type WinRule } from "../../shared/victory";
import type { WolfPlan } from "../../server/wolf-plan";
import { nightRoles,type NightRole,type HostCue } from "../../shared/night-host";
import { NightAnnouncement, NightMedallion } from "./NightAnnouncement";
import type { View, DraftUpdate } from "./view-types";
import { PlayerProfile } from "./PlayerProfile";
import { agentLabel, seatMentions } from "./Avatar";
import { TableSeats, SEAT_POSITIONS } from "./TableSeats";
import { Monologues } from "./Monologues";
import { useCharacterSpeech, cachedSpeech, observeMute } from "./useCharacterSpeech";
import { speechUrl,voiceRate } from "../../shared/voices";
import { PlaybackClock } from "./playback-clock";
import { letterDelay } from "../../shared/pace";
import { StageSelect } from "./StageSelect";
import { SpeechCaption, DaySpeechReader } from "./SpeechCaption";
import { stageStyle, nightTheme } from "./stage-theme";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "@fontsource-variable/fraunces";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource/zcool-xiaowei/chinese-simplified-400.css";
import type { Role, Event } from "../../server/engine";
import { ROLE_NAMES as roles, rosterFor, type Board } from "../../shared/boards";
import { naturalSeats } from "./viewpoint";
import useMediaQuery from "@mui/material/useMediaQuery";
import { StageShow, useStageShow } from "./StageShow";
import "./stage-show.css";
import "./animated-bust.css";
import { publicAffect } from "./performance";
import { VoteFlow } from "./VoteFlow";
import { ThemeProvider } from "@mui/material/styles";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import { TheatreDialog, useExitContent } from "./TheatreDialog";
import IconButton from "@mui/material/IconButton";
import { ArchivePanel, type RecordItem } from "./Recovery";
import type { RecoveryPlan } from "../../shared/recovery";
import Slider from "@mui/material/Slider";
import Snackbar from "@mui/material/Snackbar";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { MatchSetup } from "./MatchSetup";
import { resizeSeats, type Setup, type SeatChoice } from "../../shared/lineup";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import "./style.css";
import { playBombSting } from "./bomb-sting";
import { TheatreMusic } from "./TheatreMusic";
import { AssessmentTimeline } from "./Assessments";
import { PostgameAnalysisReport } from "./PostgameAnalysis";
import { Emphasized, mentionedIds, type MentionProps } from "./speech-mark";
import type { PostgameAnalysis } from "../../server/analysis";
import type { VoiceReview } from "../../server/review-voices";
import "./theatre-theme.css";
import { theatreTheme } from "./mui-theme";
import "./material.css";
import "./stage.css";
import "./cinema.css";
import "./dialogs.css";
import { openBallot } from "./vote-flow";

// Optional local font packages. Older offline installations use system fonts.
import.meta.glob([
  "../../node_modules/@fontsource/lxgw-wenkai/index.css",
  "../../node_modules/@fontsource-variable/noto-serif-sc/index.css",
], { eager: true });
import { RoleGallery } from "./IdentityCards";
import { api, type Config } from "./api";
import { CharacterGallery } from "./CharacterGallery";
import { ModelConnections } from "./ModelConnections";
import "./cel.css";
import { LobbyAtmosphere } from "./LobbyAtmosphere";
import "./characters.css";
import "./match-setup.css";
import "./stage-select.css";
import "./review.css";
import "./recovery.css";
import "./settings.css";
import "./lobby-theme.css";
import { DataCenter } from "./DataCenter";
import "./interface.css";
import "./game-controls.css";
import "./director.css";
import { Director } from "./Director";
import "./monologues.css";
import "./motion.css";
import { LobbyV2 } from "./ui-v2/Lobby";
import { isMoonV2, moonTheatreUrl, wantsLobbyAtStartup, moonTheatreThemeStyle, theatreMaterials } from "./ui-v2/tokens";
import { lobbyDemoSetup, lobbyMatch, type LobbyMatch } from "./ui-v2/match";
import { moonViewport } from "./ui-v2/viewport";
import type { ArchiveLoadState, ArchiveNavigationState } from "./ui-v2/ArchiveWorkspace";
import { isLiveContext, confirmStart, startBlocker, replayTarget } from "./ui-v2/interaction";
import { setupBudget } from "./ui-v2/setup";
import "./ui-v2/moon.css";
import "./ui-v2/setup.css";
import "./ui-v2/theatre.css";
import "./ui-v2/theatre-material.css";
import "./ui-v2/theatre-decision.css";
import "./ui-v2/review-workspace.css";
import "./ui-v2/character-workspace.css";
import "./ui-v2/archive-workspace.css";
import "./ui-v2/polish.css";
import "./ui-v2/ux.css";
import { ReviewWorkspace } from "./ui-v2/ReviewWorkspace";
import { decisionPhase, decisionDefaultTab, currentPublicBallot, ballotOutcome, BallotResults, ExileStage, FinaleStage, IdentityReveal } from "./ui-v2/DecisionTheatre";
import { DayCastRail, dayTheatreEnabled, visibleDayTab, latestPublicSpeech } from "./ui-v2/DayTheatre";
import { NightActionPanel, nightTheatreEnabled, nightActionTitle, nightRoundRecords, latestNightAction, nightCamera, publicNightView, replaySpeechAllowed, draftSpeechAllowed } from "./ui-v2/NightTheatre";
import { SettingsCenter, type SettingProps } from "./SettingsCenter";
import { CALL_LIMIT_ERROR, parseAI } from "../../shared/ai-settings";
import { defaultSetup, readPreferences, lastGameKey, prefKey, type Preferences } from "./preferences";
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
  badgeHandover: "警徽移交或撕毁",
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
type RitualStep = { key: string; title: string; prompt: string; role?: NightRole; icon?: "moon"|"sun" };
function RulesQuickStart({ rule = DEFAULT_WIN_RULE }: { rule?: WinRule }) {
  return (
    <section className="rules-quick-start" aria-label="三步看懂对局">
      <h3>三步看懂这一局</h3>
      <ol>
        <li><b>入夜</b><span>玩家各自行动；天亮只公布离席情况，不揭晓身份或死因。</span></li>
        <li><b>白天</b><span>存活玩家依次发言、同时投票；平票时按详细规则加赛。</span></li>
        <li><b>胜负</b><span>{victoryText(rule)}</span></li>
      </ol>
    </section>
  );
}
// 公开视角不按秒表走完报幕，也不在结算前宣称有人倒牌或即将天亮。
// 底部状态跟真实的请求、暂停和异常走，不显示座位。上帝视角才按真实环节高亮。
function NightRitual({host,
  round, size, board, god, taskKind, taskLabel, activeSeat, activeName,
  inFlight, retryingRequest, running, pending, error, startedAt,
}: {
  host?:HostCue; round: number; size:number; board:Board; god: boolean; taskKind: string | null; taskLabel: string;
  activeSeat: number | null; activeName: string; inFlight: boolean; running: boolean;
  retryingRequest?: boolean; pending: boolean; error: string | null; startedAt?: string | null;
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
      ...nightRoles(size, board).map(([role,prompt]) => ({
        key: role, role, title: roles[role]+"请睁眼", prompt,
      })),
      { key: "dawn", title: "等待天亮", prompt: "只公布离席情况，不公开身份或死因", icon: "sun" },
    ];
    return list;
  }, [size, board]);
  const taskRole = taskKind === "wolfDiscuss" || taskKind === "wolfVote" ? "wolf"
    : taskKind === "inspect" ? "seer" : taskKind === "potion" ? "witch"
    : taskKind === "guard" ? "guard" : null;
  const godIndex = steps.findIndex(step => host ? step.key === (host.role ?? (host.phase==="night"?"closed":"dawn")) : step.role === taskRole);
  const holding = god && godIndex < 0 && !taskKind;
  const current = god ? godIndex : -1;
  const paused = !running && !inFlight && !pending;
  const mascot = god && !holding && current >= 0 ? (host?.icon ?? steps[current]?.role) : undefined;
  return (
    <div className="night-ritual" role="status" aria-live="polite" aria-label="夜晚法官报幕">
      {mascot && <NightMedallion key={mascot} className="ritual-mascot" icon={mascot} />}
      <div className="ritual-head">
        <span className="ritual-moon"><NightMedallion icon="moon" /></span>
        <div className="ritual-title"><strong>法官报幕</strong><small>第 {round} 夜{elapsedLabel ? ` · 入夜已过 ${elapsedLabel}` : ""}</small></div>
        {god && <span className="ritual-god">上帝视角</span>}
      </div>
      <details className="night-order"><summary>夜间流程</summary><ol className="ritual-steps">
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
                <NightMedallion icon={s.role ?? s.icon!} />
              </span>
              <span className="ritual-text"><b>{s.title}</b><small>{s.prompt}</small></span>
              <span className="ritual-mark" aria-hidden="true">
                {state === "done" ? "✓" : state === "current" ? <i className="ritual-pulse" /> : null}
              </span>
            </li>
          );
        })}
      </ol></details>
      <div className="ritual-foot">
        {god && holding ? (
          <span className="ritual-hold">等待下一环节<i className="ritual-breath" /></span>
        ) : error ? (
          <span className="ritual-warn">请求异常 · 等待重试</span>
        ) : retryingRequest ? (
          <span className="ritual-loading">连接暂时异常 · 正在自动重试</span>
        ) : paused ? (
          <span className="ritual-paused">已暂停 · 点「继续」推进</span>
        ) : (
          <span className="ritual-loading">{inFlight ? "夜间行动进行中 · 等待回应" : "夜间行动进行中 · 下一步天亮公布"}<i className="ritual-dots"><b /><b /><b /></i></span>
        )}
        {god && taskKind && (
          <span className="ritual-precise">真实环节：{taskLabel}{activeSeat ? ` · ${activeSeat}号位 ${activeName}` : ""}</span>
        )}
      </div>
    </div>
  );
}
function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    oracle: (
      <>
        <path d="M2 14Q12 2 22 14Q12 25 2 14ZM12 2v3M4 5l2 2m14-2-2 2" />
        <path d="m12 10 2.8 4-2.8 4-2.8-4Z" fill="currentColor" />
      </>
    ),
    journal: (
      <>
        <path d="M2 6q5-2 10 1v14q-5-3-10-1Zm10 15q5-3 10-1V9M5 10l4 1m-4 3 4 1" />
        <path d="m18 1 1.5 4.5L23 7l-3.5 1.5L18 13l-1.5-4.5L13 7l3.5-1.5Z" fill="currentColor" stroke="none" />
      </>
    ),
    panel: (
      <>
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="M15 4v16m-5-11-3 3 3 3" />
      </>
    ),
    rewind: <path d="M5 5v14m14-14L9 12l10 7Z" />,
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
function StageNotice({ message, close }: { message: string; close: () => void }) {
  const content = useExitContent(message);
  return <Snackbar open={!!message} autoHideDuration={6500}
    onClose={(_, reason) => { if (reason !== "clickaway") close(); }}
    anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
    <Alert severity="info" onClose={close}>{content}</Alert>
  </Snackbar>;
}

function NewGameConfirm({ open, dark, setup, config, replacesLive, autoStart, confirm, cancel, configure }: {
  open: boolean; dark: boolean; setup?: Setup; config: Config|null; replacesLive:boolean; autoStart:boolean;
  confirm: () => void; cancel: () => void; configure:()=>void;
}) {
  const paid=setup?.mode==="model";
  const budget=setup?setupBudget(setup,config):null;
  const blocker=setup?startBlocker(setup,config):"";
  return <TheatreDialog open={open} onDismiss={cancel} night={dark} aria-label={paid?"确认 AI 对局费用":"确认开启新局"}
    bodyClass="archive-panel moon-start-confirm">
      <h2>{paid?"确认 AI 对局与预算":"确认开启新局？"}</h2>
      {paid && budget && setup && <>
        <p>本局使用真实模型，{autoStart?"确认后立即开始调用。":"入席后点击开始才发起调用。"}服务商按量计费。</p>
        <dl className="moon-start-budget"><div><dt>人数 / 轮数</dt><dd>{setup.size} 人 / {setup.rounds} 轮</dd></div>
          <div><dt>请求上限</dt><dd>{setup.calls} 次</dd></div>
          <div><dt>Token 上限</dt><dd>{budget.tokens.toLocaleString("zh-CN")}</dd></div>
          <div><dt>金额上限</dt><dd>{budget.amount===undefined?"未设置金额上限": "¥"+budget.amount.toLocaleString("zh-CN",{maximumFractionDigits:6})}</dd></div></dl>
        {budget.unknown&&<p className="moon-start-warning">部分模型单价待核验，无法准确估算费用。</p>}
        <p>预算不是费用预估；已发出的请求仍可能计费，实际费用以服务商账单为准。</p>
      </>}
      {replacesLive && <p>开启新局会替换当前现场；若仍有在途请求，将取消后续推进。已保存的进度可以从本机档案恢复。</p>}
      {blocker && <p role="alert" className="moon-start-warning">{blocker}</p>}
      <footer><button onClick={cancel}>取消</button>{paid&&<button onClick={configure}>检查配置与预算</button>}
        <button className="resume-primary" disabled={!!blocker} onClick={confirm}>{paid?(autoStart?"确认并开始 AI 观战":"确认 AI 对局入席"):"开启新局"}</button></footer>
  </TheatreDialog>;
}

function Lobby({
  settings,
  onConfig,
  config,
  setup,
  quickMode,
  onSetup,
  busy,
  notice,
  modal: activeModal,
  records,
  archiveLoad,
  archiveMemory,
  onRememberArchive,
  onOpenArchiveRecord,
  onModal,
  onStart,
  onStartDemo,
  onReturnLive,
  liveMatch,
  onOpenArchive,
  onOpenStudio,
  onOpenRecord,
  onResume,
  onNotice,
}: {
  settings: SettingProps;
  onConfig: (config: Config) => void;
  config: Config | null;
  setup: Setup;
  quickMode: Setup["mode"];
  onSetup: (setup: Setup) => void;
  busy: boolean;
  notice: string;
  modal: string | null;
  records: RecordItem[];
  archiveLoad: ArchiveLoadState;
  archiveMemory?: ArchiveNavigationState;
  onRememberArchive: (state:ArchiveNavigationState)=>void;
  onOpenArchiveRecord: (id:string,cursor?:number)=>void;
  onModal: (modal: string | null) => void;
  onStart: () => void;
  onStartDemo: () => void;
  onReturnLive?: () => void;
  liveMatch: LobbyMatch | null;
  onOpenArchive: (local?: RecordItem[]) => void;
  onOpenStudio: () => void;
  onOpenRecord: (id: string, cursor?: number) => void;
  onResume: (plan: RecoveryPlan, changes: Record<string, string>) => Promise<void>;
  onNotice: (text: string) => void;
}) {
  const modal = useExitContent(activeModal);
  const dark = nightTheme(settings.prefs.theme, "lobby");
  const uiV2 = isMoonV2(window.location.search);
  const { size, board } = setup;
  const roster = rosterFor(size, board);
  return (
      <div className={uiV2 ? "moon-v2-host" : dark ? "app is-night" : "app is-day"} style={stageStyle}>
        {uiV2 ? <LobbyV2
          theme={dark ? "night" : "day"} motion={settings.prefs.motion} modal={activeModal}
          busy={busy} quickMode={quickMode} liveMatch={liveMatch}
          onToggleTheme={() => settings.update({theme: dark ? "light" : "dark"})}
          onModal={onModal} onStart={onStart} onStartDemo={onStartDemo} onReturnLive={onReturnLive}
          onOpenArchive={onOpenArchive} onOpenStudio={onOpenStudio} onOpenRecord={onOpenRecord}
        /> : <main className="lobby">
          <LobbyAtmosphere motion={settings.prefs.motion} daylight={!dark} />
          <div className="lobby-tools">
            <button type="button" onClick={() => window.location.assign(moonTheatreUrl)}>新版界面</button>
            <button type="button" onClick={() => window.location.assign("/")}>官网</button>
            <button type="button" aria-label={dark ? "切换到白天主题" : "切换到夜晚主题"}
              onClick={() => settings.update({theme: dark ? "light" : "dark"})}>
              <Icon name={dark ? "sun" : "moon"} size={18} />{dark ? "白天" : "夜晚"}
            </button>
            <button type="button" onClick={() => onModal("data")}>
              <Icon name="archive" size={18} />数据管理
            </button>
            <button type="button" onClick={() => onModal("settings")}>
              <Icon name="gear" size={18} />全局设置
            </button>
          </div>
          <section className="lobby-title" aria-label="月下疑局">
            <div className="moon-mark" aria-hidden="true"><i /></div>
            <h1>月下疑局</h1>
            <p className="lobby-lead">狼人杀 · AI 观战剧场</p>
          </section>
          <section className="lobby-setup lobby-opening" aria-label="开始观战">
            <div className="ticket-stub" aria-hidden="true">
              <img src={dark ? "/cards/wolf.webp" : "/cards/villager.webp"} alt="" />
              <span>入场券</span>
            </div>
            <div className="lobby-nav lobby-opening-actions">
              <p>{onReturnLive ? "继续当前对局" : "6 人入门局 · 随机阵容"}</p>
              <button type="button" className="is-primary" disabled={busy} onClick={onReturnLive ?? onStart}>
                {busy ? "正在入席…" : onReturnLive ? "返回现场" : quickMode === "demo" ? "观看演示局" : "快速观战"}
              </button>
              {onReturnLive && <button type="button" disabled={busy} onClick={onStart}>开启新局</button>}
              <button type="button" disabled={busy} onClick={() => onModal("setup")}>自定义对局 <Icon name="arrow" size={15} /></button>
            </div>
          </section>
          <nav className="lobby-nav lobby-links" aria-label="首页菜单">
            <button type="button" onClick={() => onModal("characters")}><Icon name="cards" />人物志</button>
            <button type="button" onClick={() => onModal("rules")}><Icon name="book" />游戏规则</button>
            <button type="button" onClick={() => void onOpenArchive()}><Icon name="archive" />本机档案</button>
          </nav>
        </main>}
        <StageNotice message={notice} close={() => onNotice("")} />
        <TheatreDialog
          open={!!activeModal && (modal === "data" || modal === "settings" || modal === "setup" || modal === "characters" || modal === "rules" || modal === "identities" || modal === "config" || modal === "archive" || modal === "studio")}
          onDismiss={() => onModal(null)} night={dark} busy={busy}
          fullWidth
          maxWidth={false}
          aria-label={modal === "data" ? "数据管理中心" : modal === "settings" ? "全局设置" : modal === "setup" ? "对局配置中心" : modal === "characters" ? "人物志" : modal === "rules" ? "完整游戏规则" : modal === "identities" ? "身份图鉴" : modal === "archive" ? (uiV2 ? "对局档案" : "本机档案") : modal === "studio" ? "制作室" : "模型接入"}
          panelClass={"lobby-dialog" + (modal === "data" ? " data-dialog" : modal === "settings" ? " settings-dialog" : "") + (modal === "characters" ? " character-dialog" + (uiV2 ? " moon-character-dialog" : "") : "") + (uiV2 && modal === "setup" ? " moon-setup-dialog" : "") + (uiV2 && modal === "archive" ? " moon-archive-dialog" : "")}
          width={modal === "data" ? 1040 : modal === "settings" ? 850 : modal === "setup" ? (uiV2 ? 1440 : 940) : modal === "characters" ? 970 : modal === "rules" || modal === "identities" ? 820 : 620}
          pageKey={modal}
        >
          {modal === "data" && <DataCenter {...settings} onConfig={onConfig} onModels={() => onModal("config")} />}
          {modal === "settings" && <SettingsCenter {...settings} onArchive={onOpenArchive} onData={() => onModal("data")} onModels={() => onModal("config")} onRules={() => onModal("rules")} />}
          {modal === "setup" && <MatchSetup initial={setup} config={config} busy={busy} onApply={onSetup}
            moonTheme={uiV2 ? (dark ? "night" : "day") : undefined} onCancel={() => onModal(null)} onConfig={onConfig} />}
          {modal === "characters" && <CharacterGallery moon={uiV2 ? { theme: dark ? "night" : "day", disabled: busy, onReturn: () => onModal(null), onArchive: () => void onOpenArchive(), onStudio: onOpenStudio, onToggleTheme: () => settings.update({theme: dark ? "light" : "dark"}), onSettings: () => onModal("settings") } : undefined}/>}
          {modal === "rules" && (
            <>
              <span className="eyebrow">BEFORE THE CURTAIN RISES</span>
              <h2>一张圆桌，{size} 个秘密。</h2>
              <p className="modal-intro">本剧场使用自定义 {size} 人规则，由程序裁判执行。</p>
              <RulesQuickStart rule={setup.winRule} />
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
                    <span>{String(i + 1).padStart(2, "0")}</span>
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
              <span className="eyebrow">月下疑局　/　角色手册</span>
              <h2>身份图鉴</h2>
              <p className="modal-intro">本局启用的身份见下方席位数量；实际玩家身份会在终局揭晓。</p>
              <RoleGallery
                counts={Object.fromEntries(roster.map((r) => [r.role, r.count]))}
              />
              <Button variant="text" onClick={() => onModal("rules")} sx={{ mt: 2 }}>
                返回游戏规则
              </Button>
            </>
          )}
          {modal === "config" && !config && <p role="status">正在读取模型配置，请确认本机服务已启动。</p>}
          {modal === "config" && config && <ModelConnections config={config} onChange={onConfig} />}
          {(modal === "archive" || modal === "studio") && <ArchivePanel key={modal} records={records} results={results} busy={busy} loadState={uiV2 ? archiveLoad : undefined} onRetry={modal === "studio" ? onOpenStudio : () => void onOpenArchive()} studio={modal === "studio"} running={modal === "studio" || (uiV2 && modal === "archive") ? liveMatch?.running : undefined}
            moon={uiV2 && modal === "archive" ? { theme: dark ? "night" : "day", active: activeModal === "archive", returnLabel: "剧场大厅",
              onReturn: () => onModal(null), onCharacters: () => onModal("characters"), onStudio: onOpenStudio, onToggleTheme: () => settings.update({theme: dark ? "light" : "dark"}), onSettings: () => onModal("settings") } : undefined}
            memory={archiveMemory} onRemember={onRememberArchive} onReplay={modal==="archive" ? onOpenArchiveRecord : onOpenRecord} onResume={onResume} onConfig={() => onModal("config")} />}
        </TheatreDialog>
      </div>
  );
}
function SceneCrossfade({ scene, enabled }: { scene: string; enabled: boolean }) {
  const [fade, setFade] = useState<{ from: string; key: string } | null>(null);
  const prev = useRef(scene);
  useEffect(() => {
    if (!enabled) {
      prev.current = scene;
      setFade(null);
      return;
    }
    if (prev.current === scene) return;
    const from = prev.current;
    prev.current = scene;
    setFade({ from, key: scene });
  }, [scene, enabled]);
  if (!enabled || !fade) return null;
  return (
    <div key={fade.key} className="scene-fade" aria-hidden="true"
      style={{ backgroundImage: `url("/stage/${fade.from}.webp")` }}
      onAnimationEnd={() => setFade(null)} />
  );
}

function App() {
  const [prefs, setPrefs] = useState(readPreferences);
  const [saved, setSaved] = useState(true);
  const uiV2 = isMoonV2(window.location.search);
  const defaultTab = uiV2 ? "speech" : "record";
  const archiveRequest = useRef(0);
  const controlLock=useRef(false);
  const [cameraHost, setCameraHost] = useState<HTMLDivElement | null>(null);
  const [proposed, setProposed] = useState<{ setup: Setup; autoStart: boolean } | null>(null);
  const [archiveMemory,setArchiveMemory]=useState<ArchiveNavigationState>();
  const [quickDraft,setQuickDraft]=useState<Setup>();
  const [replayOrigin,setReplayOrigin]=useState<"archive"|"lobby">("lobby");
  const initial = useMemo(() => defaultSetup(prefs, false), []);
  function update(patch: Partial<Preferences>) {
    setPrefs(old => ({ ...old, ...patch }));
    // Update only the changed lobby fields, preserving unrelated manual choices.
    if (patch.defaultRounds !== undefined) setMaxRounds(patch.defaultRounds);
    if (patch.defaultCalls !== undefined) setBudget(patch.defaultCalls);
    if (patch.defaultBoard !== undefined || patch.defaultMode !== undefined) {
      const next = defaultSetup({ ...prefs, ...patch }, !!config?.ready);
      if (patch.defaultBoard !== undefined) {
        setSize(next.size);
        setBoard(next.board);
      }
      if (patch.defaultMode !== undefined) {
        modeTouched.current = false;
        setMode(next.mode);
      }
      setChoices(old => resizeSeats(old, patch.defaultBoard !== undefined ? next.size : size,
        patch.defaultMode !== undefined && next.mode === "demo"));
    }
  }
  const settings = { prefs, update, saved };
  useEffect(() => {
    try { localStorage.setItem(prefKey, JSON.stringify(prefs)); setSaved(true); }
    catch { setSaved(false); }
  }, [prefs]);
  React.useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--ui-zoom", String(Number(prefs.zoom) / 100));
    root.style.setProperty("--art-light", String(prefs.brightness / 100));
    root.dataset.reading = prefs.text;
    root.dataset.motion = prefs.motion;
    root.dataset.badges = String(prefs.badges);
    root.dataset.names = String(prefs.names);
    root.dataset.theme = prefs.theme;
  }, [prefs]);
  React.useLayoutEffect(() => {
    if (!uiV2) return;
    const root = document.documentElement;
    function measure() {
      root.dataset.moonViewport = moonViewport(window.innerWidth, window.innerHeight, Number(prefs.zoom)).tokens.join(" ");
    }
    measure();
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      delete root.dataset.moonViewport;
    };
  }, [uiV2, prefs.zoom]);
  const [liveDraft, setLiveDraft] = useState<DraftUpdate | null>(null);
  const [heldSpeech, setHeldSpeech] = useState<{eventId: number; gameId: string; playerId: string; text: string; kind: string} | null>(null);
  const lastSpeechSeen = useRef("");
  const lastBombSeen = useRef("");
  const [bombFx, setBombFx] = useState<{ id: number; from: string; to: string } | null>(null);
  const [v, setV] = useState<View | null>(null),
    [config, setConfig] = useState<Config | null>(null),
    [god, setGod] = useState(prefs.god),
    [cursor, setCursor] = useState<number | null>(null),
    [recordId, setRecordId] = useState<string | null>(null),
    [modal, setModal] = useState<string | null>(null),
    [entered, setEntered] = useState(false),
    [hasLive, setHasLive] = useState(false),
    [liveUnfinished, setLiveUnfinished] = useState(false),
    [liveMatch, setLiveMatch] = useState<LobbyMatch | null>(null),
    [booting, setBooting] = useState(true),
    [selected, setSelected] = useState<string | null>(null),
    [tab, setTab] = useState(defaultTab),
    [decisionTab,setDecisionTab] = useState<{key:string;tab:string}>(),
    [records, setRecords] = useState<RecordItem[]>([]),
    [archiveLoad, setArchiveLoad] = useState<ArchiveLoadState>("ready"),
    [analysis, setAnalysis] = useState<(PostgameAnalysis & { voices: VoiceReview | null; voiceReviewAvailable?:boolean }) | null>(null),
    [analysisLoading, setAnalysisLoading] = useState(false),
    [analysisError, setAnalysisError] = useState(""),
    [reviewReturn,setReviewReturn] = useState<{gameId:string;cursor:number|null;god:boolean;eventId:number}|null>(null),
    [reviewAnchor,setReviewAnchor] = useState<{gameId:string;eventId:number}|null>(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [mode, setMode] = useState<Setup["mode"]>("demo"),
    [choices, setChoices] = useState<SeatChoice[]>([]),
    [size, setSize] = useState(initial.size),
    [board, setBoard] = useState(initial.board),
    [winRule, setWinRule] = useState<WinRule>(initial.winRule ?? DEFAULT_WIN_RULE),
    [maxRounds, setMaxRounds] = useState(initial.rounds),
    [budget, setBudget] = useState(initial.calls),
    [tokenBudget,setTokenBudget]=useState(initial.maxTokens),
    [costBudget,setCostBudget]=useState(initial.maxCny),
    [playing, setPlaying] = useState(false),
    [scrubPreview,setScrubPreview]=useState<number|null>(null),
    [immersive, setImmersive] = useState(prefs.immersive),
    [logOpen, setLogOpen] = useState(prefs.log);
  const logRef = useRef<HTMLDivElement>(null),
    requestSerial = useRef(0),
    context = useRef(""),
    modeTouched = useRef(false),
    bootGen = useRef(0);
  context.current = `${god}:${cursor}:${recordId}`;
  const dark = nightTheme(prefs.theme, entered && v ? v.stage : "lobby");
  const muiTheme = useMemo(() => theatreTheme(dark, prefs.motion, uiV2), [dark, prefs.motion, uiV2]);
  const dialogPage = useExitContent(modal);
  function enterDefaults() {
    setGod(prefs.god);
    setTab(defaultTab);
    setImmersive(prefs.immersive);
    setLogOpen(prefs.log);
  }
  useEffect(() => {
    if (!v || v.id !== v.liveId || recordId) return;
    try { localStorage.setItem(lastGameKey, v.id); } catch { /* Storage is optional. */ }
  }, [v?.id, v?.liveId, recordId]);
  // Joining an existing session must not overwrite its timing with this viewer's defaults.
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const motion = prefs.motion === "off" ? "off" : reduceMotion || prefs.motion === "simple" ? "simple" : "full";
  const pace = useMemo(() => ({
    scenes: motion, nightDetails:god, nightHost:prefs.nightHost, voice:prefs.voice, pipeline:prefs.pipeline,
    holdMs: prefs.holdMs, actionMs: prefs.actionMs, fastNight: prefs.fastNight,
    captionSpeed: prefs.stream && prefs.motion !== "off" ? Number(prefs.speed) : 0,
    showWolfChat: god && prefs.stream,
  }), [prefs.nightHost, prefs.pipeline, prefs.voice, prefs.holdMs, prefs.actionMs, prefs.fastNight, prefs.stream, prefs.motion, prefs.speed, god, motion]);
  const previousPace = useRef(pace);
  useEffect(() => {
    const changed = previousPace.current !== pace;
    previousPace.current = pace;
    if (!changed || !v || (!v.running && !v.inFlight) || !isLiveContext(v,recordId,cursor)) return;
    const timer = setTimeout(() => {
      void api("pace", { id: v.id, pace }).catch(e => setNotice(e.message));
    }, 180);
    return () => clearTimeout(timer);
  }, [pace, v?.running, v?.id, recordId, cursor]);
  useEffect(() => {
    if (!prefs.pauseOnExit || !v || v.result || !isLiveContext(v,recordId,cursor)) return;
    const pause = () => {
      void fetch("/api/pause", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: v.id }) }).catch(() => {});
    };
    window.addEventListener("pagehide", pause);
    return () => window.removeEventListener("pagehide", pause);
  }, [prefs.pauseOnExit, v?.id, v?.liveId, v?.result, recordId, cursor]);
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
        setHasLive(false);
        setLiveMatch(null);
        setV(null);
        return;
      }
      const view = next as View;
      if (!recordId && cursor === null && view.id === view.liveId) {
        setHasLive(true);
        setLiveUnfinished(!view.result);
        setLiveMatch(lobbyMatch(view));
      }
      setV(view);
    } catch (e) {
      if (serial !== requestSerial.current || key !== context.current) return;
      setNotice((e as Error).message);
    }
  }
  useEffect(() => {
    void api<Config>("config")
      .then((c) => {
        setConfig(c);
      })
      .catch((e) => setNotice(e.message));
  }, []);
  useEffect(() => {
    let cancel = false;
    const gen = bootGen.current;
    const resumeOnStartup = prefs.startup === "resume" && !wantsLobbyAtStartup(window.location.search);
    async function boot() {
      const next = await api<View | { lobby: true }>("state");
      if (cancel || gen !== bootGen.current) return;
      if (!("lobby" in next)) {
        setHasLive(true);
        setLiveUnfinished(!next.result);
        setLiveMatch(lobbyMatch(next));
        if (resumeOnStartup) {
          setV(next);
          setEntered(true);
        }
        return;
      }
      if (!resumeOnStartup) return;
      let id: string | null;
      try { id = localStorage.getItem(lastGameKey); } catch { return; }
      if (!id) return;
      const archived = await api<View>("state?id=" + encodeURIComponent(id));
      if (cancel || archived.result || archived.liveId || gen !== bootGen.current) return;
      const plan = await api<RecoveryPlan>("resume", { id });
      if (cancel || plan.liveId || gen !== bootGen.current) return;
      if (plan.seats.some(s => s.missing)) {
        setNotice("上次对局缺少模型连接，请在本机档案中选择续局并更换模型。");
        return;
      }
      await resumeGame(plan, {});
    }
    void boot()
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
    if ((!prefs.stream && !prefs.voice && !prefs.pipeline && !prefs.nightHost) || !entered || cursor !== null || recordId || !v || v.id !== v.liveId) return;
    const key = context.current, gameId = v.id;
    const source = new EventSource("/api/speech-stream?god=" + god);
    source.onmessage = event => {
      if (context.current !== key) return;
      try {
        const update = JSON.parse(event.data) as DraftUpdate;
        if (update.liveId !== gameId) { setLiveDraft(null); return; }
        setLiveDraft(update);
        if(update.draft?.voiceError) setNotice(update.draft.voiceError);
        if (!update.draft || update.draft.eventId) void refresh();
      } catch { /* Ignore malformed transport events, never game actions. */ }
    };
    return () => source.close();
  }, [god, cursor, recordId, v?.id, prefs.stream,prefs.voice,prefs.pipeline,prefs.nightHost,entered]);
  useEffect(() => {
    if (!entered) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 650);
    return () => clearInterval(timer);
  }, [god, cursor, recordId, entered]);
  useEffect(() => {
    if (prefs.scroll && cursor === null && !recordId && logRef.current)
      logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [v?.events.length, tab, prefs.scroll, logOpen]);
  const replay = cursor !== null || !!recordId;
  const voiceDraft=entered && !replay && v?.id===liveDraft?.liveId && draftSpeechAllowed(liveDraft?.draft?.kind,god) ? liveDraft?.draft??null : null;
  const host = entered && !replay && prefs.nightHost && !prefs.fastNight && v?.id===liveDraft?.liveId
    && (god || liveDraft?.host?.phase!=="result") && liveDraft?.host?.round === v?.round && v?.stage==="night" ? liveDraft?.host : undefined;
  const spoken=useCharacterSpeech(v?.id,host?.audio
    ? {playerId:"narrator", kind:"host", text:host.text, attempt:host.cue, audio:host.audio}
    : voiceDraft,prefs,setNotice,host?.audio ? 1 : voiceRate(v?.players.find(p=>p.id===voiceDraft?.playerId)?.personaId,voiceDraft?.text,voiceDraft?.audio?.streaming ? undefined : voiceDraft?.audio?.seconds));
  const { show, done: endShow, next: nextShot } = useStageShow(v, replay, playing, motion, entered);
  const replayEvent = v?.events.at(-1);
  const replayText = replay && replayEvent && replaySpeechAllowed(replayEvent,god,uiV2 && !immersive && v?.stage==="night")
    ? replayEvent.text : "";
  const clock = useMemo(() => new PlaybackClock(replayText), [replay, v?.id, v?.cursor, replayEvent?.id, replayText]);
  const advancing = replay && playing && !modal && !show && cursor !== null && cursor === v?.cursor;
  const lastRead = useRef("");
  const replayPersona=v?.players.find(p=>p.id===replayEvent?.playerId)?.personaId;
  const replayAudio=useRef<HTMLAudioElement|null>(null);
  const [replaySpeaking,setReplaySpeaking]=useState(false);
  useEffect(()=>{
    const sound=replayAudio.current??=new Audio();
    sound.volume=prefs.voiceVolume*prefs.master/10000;
    return observeMute(sound,prefs.muteAway);
  },[prefs.voiceVolume,prefs.master,prefs.muteAway]);
  useEffect(() => {
    if (!replay || (!playing && cursor !== v?.cursor)) lastRead.current = "";
    if (!advancing || !v || cursor === null) return;

    const marker = v.id + ":" + replayEvent?.id;
    // Private frames can repeat the last public speech. Don't animate it twice.
    const reading = replayText && marker !== lastRead.current
      ? [...replayText].reduce((time, char) => time + letterDelay(char, 1), prefs.holdMs)
      : 0;
    const next = cursor + 1;
    const controller=new AbortController();
    const rate=Number(prefs.replay);
    let stop:(()=>void)|undefined;
    const advance=()=>{
      lastRead.current=marker;
      if(next>=v.frameCount) setPlaying(false);
      else setCursor(next);
    };
    const sound=replayAudio.current!;
    clock.followAudio();
    async function play() {
      const take=reading && prefs.voice && replayPersona ?
        await cachedSpeech(replayPersona,replayText,controller.signal).catch(()=>null):null;
      if(controller.signal.aborted) return;
      const tempo=voiceRate(replayPersona,replayText,take?.seconds);
      if(take && clock.time()*tempo/1000<take.seconds) {
        sound.src=speechUrl(take.id);
        sound.currentTime=clock.time()*tempo/1000;
        sound.preservesPitch=true;
        sound.playbackRate=rate*tempo;
        clock.followAudio(sound);
        sound.onended=()=>setReplaySpeaking(false);
        void sound.play().then(()=>{if(!controller.signal.aborted)setReplaySpeaking(true);}).catch(()=>{if(!controller.signal.aborted)clock.followAudio();});
      }
      stop=clock.play(rate,Math.max(950,take ? 0 : reading,take?take.seconds*1000/tempo+prefs.holdMs:0),advance);
    }
    void play();
    return ()=>{controller.abort();stop?.();sound.onended=null;sound.pause();setReplaySpeaking(false);};
  }, [clock, prefs.voice, replayPersona, advancing, replay, playing, cursor, v?.cursor, v?.id, v?.frameCount, replayEvent?.id, replayText, prefs.replay, prefs.holdMs]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!immersive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !modal && !show && !e.defaultPrevented) setImmersive(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersive, modal, show]);
  function changeView(next: boolean) {
    setGod(next);
    if (!next) {
      if (liveDraft?.draft && !draftSpeechAllowed(liveDraft.draft.kind,false)) setLiveDraft(null);
      if (replayEvent?.audience!=="public") replayAudio.current?.pause();
      if (modal === "analysis") setModal(null);
      setTab(defaultTab);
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
              error: prev.error === CALL_LIMIT_ERROR ? prev.error : prev.error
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
  async function control(action: string, value?:number) {
    if (!v || !isLiveContext(v,recordId,cursor) || busy || controlLock.current) return false;
    controlLock.current=true;
    setBusy(true);
    try {
      await api(action, { id: v.liveId, confirm: action === "budget-review" || action === "budget-limit" ? true : undefined, value, calls: action === "budget" ? Math.min(200, v.limits.calls + 20) : undefined, pace: action === "run" || action === "step" ? pace : undefined });
      await refresh();
      return true;
    } catch (e) {
      setNotice((e as Error).message);
      return false;
    } finally {
      controlLock.current=false;
      setBusy(false);
    }
  }
  async function backToLobby() {
    if (!v || busy) return;
    setBusy(true);
    try {
      const live=isLiveContext(v,recordId,cursor);
      const returnArchive=uiV2 && !!recordId && replayOrigin==="archive";
      const pause = prefs.pauseOnExit && live && !v.result && (v.running || v.inFlight);
      if (pause) await api("pause", { id: v.id });
      requestSerial.current++;
      if (live) setHasLive(true);
      else {
        // Refresh the lobby from the real current session, never from archive metadata.
        const latest=await api<View|{lobby:true}>("state").catch(()=>null);
        if(latest){
          if("lobby" in latest){setHasLive(false);setLiveUnfinished(false);setLiveMatch(null);}
          else {setHasLive(true);setLiveUnfinished(!latest.result);setLiveMatch(lobbyMatch(latest));}
        }
      }
      if (live) {
        setLiveUnfinished(!v.result);
        setLiveMatch({ ...lobbyMatch(v), running: !pause && v.running });
      }
      setPlaying(false);
      setCursor(null);
      setRecordId(null);
      setGod(false);
      setTab(defaultTab);
      setImmersive(false);
      setSelected(null);
      setModal(returnArchive ? "archive" : null);
      setReplayOrigin("lobby");
      setReviewReturn(null);setReviewAnchor(null);
      setBombFx(null);
      setV(null);
      setEntered(false);
      setNotice(pause ? "对局已暂停，点击「返回现场」可回到原局。" : "");
    } catch (e) {
      setNotice("暂停未成功，仍留在当前对局。" + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function openReplay(id: string, startCursor = 0, origin:"archive"|"lobby"="lobby") {
    setBusy(true);
    try {
      if (v && (v.running||v.inFlight) && isLiveContext(v,recordId,cursor)) {
        await api("pause", { id: v.liveId });
        setLiveMatch({...lobbyMatch(v),running:false});
      }
      setReplayOrigin(origin);
      setNotice("");
      setV(null);
      enterDefaults();
      setReviewReturn(null);
      setReviewAnchor(null);
      setRecordId(id);
      setCursor(Number.isInteger(startCursor) ? Math.max(0, startCursor) : 0);
      setPlaying(false);
      setEntered(true);
      setModal(null);
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); }
  }
  async function resumeGame(plan: RecoveryPlan, replacements: Record<string, string>) {
    setBusy(true);
    try {
      if (v?.running && isLiveContext(v,recordId,cursor) && v.liveId === plan.liveId) await api("pause", { id: v.liveId });
      await api("resume", { id: plan.id, frameCount: plan.frameCount, liveId: plan.liveId, replacements, confirm: true });
      requestSerial.current++;
      if (!entered || plan.id !== v?.id) enterDefaults();
      setCursor(null);
      setRecordId(null);
      setPlaying(false);
      setLiveDraft(null);
      setHeldSpeech(null);
      setBombFx(null);
      setSelected(null);
      setTab(defaultTab);
      setModal(null);
      setV(null);
      setEntered(true);
      setNotice("已恢复到最后保存的位置。点击继续或单步推进。");
    } finally { setBusy(false); }
  }
  async function openArchive(local?: RecordItem[], destination: "archive" | "studio" = "archive") {
    const request = ++archiveRequest.current;
    if (uiV2) {
      // Open immediately and keep navigation usable while the catalogue loads.
      // A late response updates only the catalogue, never reopens a closed page.
      setArchiveLoad(local ? "ready" : "loading");
      setModal(destination);
    }
    try {
      const next = local ?? await api<RecordItem[]>("records");
      if (request !== archiveRequest.current) return;
      setRecords(next);
      setArchiveLoad("ready");
      if (!uiV2) setModal(destination);
    } catch (e) {
      if (request !== archiveRequest.current) return;
      if (uiV2) setArchiveLoad("error");
      else setNotice((e as Error).message);
    }
  }
  async function openAnalysis(generateVoices=false) {
    if (!v || v.stage!=="finished") return;
    setPlaying(false);
    if (modal!=="analysis") {setReviewReturn(null);setReviewAnchor(null);}
    setAnalysisLoading(true);
    setAnalysisError("");
    setAnalysis(null);
    // V2 opens the local timeline immediately; the existing optional model
    // report can finish independently without blocking archive navigation.
    if (uiV2) setModal("analysis");
    try {
      const query = new URLSearchParams({ id: v.id, ...(uiV2&&!generateVoices?{readOnly:"1"}:{}) });
      setAnalysis(await api<PostgameAnalysis & { voices: VoiceReview | null; voiceReviewAvailable?:boolean }>("analysis?" + query));
      if (!uiV2) setModal("analysis");
    } catch (e) {
      setAnalysisError((e as Error).message);
      if (!uiV2) setNotice((e as Error).message);
    } finally {
      setAnalysisLoading(false);
    }
  }
  useEffect(() => {
    if (config?.ready && !modeTouched.current)
      setMode(prefs.defaultMode === "auto" ? "model" : "demo");
  }, [config?.ready, prefs.defaultMode]);
  function updateConfig(next: Config) {
    setConfig(next);
    if (!next.ready) { setMode("demo"); setChoices(resizeSeats(choices, size, true)); }
  }
  const setup: Setup = { mode, rounds: maxRounds, calls: budget, maxTokens:tokenBudget, maxCny:costBudget, size, board, winRule, seats: resizeSeats(choices, size, mode === "demo") };
  function applySetup(next: Setup) {
    modeTouched.current = true;
    setMode(next.mode);
    setSize(next.size);
    setBoard(next.board);
    setWinRule(next.winRule ?? DEFAULT_WIN_RULE);
    setMaxRounds(next.rounds);
    setBudget(next.calls);
    setTokenBudget(next.maxTokens);
    setCostBudget(next.maxCny);
    setChoices(next.seats);
    setModal(null);
  }
  const quickSetup = defaultSetup({ ...prefs, defaultBoard: "6" }, !!config?.ready);
  function requestGame(next: Setup, autoStart = false) {
    if (confirmStart(next,prefs.confirmNew,entered || hasLive)) setProposed({ setup: next, autoStart });
    else void newGame(next, autoStart);
  }
  const confirmation = <NewGameConfirm open={!!proposed} dark={dark} setup={proposed?.setup} config={config}
    replacesLive={hasLive} autoStart={!!proposed?.autoStart} cancel={() => setProposed(null)}
    configure={()=>{if(proposed){setProposed(null);if(modal!=="setup"&&modal!=="new"){setQuickDraft(proposed.setup);setModal(entered?"new":"setup");}}}}
    confirm={() => { if (proposed && !startBlocker(proposed.setup,config)) { setProposed(null); void newGame(proposed.setup, proposed.autoStart); } }} />;
  async function newGame(next: Setup, autoStart: boolean) {
    if (busy) return;
    const blocker=startBlocker(next,config);
    if(blocker){setNotice(blocker);return;}
    bootGen.current++;
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("new", { ...next, ai: parseAI(prefs) });
      setHasLive(true);
      setLiveUnfinished(true);
      setQuickDraft(undefined);
      applySetup(next);
      enterDefaults();
      requestSerial.current++;
      setRecordId(null);
      setCursor(null);
      setPlaying(false);
      setSelected(null);
      setEntered(true);
      setV(null);
      if (autoStart) {
        setNotice("");
        await api("run", { id, pace: {...pace, showWolfChat: prefs.god && prefs.stream} });
      } else setNotice("新一局已入席，点击开始演出。");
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
    if (!god && v?.stage !== "finished" && tab === "assessments") setTab(defaultTab);
  }, [god, v?.stage, tab]);
  useEffect(() => {
    if (modal !== "analysis" || analysis?.voices?.status !== "pending") return;
    const id = analysis.gameId;
    const timer = setInterval(() => {
      void api<PostgameAnalysis & { voices: VoiceReview | null; voiceReviewAvailable?:boolean }>("analysis?" + new URLSearchParams({ id, readOnly:"1" }))
        .then(setAnalysis)
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [modal, analysis?.gameId, analysis?.voices?.status]);
  const priorStage = useRef<{ id: string; finished: boolean } | null>(null);
  useEffect(() => {
    if (show || v?.stageCue !== undefined) return;
    const previous = priorStage.current;
    priorStage.current = v && !replay ? { id: v.id, finished: v.stage === "finished" } : null;
    if (prefs.review && v && !replay && v.stage === "finished" && previous?.id === v.id && !previous.finished) {
      setImmersive(false);
      void openAnalysis();
    }
  }, [v?.id, v?.stage, replay, show, v?.stageCue]);
  useEffect(() => {
    setHeldSpeech(null);
    const speech = v?.events.filter(e => e.audience==="public" && (e.type === "speech" || e.type === "lastWords")).at(-1);
    const marker = v ? v.id + ":" + (speech?.id ?? "none") : "";
    const previous = lastSpeechSeen.current;
    lastSpeechSeen.current = marker;
    if (!v || (v.running && prefs.stream && prefs.motion !== "off") || !speech?.playerId || cursor !== null || recordId ||
        !previous.startsWith(v.id + ":") || previous === marker) return;
    setHeldSpeech({eventId: speech.id, gameId: v.id, playerId: speech.playerId, text: speech.text, kind: speech.type});
    const timer = setTimeout(() => setHeldSpeech(null), prefs.holdMs || 1);
    return () => clearTimeout(timer);
  }, [v?.id, v?.events.filter(e => e.audience==="public" && (e.type === "speech" || e.type === "lastWords")).at(-1)?.id, cursor, recordId]);
  useEffect(() => {
    const bomb = [...(v?.events ?? [])].reverse().find((e) => e.type === "wolfBomb" && e.audience === "public");
    const target = (bomb?.data as { targetId?: string } | undefined)?.targetId;
    const marker = v ? `${v.id}:${bomb?.id ?? "none"}` : "";
    const previous = lastBombSeen.current;
    lastBombSeen.current = marker;
    if (!v || cursor !== null || recordId || !bomb?.playerId || !target) return;
    if (!previous.startsWith(v.id + ":") || previous === marker) return;
    setBombFx({ id: bomb.id, from: bomb.playerId, to: target });
    playBombSting(prefs.master * prefs.effects / 10000, prefs.muteAway);
    const timer = setTimeout(() => setBombFx((current) => (current?.id === bomb.id ? null : current)), 1400);
    return () => clearTimeout(timer);
  }, [v?.id, v?.events.filter((e) => e.type === "wolfBomb" && e.audience === "public").at(-1)?.id, cursor, recordId]);
  if (!entered) {
    if (booting)
      return (
        <div className={"loading " + (dark ? "is-night" : "is-day")} style={stageStyle}>
          <Wolf size={72} />
          <h1>月下疑局</h1>
          <p>{notice || "正在打开大厅…"}</p>
        </div>
      );
    return (
      <ThemeProvider theme={muiTheme}>{confirmation}<TheatreMusic prefs={prefs} update={update} /><Lobby
        settings={settings}
        onConfig={updateConfig}
        config={config}
        setup={modal==="setup"&&quickDraft?quickDraft:setup}
        quickMode={quickSetup.mode}
        onSetup={next => requestGame(next, true)}
        busy={busy}
        notice={notice}
        modal={modal}
        records={records}
        archiveLoad={archiveLoad}
        archiveMemory={archiveMemory} onRememberArchive={setArchiveMemory}
        onOpenArchiveRecord={(id,frame)=>void openReplay(id,frame,"archive")}
        onModal={next=>{setQuickDraft(undefined);setModal(next);}}
        onStart={() => requestGame(quickSetup, true)}
        onStartDemo={() => requestGame(lobbyDemoSetup(prefs), true)}
        onReturnLive={hasLive && liveUnfinished ? () => { enterDefaults(); setNotice(""); setEntered(true); } : undefined}
        liveMatch={liveMatch}
        onOpenArchive={openArchive}
        onOpenStudio={() => void openArchive(undefined, "studio")}
        onOpenRecord={openReplay}
        onResume={resumeGame}
        onNotice={setNotice}
      /></ThemeProvider>
    );
  }
  if (!v)
    return (
      <div className={"loading " + (dark ? "is-night" : "is-day")} style={stageStyle}>
        <Wolf size={72} />
        <h1>月下疑局</h1>
        <p>{notice || "正在布置剧场…"}</p>
      </div>
    );
  const roster = rosterFor(v.players.length, v.board);
  const active = v.players.find((p) => p.id === v.activeId && (v.stage !== "night" || god)),
    night = v.stage === "night",
    ended = v.stage === "finished",
    groupVote =
      !ended &&
      !active &&
      (v.taskKind === "vote" || v.taskKind === "sheriffVote"),
    balloting =
      !groupVote && (v.taskKind === "vote" || v.taskKind === "sheriffVote");
  const dusk = !night && (groupVote || balloting || v.stage === "tie" || !!openBallot(v.events, false));
  const scene = night ? "night" : dusk ? "dusk" : "day";
  const dayLayout = dayTheatreEnabled(uiV2, v.stage, scene, immersive);
  const nightLayout = nightTheatreEnabled(uiV2,v.stage,immersive);
  const decision = decisionPhase(uiV2, v.stage, scene, immersive);
  const voteLayout = decision==="vote";
  const finaleLayout = decision==="finale";
  const moonLayout = dayLayout || nightLayout || !!decision;
  const ballot = decision && !seeking ? currentPublicBallot(v) : undefined;
  const voteOutcome = ballot ? ballotOutcome(ballot) : undefined;
  const decisionKey = v.id+":"+v.round+":"+decision;
  const decisionSpeech = voteLayout && (replay ? replayEvent?.type==="lastWords" || (v.stage==="tie"&&replayEvent?.type==="speech") : v.taskKind==="lastWords" || (v.stage==="tie"&&v.taskKind==="speak"));
  const preferredTab = decision ? (decisionTab?.key===decisionKey ? decisionTab.tab : decisionDefaultTab(decision,!!decisionSpeech)) : tab;
  const moonReader = moonLayout && logOpen;
  const panelTab = visibleDayTab(god || !["private","monologues"].includes(preferredTab) ? preferredTab : decision ? decisionDefaultTab(decision,!!decisionSpeech) : defaultTab, moonLayout);
  const showingLines = god && panelTab === "monologues";
  const eventList = showingLines ? [] : nightLayout && panelTab==="round" ? nightRoundRecords(v,god) : v.events
    .filter((e) => god || e.audience === "public")
    .filter((e) =>
      panelTab === "votes"
        ? ["votes", "tie", "exile"].includes(e.type)
        : panelTab === "private"
          ? e.audience !== "public"
          : e.audience === "public" && (panelTab !== "round" || e.round === v.round),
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
  const draft = (voiceDraft?.waiting || voiceDraft?.preparing || prefs.stream || (prefs.voice && voiceDraft?.audio)) && !replay && !seeking && liveDraft?.liveId === v.id &&
    (god || ["speak", "lastWords"].includes(liveDraft.draft?.kind ?? "")) ? liveDraft.draft : null;
  const repeated = replay && lastRead.current === v.id + ":" + replayEvent?.id;
  const replaySpeech = replayText && !repeated ? replayEvent : null;
  const waiting=draft?.waiting ?? (draft?.preparing?"preparing":undefined);
  const focusSpeech = waiting && draft && !draft.eventId && v.running
    ? {playerId:draft.playerId,text:"",kind:waiting,live:false,previous:false}
    : draft?.text ? {playerId: draft.playerId, mouth:host?.audio ? 0 as const : spoken.mouth, text: draft.audio ? spoken.text : draft.text, live: !draft.eventId && !draft.audio?.paused, kind: draft.kind, previous: !!draft.eventId} :
    replaySpeech?.playerId ? {playerId: replaySpeech.playerId, text: replaySpeech.text, live: false, kind: replaySpeech.type, previous: false} :
    !replay && (v.stage === "day" || v.stage === "tie") && heldSpeech?.gameId === v.id ? {...heldSpeech, live: false, previous: true} : null;
  const lineEventId = replay ? replaySpeech?.id : draft?.eventId ?? heldSpeech?.eventId;
  const focusLine = god && !seeking && focusSpeech && !focusSpeech.live
    ? v.privateState?.monologues?.find(m => m.eventId === lineEventId && m.playerId === focusSpeech.playerId)
    : undefined;
  const mentions = seatMentions(v.players);
  const namedIds = new Set(focusSpeech ? mentionedIds(naturalSeats(focusSpeech.text), mentions) : []);
  const focusPlayer = !seeking && focusSpeech ? v.players.find(p => p.id === focusSpeech.playerId) : null;
  // A held speech from the previous discussion must not appear as a new
  // runoff speech or the exiled player's last words.
  const decisionFocusMatches = !!focusSpeech && !!focusPlayer && !!decisionSpeech && (replay
    ? replaySpeech?.type === "lastWords" || replaySpeech?.type === "speech" && replaySpeech.stage === "tie"
    : !!draft && draft.playerId === v.activeId && (v.stage === "tie" ? draft.kind === "speak" : draft.kind === "lastWords")
      || !!heldSpeech && focusSpeech.previous && v.events.some(e=>e.id===heldSpeech.eventId && e.round===v.round &&
        (v.stage==="tie" ? e.type==="speech" && e.stage==="tie" : e.type==="lastWords") && e.playerId===focusSpeech.playerId));
  const dayFocusMatches = !!focusPlayer && !!focusSpeech && (!voteLayout || decisionFocusMatches);
  const lastDaySpeech = !seeking && !dayFocusMatches ? dayLayout ? latestPublicSpeech(v) : voteLayout && decisionSpeech ?
    [...v.events].reverse().find(e=>e.audience==="public" && e.round===v.round && e.playerId && (v.stage==="tie" ? e.type==="speech" && e.stage==="tie" : e.type==="lastWords")) : undefined : undefined;
  const daySpeech = (dayLayout || voteLayout && decisionSpeech) && !seeking ? dayFocusMatches ? focusSpeech :
    lastDaySpeech?.playerId ? { playerId:lastDaySpeech.playerId, text:lastDaySpeech.text, kind:lastDaySpeech.type, previous:true, live:false } : null : null;
  const daySpeaker = daySpeech && v.players.find(p => p.id === daySpeech.playerId);
  const lastNightAction = nightLayout && !seeking ? latestNightAction(v,god) : undefined;
  const nightSpeech = nightLayout && god && !seeking ?
    focusPlayer && focusSpeech && (draft?.kind==="wolfDiscuss" || replaySpeech?.type==="wolfDiscuss") ? focusSpeech :
    lastNightAction?.type==="wolfDiscuss" && lastNightAction.playerId && (v.taskKind==="wolfDiscuss" || replay || !v.taskKind) ?
      {playerId:lastNightAction.playerId,text:lastNightAction.text,kind:"wolfDiscuss",previous:true,live:false} : null : null;
  const nightSpeaker = nightSpeech && v.players.find(p=>p.id===nightSpeech.playerId);
  const nightFocus = nightLayout && !seeking ? nightCamera(v,god,replay && lastNightAction?.id===replayEvent?.id ? lastNightAction : undefined) : undefined;
  const stageView = nightLayout && !god ? publicNightView(v) : v;
  const stageSpeech = finaleLayout ? null : voteLayout ? decisionSpeech ? daySpeech : null : nightLayout ? nightSpeech && nightFocus?.actorId===nightSpeech.playerId && (!nightSpeech.previous || replay) ? nightSpeech : null : dayLayout ? daySpeech : focusPlayer ? focusSpeech : null;
  const stageSpeaker = finaleLayout ? null : voteLayout ? stageSpeech && daySpeaker : nightLayout ? stageSpeech && nightSpeaker : dayLayout ? daySpeaker : focusPlayer;
  const stageNamed = nightLayout || finaleLayout || voteLayout && !stageSpeech ? new Set<string>() : dayLayout && daySpeech ? new Set(mentionedIds(naturalSeats(daySpeech.text), mentions)) : namedIds;
  const speechTurn = nightLayout ? "night:"+v.round+":"+(replay ? "replay:"+v.cursor : v.taskKind+":"+v.activeId) :
    replay ? "replay:"+(replaySpeech?.id ?? lastDaySpeech?.id) : draft ? "live:"+draft.attempt :
    "held:"+(lineEventId ?? lastDaySpeech?.id ?? "");
  function openPlayer(id: string) {
    setSelected(id);
    setModal("player");
  }
  const mentionProps = { seats: mentions, onSelect: openPlayer };
  const selectedPlayer = v.players.find((p) => p.id === selected);
  const runoffIds = runoffVoteIds(v.events, v.stage);
  const status = replay
    ? "回放中"
    : v.retryingRequest ? "正在自动重试"
    : v.inFlight
      ? v.running
        ? "等待响应"
        : "已暂停，请求还在完成"
      : v.pending
        ? "已暂停，有响应待提交"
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
  const phaseLabel = ended ? results[v.result!] : night ? nightLayout && god && !seeking ? nightFocus?.title ?? nightActionTitle(v.taskKind) : "暗夜降临"
    : v.sheriffStage ? "警长竞选" : v.stage === "tie" ? "平票加赛"
    : dusk ? voteOutcome ? "放逐揭晓" : "放逐投票" : v.stage === "day" ? "白昼议事" : "等待开局";
  const matchTitle = ended
    ? results[v.result!]
    : replay && focusPlayer
      ? seatLabel(focusPlayer.id)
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
  const limited = !replay && v.error === CALL_LIMIT_ERROR;
  const mustRecover=!replay && !!v.requiresRecovery;
  const guard = v.requestBudget;
  const fused = !replay && !!guard?.stop;
  const reviewable = !mustRecover && fused && guard?.stop?.scope === "game" && (["unknown","anomaly"].includes(guard.stop.code) || (guard.stop.code==="unpriced" && guard.unpriced===0));
  const matchDetail = mustRecover ? "需要恢复最后成功存档" : limited ? "模型请求额度不足" : v.error
    ? "当前请求没有完成"
    : replay && focusPlayer
      ? (focusSpeech?.kind === "lastWords" ? "遗言回放" : "发言回放")
    : focusSpeech?.previous
      ? active && (v.taskKind === "speak" || v.taskKind === "lastWords")
        ? `下一位：${seatLabel(active.id)} · 正在准备发言`
        : "上一段发言"
    : groupVote
      ? v.taskKind === "sheriffVote"
        ? "投票结束后公布竞选结果"
        : motion === "off" ? "全部选票一起揭晓" : "收齐选票后逐张揭晓"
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
    // Prevent a past frame with the same game ID from appearing actionable
    // before the authoritative live response arrives.
    if (recordId || cursor!==null) setV(null);
    setReplayOrigin("lobby");
    setReviewReturn(null);
    setReviewAnchor(null);
    setRecordId(null);
    setCursor(null);
    setPlaying(false);
  };
  const backLabel=uiV2 && recordId && replayOrigin==="archive" ? "返回对局档案" : "回到大厅";
  const lobbyButton = (
    <button type="button" className={"back-to-lobby"+(backLabel==="返回对局档案"?" moon-archive-back":"")} title={backLabel} aria-label={backLabel}
      disabled={busy || analysisLoading} onClick={backToLobby}>
      <img className="theatre-wordmark" src="/icons/moon-wolf-title.webp" width="570" height="199"
        alt="月下疑局" draggable={false} />
      <small>{backLabel==="返回对局档案"?"返回档案":backLabel}</small>
    </button>
  );
  const played = cursor ?? v.cursor;
  const chapters = v.chapters ?? [];
  let currentChapter = chapters[0]?.key ?? "";
  for (const chapter of chapters) if (chapter.cursor <= played) currentChapter = chapter.key;
  const showChapter = async (target: number) => {
    if (busy || seeking) return;
    if (!replay && (v.running || v.inFlight) && !await control("pause")) return;
    setPlaying(false);
    setModal(null);
    if (!recordId && target >= v.frameCount - 1) goLive();
    else setCursor(target);
  };
  return (
    <ThemeProvider theme={muiTheme}>
    {confirmation}
    <div style={moonLayout ? {...stageStyle,...moonTheatreThemeStyle(dark ? "night" : "day")} : stageStyle} data-scene={scene} data-material={moonLayout ? theatreMaterials[dark ? "night" : "day"].material : undefined} className={"app cinema " + (moonLayout ? "moon-v2-theatre " + (nightLayout ? "moon-night-theatre " : finaleLayout ? "moon-finale-theatre " : voteLayout ? "moon-vote-theatre " : "moon-day-theatre ") : "") + (dark ? "is-night" : "is-day") + (immersive ? " is-immersive" : "") + (ended ? " is-finished" : "")}>
      {show && show.game === v.id && <StageShow next={nextShot} key={v.id + ":" + show.cursor} show={show}
        v={v} god={god} modern={uiV2 && !immersive} theme={dark ? "night" : "day"} art={prefs.bust} hosted={prefs.nightHost && !prefs.fastNight && !replay && v.running} directed={prefs.director} simple={motion === "simple"} rate={replay ? Number(prefs.replay) : 1} done={endShow} />}
      {immersive && lobbyButton}
      {immersive && (
        <button className="immersive-exit" onClick={() => setImmersive(false)} aria-label="退出沉浸观战">
          退出沉浸 <Icon name="close" size={14} />
        </button>
      )}
      <header className="film-header">
        <h1>{!immersive && lobbyButton}</h1>
        <h2><span className="phase-swap" key={`${v.round}-${night}-${phaseLabel}`}>{v.round > 0 && <span>第 {v.round} {night ? "夜" : "天"}　/　</span>}{phaseLabel}</span></h2>
        <div className="film-actions">
          <span className="live-count">{v.players.filter(p => p.alive).length}/{v.players.length}<span> 在场</span></span>
          <small>{v.mode === "demo" ? "演示局" : "模型局"}</small>
          {finaleLayout && <span className="moon-final-disclosed">身份已揭晓</span>}{moonLayout ? <StageSelect label="观战视角" value={god ? "god" : "audience"}
            options={[{value:"audience",label:"普通观战"},{value:"god",label:"上帝视角"}]}
            onChange={next=>changeView(next==="god")}/> : <ToggleButtonGroup
            className="view-toggle"
            exclusive
            size="small"
            value={god ? "god" : "audience"}
            onChange={(_, next: "god" | "audience" | null) => {
              if (next) changeView(next === "god");
            }}
            aria-label="观战视角"
          >
            <ToggleButton value="audience">
              <Icon name="eye" size={18} />
              普通观战
            </ToggleButton>
            <ToggleButton value="god">
              <Icon name="oracle" size={18} />
              上帝视角
            </ToggleButton>
          </ToggleButtonGroup>}
          {!logOpen && (
            <button className="log-toggle" onClick={() => setLogOpen(true)} aria-label="展开记录栏">
              <Icon name="panel" size={16} />展开记录
            </button>
          )}
          <button className="film-options" title="观战设置" popoverTarget="theatre-tools" aria-label="观战设置与更多功能"><Icon name="gear" /></button>
        </div>
        <div popover="auto" id="theatre-tools">
          <strong>{v.mode === "demo" ? "演示对局 · 规则机器人" : `本局 · ${new Set(v.players.map(p => p.agent?.modelId).filter(Boolean)).size} 个模型 · ${v.players.length} 个席位`} · {victory[v.limits.winRule ?? DEFAULT_WIN_RULE].label}</strong>
          <nav onClick={event => {
            if ((event.target as Element).closest("button")) document.getElementById("theatre-tools")?.hidePopover();
          }}>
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
              onClick={() => void openArchive()}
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
            <Button startIcon={<Icon name="gear" />} aria-label="全局设置" onClick={() => setModal("settings")}>
              <span className="nav-label">全局设置</span>
            </Button>
          </nav>
          <TheatreMusic speaking={spoken.speaking || replaySpeaking} preparing={voiceDraft?.preparing} stage={{
            v, god, motion, replay, playing, scene:show?.game===v.id ? show.scenes[show.index] : undefined,
            review:modal==="analysis", wolfAction:night && (host?.icon==="attack" && host.phase==="action"
              || god && v.taskKind==="wolfVote" && (replay || v.running)),
          }} prefs={prefs} update={update} />
          <small>{god ? "上帝视角包含身份和夜间行动" : "观众只能看到公开信息"} · 本机自动保存</small>
          <p className="usage-line">
            {v.mode === "demo"
              ? `机器人决策 ${v.usage.calls} / ${v.limits.calls}`
              : `模型请求 ${v.usage.calls} / ${v.limits.calls}`}
            {" · "}耗时 {(v.usage.elapsedMs / 1000).toFixed(1)} 秒
            {" · "}
            {v.mode === "demo"
              ? "Token —"
              : `Token ${(v.usage.inputTokens + v.usage.outputTokens).toLocaleString()}${v.usage.unknownUsage ? " + 未知" : ""}`}
            {v.usage.costAvailable
              ? ` · ${v.usage.unknownUsage ? "已知费用" : "费用"} ¥${v.usage.estimatedCost.toFixed(4)}`
              : ""}
          </p>
          {guard && <p className="usage-line">
            {fused ? "费用保护已熔断" : "费用保护运行中"} · 已占用 {guard.tokens.toLocaleString()} / {guard.policy.tokens.toLocaleString()} Token
            {guard.reserved ? ` · 在途预留 ${guard.reserved.toLocaleString()}` : ""}
            {guard.uncertain ? ` · 未知预留 ${guard.uncertain.toLocaleString()}` : ""}
            {" · "}异常 {guard.anomalies} 次
            {god && guard.lastAnomaly && ` · 最近异常 ${guard.lastAnomaly.model??"未知模型"} / 输入 ${guard.lastAnomaly.input??"未知"}（估算 ${guard.lastAnomaly.estimatedInput}） / 输出 ${guard.lastAnomaly.output??"未知"}（上限 ${guard.lastAnomaly.maxOutput}）`}
            {guard.unpriced || guard.stop?.code==="unpriced" ? " · 费用未完整核价" : ` · 预算估算 ¥${(guard.costMicros/1e6).toFixed(4)}`}
            {guard.policy.costMicros !== undefined ? ` / ¥${(guard.policy.costMicros/1e6).toFixed(2)}` : ""}
          </p>}
          <details className="cast-directory">
            <summary>座位名册</summary>
            <div>
              {v.players.map((p, i) => (
                <button type="button" key={p.id} onClick={event => {
                  event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
                  openPlayer(p.id);
                }}>
                  {seatLabel(p.id)} · {!p.alive ? "出局" : v.sheriff === p.id ? "警长" : "在场"}
                  {prefs.names && <small>{agentLabel(p, i)}</small>}
                </button>
              ))}
            </div>
          </details>
          <small>局 {v.id.slice(0, 6).toUpperCase()}</small>
        </div>
      </header>
      <section className="control-bar" aria-label="对局控制">
        <div className="playback-controls">
          {limited && !mustRecover && <Button variant="contained" disabled={busy || v.inFlight || v.limits.calls >= 200}
            onClick={() => control("budget")}>
            {v.limits.calls >= 200 ? "已达 200 次上限" : `提高到 ${Math.min(200, v.limits.calls + 20)} 次`}
          </Button>}
          {reviewable && !ended && <Button variant="outlined" disabled={busy || v.inFlight || !!guard?.inFlight}
            onClick={() => {if(window.confirm("确认已核对服务商账单与异常原因？继续使用原额度，已占用的请求和 Token 不会退回。")) void control("budget-review");}}>
            人工复核并解除熔断
          </Button>}
          {!mustRecover && fused && !ended && guard?.stop?.scope==="game" && ["tokens","cost"].includes(guard.stop.code) && <Button variant="outlined"
            disabled={busy||v.inFlight||!!guard.inFlight} onClick={()=>{
              const money=guard.stop?.code==="cost";
              const input=window.prompt(money?"核对账单后输入新的预计费用上限（元）":"输入新的 Token 上限",String(money?(guard.policy.costMicros??0)/1e6:guard.policy.tokens));
              if(input===null)return;
              const value=money?Math.floor(Number(input)*1e6+1e-7):Number(input);
              if(Number.isSafeInteger(value)&&value>0&&window.confirm("确认提高额度？历史请求及已占用额度均保留。"))void control("budget-limit",value);
            }}>人工提高额度</Button>}
          {moonLayout && replay && <IconButton className="moon-frame-step" aria-label="上一事件" title="上一事件"
            disabled={busy || seeking || played<=0} onClick={()=>void showChapter(replayTarget(played,v.frameCount,-1))}><Icon name="rewind" size={16}/></IconButton>}
          {!mustRecover && !limited && !fused && (!ended || replay) && <Button
            className="play-action"
            variant="contained"
            startIcon={
              <Icon name={(replay && playing) || (moonLayout && !replay && v.running) ? "pause" : "play"} size={17} />
            }
            disabled={busy || seeking || (!replay && (ended || (!moonLayout && v.running) || (!v.running && v.inFlight)))}
            onClick={() => {
              if (replay) {
                if (!playing && played>=v.frameCount-1) { setCursor(0); setPlaying(true); }
                else setPlaying(!playing);
              } else void control(moonLayout && v.running?"pause":"run");
            }}
          >
            {replay
              ? playing
                ? "暂停"
                : played>=v.frameCount-1 ? "重播" : "播放"
              : moonLayout && v.running ? "暂停" : v.stage === "ready"
                ? "开始"
                : v.inFlight ? "等待响应" : v.error
                  ? "重试"
                  : "继续"}
          </Button>}
          {moonLayout && replay && <IconButton className="moon-frame-step moon-next-frame" aria-label="下一事件" title="下一事件"
            disabled={busy || seeking || played>=v.frameCount-1} onClick={()=>void showChapter(replayTarget(played,v.frameCount,1))}><Icon name="step" size={16}/></IconButton>}
          {!replay && !ended && (
            <>
              {(!moonLayout || mustRecover || limited || fused) && <Tooltip title="暂停后不再发起新请求">
                <span>
                  <IconButton
                    aria-label="暂停"
                    onClick={() => control("pause")}
                    disabled={busy || (!v.running && !v.inFlight)}
                  >
                    <Icon name="pause" />
                  </IconButton>
                </span>
              </Tooltip>}
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<Icon name="step" />}
                onClick={() => control("step")}
                disabled={mustRecover || limited || fused || busy || v.running || v.inFlight}
              >
                单步
              </Button>
            </>
          )}
          {!replay && (mustRecover || (!ended && !v.running && v.mode === "model")) && (
            <Button variant="outlined" color="inherit" disabled={busy || v.inFlight}
              startIcon={<Icon name="gear" size={16} />} onClick={() => setModal("recovery")}>{mustRecover ? "从最后存档恢复" : v.error ? "异常恢复" : "更换模型"}</Button>
          )}
          {uiV2 && replay && reviewReturn?.gameId===v.id && <Button variant="outlined" color="inherit" className={"review-action"+(moonLayout?" play-action":"")}
            startIcon={<Icon name="journal" size={18}/>} onClick={()=>{
              setPlaying(false);changeView(reviewReturn.god);setCursor(reviewReturn.cursor);
              setReviewAnchor({gameId:reviewReturn.gameId,eventId:reviewReturn.eventId});setReviewReturn(null);setModal("analysis");
            }}>返回复盘</Button>}
          {ended && !(uiV2 && replay && reviewReturn?.gameId===v.id) && (
            <Button
              variant="outlined"
              color="inherit"
              className={"review-action"+(moonLayout?" moon-review-primary":"")}
              startIcon={<Icon name="journal" size={20} />}
              onClick={() => void openAnalysis()}
              disabled={analysisLoading}
            >
              {analysisLoading ? "正在整理复盘…" : moonLayout ? "赛后复盘" : "上帝赛后复盘"}
            </Button>
          )}
          {finaleLayout && !replay && <Button variant="outlined" color="inherit" className="moon-replay-action"
            startIcon={<Icon name="play" size={16}/>} onClick={()=>{setCursor(0);setPlaying(true);setModal(null);}}>回放本局</Button>}
          {replay && !recordId && !moonLayout && (
            <Button variant="outlined" color="inherit" onClick={goLive} className="return-live-control" startIcon={<Icon name="play" size={16} />}>
              返回现场
            </Button>
          )}
          {!moonLayout && <><span className="control-separator" />
          <Button
            variant="text"
            color="inherit"
            className="restart-action"
            startIcon={<Icon name="reset" />}
            onClick={() => setModal("new")}
          >
            重新开局
          </Button></>}
        {moonLayout && <div className="moon-control-speed"><StageSelect label={replay?"回放速度":"字幕速度"}
          value={replay?prefs.replay:prefs.speed} options={["0.5","1","1.5","2","3"].map(value=>({value,label:value+"×"}))}
          onChange={value=>replay?update({replay:value}):update({speed:value})}/></div>}
        {moonLayout && <div className="moon-camera-host" ref={setCameraHost}/>}
        {moonLayout && <>
          <button type="button" className="moon-more-control" aria-label="更多对局操作" title="更多对局操作" popoverTarget="moon-control-more">⋯</button>
          <div id="moon-control-more" popover="auto" className="moon-control-more-menu" aria-label="更多对局操作"
            onClick={event=>{if((event.target as Element).closest("button"))event.currentTarget.hidePopover();}}>
            {replay && !recordId && <button type="button" onClick={goLive}>返回现场</button>}
            {recordId && hasLive && liveUnfinished && <button type="button" onClick={goLive}>返回实时对局</button>}
            <button type="button" onClick={()=>void showChapter(0)}>回到开头</button>
            <button type="button" onClick={exportGame}>导出{god?"上帝视角（含秘密）":"公开记录"}</button>
            <button type="button" className="moon-danger-action" onClick={()=>setModal("new")}>重新开局…</button>
          </div>
        </>}
        </div>
        <div className="timeline-scrub">
          {!moonLayout && <Button
            variant="text"
            color="inherit"
            size="small"
            startIcon={<Icon name="rewind" size={16} />}
            onClick={() => void showChapter(0)}
          >
            开头
          </Button>}
          <Slider
            aria-label="回放事件位置"
            min={0}
            max={Math.max(0, v.frameCount - 1)}
            value={scrubPreview ?? cursor ?? v.cursor}
            valueLabelDisplay="auto"
            disabled={busy}
            onChange={(_, value) => {
              setPlaying(false);
              if (replay) setCursor(Number(value));
              else setScrubPreview(Number(value));
            }}
            onChangeCommitted={(_,value)=>{
              setScrubPreview(null);
              if (!replay) void showChapter(Number(value));
            }}
            sx={{ flex: 1, minWidth: 60, color: "var(--accent)" }}
          />
          <span>
            {(cursor ?? v.cursor) + 1} / {v.frameCount}
          </span>
          {!moonLayout && <Button
            variant="text"
            color="inherit"
            size="small"
            startIcon={<Icon name="download" size={14} />}
            onClick={exportGame}
          >
            导出{god ? "上帝视角" : "公开记录"}
          </Button>}
        </div>
      </section>
      <main className={"theatre-layout" + (seeking ? " is-seeking" : "") + (logOpen ? "" : " log-collapsed")}>
        <section
          className={"stage-panel" + (stageSpeaker ? " has-focus" : "")}
          aria-label={`${v.players.length} 人圆桌剧场`}
        >
          {replay && (
            <div className="replay-banner">
              <Icon name="archive" size={15} />
              正在回放 · 按当时视角展示
              {(immersive || recordId) && (!uiV2 || !recordId || (hasLive && liveUnfinished)) && <button onClick={goLive}>
                {recordId && uiV2?"返回实时对局":"返回现场"} <Icon name="arrow" size={13} />
              </button>}
            </div>
          )}
          <div className={"arena" + (stageSpeaker ? " has-speaker" : "") + (night && !focusPlayer ? " has-ritual" : "") + (balloting ? " is-balloting" : "") + (bombFx ? " is-bombing" : "")} data-seats={v.players.length}>
            <SceneCrossfade scene={scene} enabled={motion !== "off"} />
            {bombFx && (
              <div className="bomb-fx" aria-hidden="true">
                <span className="bomb-flash" />
                <span className="bomb-ring" />
                <span className="bomb-ring bomb-ring-late" />
              </div>
            )}
            <Director key={v.id} v={stageView} seats={mentions} speech={stageSpeech} nightMode={nightLayout} nightFocus={nightFocus}
              turn={speechTurn} compact={moonLayout} controlsHost={moonLayout ? cameraHost : null}
              affect={focusLine?.emotion ?? (god ? draft?.emotion : undefined)}
              auto={prefs.director && (motion !== "off" || !!decision)} onMode={director=>update({director})} onSelect={openPlayer}
              autoContent={finaleLayout && !seeking ? <FinaleStage v={v} art={prefs.bust} onSelect={openPlayer}/> : voteLayout && ballot && voteOutcome && "id" in voteOutcome && !stageSpeech ? <ExileStage ballot={ballot} players={v.players} art={prefs.bust} onSelect={openPlayer}/> : undefined}
              motion={motion} art={prefs.bust} blocked={!!bombFx || seeking || !!show || (prefs.director && !decision && (balloting || ended))}
              clock={replay ? clock : undefined} playing={advancing}>
            <TableSeats v={stageView} balloting={balloting} showViews={prefs.viewpoints} showNames={prefs.names}
              speakerId={stageSpeaker?.id} previous={!!stageSpeech?.previous}
              namedIds={stageNamed} runoffIds={runoffIds} bombFx={bombFx}
              onSelect={openPlayer} />
            {prefs.votes && <VoteFlow
              events={stageView.events}
              god={god}
              seats={v.players.map((p, i) => {
                const seat = p.seat ?? i + 1;
                const at = (SEAT_POSITIONS[v.players.length] ?? SEAT_POSITIONS[6])[seat - 1] ?? [50, 50];
                return { id: p.id, name: p.name, color: p.color, seat, x: at[0], y: at[1] };
              })}
            />}
            </Director>
            {host && !show && <NightAnnouncement key={host.cue} line={host} motion={motion}/>}
          </div>
          {moonLayout && (!finaleLayout || !logOpen) && <DayCastRail v={stageView} night={nightLayout} god={god || ended} art={prefs.bust} showNames={prefs.names} showViews={prefs.viewpoints}
            speakerId={nightLayout ? stageSpeaker?.id : daySpeaker?.id} speakerStatus={nightLayout ? stageSpeech?.previous ? "上一段发言" : stageSpeech?.kind==="thinking"?"思考中":stageSpeech?.kind==="preparing"?"准备发言":stageSpeech?.kind==="human"?"等待发言":stageSpeech?.live?"发言中":"狼队发言" : daySpeech?.previous ? "上一段发言" : daySpeech?.kind==="thinking"?"思考中":daySpeech?.kind==="preparing"?"准备发言":daySpeech?.kind==="human"?"等待发言":daySpeech?.live?"发言中":daySpeech?.kind==="lastWords"?"遗言":"发言"}
            namedIds={stageNamed} onSelect={openPlayer}/>}
          {(!moonReader || (voteLayout && !!decisionSpeech && panelTab!=="speech")) && !finaleLayout && !nightLayout && (!voteLayout || decisionFocusMatches) && focusPlayer && focusSpeech && (
            <SpeechCaption key={focusPlayer.id} player={focusPlayer}
              prior={waiting?v.events.slice().reverse().find(e=>e.audience==="public"&&e.type==="speech"&&e.playerId!==focusPlayer.id)?.text:undefined}
              index={v.players.indexOf(focusPlayer)} speech={focusSpeech} line={focusLine} showArt={prefs.bust}
              motion={motion} clock={replay ? clock : undefined} playing={advancing}
              affect={(god && draft?.emotion) || publicAffect(v, focusPlayer)}
              replay={replay} seats={mentions} onSelect={openPlayer} />
          )}
          {(dayLayout || voteLayout && !!decisionSpeech) && (!moonReader || voteLayout && panelTab!=="speech") && !dayFocusMatches && daySpeaker && daySpeech &&
            <SpeechCaption player={daySpeaker} index={v.players.indexOf(daySpeaker)} speech={daySpeech}
              showArt={prefs.bust} replay={replay} motion={motion} seats={mentions} onSelect={openPlayer}/>}
          {nightLayout && !moonReader && (nightSpeaker && nightSpeech ?
            <SpeechCaption player={nightSpeaker} index={v.players.indexOf(nightSpeaker)} speech={nightSpeech}
              showArt={prefs.bust} replay={replay} motion={motion} clock={replay && nightSpeech===focusSpeech ? clock : undefined} playing={advancing}
              line={nightSpeech===focusSpeech ? focusLine : undefined} seats={mentions} onSelect={openPlayer}/> :
            <NightActionPanel v={stageView} god={god} event={lastNightAction} seeking={seeking} replay={replay} seats={mentions} onSelect={openPlayer}/>)}
          {night && (nightLayout ? !nightSpeech : !focusPlayer) && (
            <NightRitual host={host}
              size={v.players.length} board={v.board}
              round={v.round}
              god={god}
              taskKind={stageView.taskKind ?? null}
              taskLabel={tasks[stageView.taskKind ?? ""] ?? "等待行动"}
              activeSeat={god ? active?.seat ?? null : null}
              activeName={god ? active?.name ?? "" : ""}
              inFlight={v.inFlight}
              retryingRequest={v.retryingRequest}
              running={v.running}
              pending={!!v.pending}
              error={v.error}
              startedAt={!replay ? v.nightStartedAt : null}
            />
          )}
          {!moonReader && !night && !stageSpeaker && !finaleLayout && (
            <div className="scene-caption" role="status">
              <Icon name={ended ? "cards" : dusk ? "archive" : "sun"} size={32} />
              <div><strong>{matchTitle}</strong><p>{matchDetail}</p></div>
            </div>
          )}
        </section>
        <aside className="chronicle">
          <div className="chronicle-heading">
            <div>
              <h2>{finaleLayout ? "终局记录" : moonLayout ? "观战记录" : "对局记录"}</h2>
            </div>
            {panelTab !== "speech" && panelTab !== "identity" && !(decision && panelTab==="votes") && <span className="event-count">{showingLines ? `${seeking ? 0 : v.privateState?.monologues?.length ?? 0} 条` : panelTab === "assessments" ? `${(v.assessments ?? []).length} 份` : `${eventList.length} 条`}</span>}
            <button
              className="log-toggle"
              onClick={() => setLogOpen((open) => !open)}
              aria-label={logOpen ? "收起记录栏" : "展开记录栏"}
              title={logOpen ? "收起记录栏，圆桌更宽" : "展开记录栏"}
            >
              <Icon name="panel" size={15} />{logOpen ? "收起" : "展开"}
            </button>
          </div>
          <Tabs
            className="chronicle-tabs"
            value={panelTab}
            onChange={(_, next: string) => decision ? setDecisionTab({key:decisionKey,tab:next}) : setTab(next)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="对局记录分类"
            sx={{
              px: 1,
              "& .MuiTab-root + .MuiTab-root": { ml: 1 },
            }}
          >
            {finaleLayout && <Tab value="identity" label="身份揭晓"/>}
            {voteLayout && <Tab value="votes" label="投票结果"/>}
            {moonLayout && !finaleLayout && <Tab value="speech" label={nightLayout ? "当前行动" : voteLayout ? "发言 / 遗言" : "当前发言"} />}
            {moonLayout && <Tab value="round" label="本轮记录" />}
            <Tab value="record" label={moonLayout ? "全部公开记录" : "公开记录"} />
            {god && <Tab value="monologues" label="内心独白" />}
            {!voteLayout && <Tab value="votes" label="投票结果" />}
            {(god || ended) && <Tab value="assessments" label="判断复盘" />}
            {god && <Tab value="private" label="私密情报" />}
          </Tabs>
          {(panelTab === "record" || panelTab === "round") && focusPlayer && focusSpeech?.live && focusSpeech.kind !== "wolfDiscuss" && !nightLayout && (
            <div className="record-live">{seatLabel(focusPlayer.id)} · {focusSpeech.kind === "lastWords" ? "正在发表遗言" : "正在发言"}</div>
          )}
          {finaleLayout && panelTab==="identity" ? <div className="moon-decision-scroll">{seeking ? <div className="moon-reader-empty" role="status">正在读取记录…</div> : <IdentityReveal v={v} art={prefs.bust} onSelect={openPlayer}/>}</div>
            : decision && panelTab==="votes" ? <div className="moon-decision-scroll">
              <BallotResults ballot={ballot} players={v.players} art={prefs.bust} collecting={groupVote||balloting} sheriffVote={v.taskKind==="sheriffVote"} seeking={seeking} onSelect={openPlayer}/>
              {!seeking&&eventGroups.length>0&&<details className="moon-ballot-history"><summary>完整历史投票记录</summary>{eventGroups.map(group=><section className="log-phase" key={group.key} aria-label={group.title}><h3 className="log-phase-title">{group.title}<span>{group.events.length} 条</span></h3>{group.events.map(e=><EventCard key={e.id} event={e} players={v.players} mentions={mentionProps}/>)}</section>)}</details>}
            </div>
            : nightLayout && panelTab==="speech" ? nightSpeaker && nightSpeech ?
            <DaySpeechReader player={nightSpeaker} index={v.players.indexOf(nightSpeaker)} speech={nightSpeech} privateNight
              line={nightSpeech===focusSpeech ? focusLine : undefined}
              affect={(god && draft?.emotion) || publicAffect(v,nightSpeaker)} replay={replay}
              motion={motion} clock={replay && nightSpeech===focusSpeech ? clock : undefined} playing={advancing}
              seats={mentions} onSelect={openPlayer} turnKey={(nightSpeech===focusSpeech ? (replay ? "replay:"+replaySpeech?.id : "live:"+draft?.attempt) : "held:"+lastNightAction?.id)+":"+nightSpeaker.id} showModel={prefs.names}
              follow={prefs.scroll} onFollow={scroll=>update({scroll})}/>
            : <NightActionPanel v={stageView} god={god} event={lastNightAction} seeking={seeking} replay={replay} seats={mentions} onSelect={openPlayer}/>
            : (dayLayout || voteLayout) && panelTab === "speech" ? daySpeaker && daySpeech ?
            <DaySpeechReader player={daySpeaker} index={v.players.indexOf(daySpeaker)} speech={daySpeech}
              line={daySpeech === focusSpeech ? focusLine : undefined}
              prior={waiting ? v.events.slice().reverse().find(e=>e.audience==="public"&&e.type==="speech"&&e.playerId!==daySpeaker.id)?.text : undefined}
              affect={(god && draft?.emotion) || publicAffect(v,daySpeaker)} replay={replay}
              motion={motion} clock={replay && daySpeech===focusSpeech ? clock : undefined} playing={advancing}
              seats={mentions} onSelect={openPlayer} turnKey={speechTurn+":"+daySpeaker.id} showModel={prefs.names}
              follow={prefs.scroll} onFollow={scroll=>update({scroll})}/>
            : <div className="moon-reader-empty" role="status"><Icon name="sun" size={34}/><strong>{matchTitle}</strong><p>{matchDetail}</p></div>
            : <div className="log-scroll" ref={logRef} aria-live="polite">
            {panelTab === "assessments" && (god || ended) && <AssessmentTimeline snapshots={seeking ? [] : v.assessments ?? []} players={v.players} round={v.round} />}
            {showingLines && <Monologues view={v} god={god} seeking={seeking} tasks={tasks} />}
            {!showingLines && panelTab !== "assessments" && !eventList.length && (
              <div className="empty-log">
                <Icon name={panelTab === "private" ? "lock" : "book"} size={30} />
                <p>
                  {panelTab === "votes"
                    ? "选票还没有揭晓"
                    : panelTab === "private"
                      ? "还没有私密行动"
                      : "还没有公开记录"}
                </p>
                <small>行动结束后写在这里</small>
              </div>
            )}
            {panelTab !== "assessments" && eventGroups.map((group) => (
              <section className="log-phase" key={group.key} aria-label={group.title}>
                <h3 className="log-phase-title">{group.title}<span>{group.events.length} 条</span></h3>
                {group.events.map((e) => <EventCard key={e.id} event={e} players={v.players} mentions={mentionProps} />)}
              </section>
            ))}
          </div>}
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
                    : v.retryingRequest ? "模型连接暂时异常，正在重试当前行动。已通过校验的结果会保留。"
                    : v.inFlight
                      ? groupVote
                        ? "正在并行收票，已通过校验的选票会保留。"
                        : "当前仅有 1 个请求在进行，暂停将停止后续调度。"
                      : `第 ${v.round} / ${v.limits.rounds} 轮`)}
            </p>
            {limited && v.limits.calls < 200 && <p>提高上限后可手动继续，后续请求可能产生费用。</p>}
            {v.error && !replay && !limited && <p>
              {mustRecover ? "现场已冻结。请通过异常恢复重新读取最后成功落盘的档案，禁止直接重试。" : fused ? "费用保护已熔断，请先核查或提高额度，历史占用不会退回。" : /HTTP 429/.test(v.error) ? "接口限流，请稍后重试，或更换模型。" :
                /HTTP 40[13]/.test(v.error) ? "请检查接口密钥和权限，修复后为该席位指定新连接。" :
                /HTTP 5\d\d|超时/.test(v.error) ? "服务暂时未响应，可重试当前行动或更换模型。" :
                "可重试当前行动，或在异常恢复中更换模型。"}
            </p>}
            {v.error && !replay && !limited && !fused && !mustRecover && (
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
                tabIndex={uiV2 && chapter.key!==currentChapter?-1:0}
                disabled={busy}
                onKeyDown={event=>{
                  if(!uiV2||!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
                  event.preventDefault();
                  const tabs=Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="tab"]:enabled')??[]);
                  const index=tabs.indexOf(event.currentTarget);
                  const target=event.key==="Home"?0:event.key==="End"?tabs.length-1:
                    (index+(event.key==="ArrowRight"?1:-1)+tabs.length)%tabs.length;
                  tabs[target]?.focus();
                }}
                className={chapter.key === currentChapter ? "is-current" : ""}
                onClick={() => void showChapter(chapter.cursor)}
              >
                {chapter.label}
              </button>
            ))}
          </div>
        )}
      </section>
      <footer className="page-footer">
        <span>{v.players.length} 个座位各自决策</span>
        <span>
          {v.mode === "demo"
            ? "演示对局不调用模型接口。"
            : "继续会一直推进，直到终局、暂停或请求失败。"}
        </span>
      </footer>
      <StageNotice message={notice} close={() => setNotice("")} />
      <TheatreDialog
        open={!!modal}
        onDismiss={() => setModal(null)} night={dark} busy={busy}
        fullWidth
        maxWidth={false}
        aria-label={dialogPage === "data" ? "数据管理中心" : dialogPage === "settings" ? "全局设置" : dialogPage === "archive" ? (uiV2 ? "对局档案" : "本机档案") : dialogPage === "recovery" ? "更换席位模型" : dialogPage === "new" ? "对局配置中心" : dialogPage === "rules" ? "完整游戏规则" : dialogPage === "identities" ? "身份图鉴" : dialogPage === "analysis" ? "上帝赛后复盘" : dialogPage === "config" ? "模型接入" : dialogPage === "player" ? selectedPlayer?.name + "的玩家详情" : "剧场详情"}
        panelClass={(dialogPage === "data" ? " data-dialog" : dialogPage === "settings" ? " settings-dialog" : "") + (dialogPage === "analysis" ? " review-dialog" + (uiV2 ? " moon-review-dialog" : "") : "") + (dialogPage === "player" ? " profile-dialog scene-" + scene : "") + (dialogPage === "new" && isMoonV2(window.location.search) ? " moon-setup-dialog" : "") + (uiV2 && dialogPage === "archive" ? " moon-archive-dialog" : "")}
        width={dialogPage === "data" ? 1040 : dialogPage === "settings" ? 850 : dialogPage === "new" ? (isMoonV2(window.location.search) ? 1440 : 940) : dialogPage === "analysis" ? (uiV2 ? undefined : 980) : dialogPage === "player" ? 680 : dialogPage === "rules" || dialogPage === "identities" ? 820 : 620}
        pageKey={dialogPage === "player" ? selected : dialogPage}
      >
        {dialogPage === "identities" && (
          <>
            <span className="eyebrow">月下疑局　/　角色手册</span>
            <h2>身份图鉴</h2>
            <p className="modal-intro">
              狼人、女巫、预言家、村民、守卫、猎人、白痴、白狼王。实际玩家身份按观战视角展示。
            </p>
            <RoleGallery
              counts={Object.fromEntries(roster.map((r) => [r.role, r.count]))}
            />
            <Button variant="text" onClick={() => setModal("rules")} sx={{ mt: 2 }}>
              返回游戏规则
            </Button>
          </>
        )}
        {dialogPage === "analysis" && (
          uiV2 ? <ReviewWorkspace key={v.id} gameId={v.id} active={modal==="analysis" && ended} initialEventId={reviewAnchor?.gameId===v.id?reviewAnchor.eventId:undefined} theme={dark?"night":"day"} art={prefs.bust}
            report={analysis} reportLoading={analysisLoading} reportError={analysisError} onRetryReport={()=>void openAnalysis()}
            onGenerateVoices={()=>{if(window.confirm("将发起真实模型赛后点评及寄语请求，可能产生费用。确认生成？"))void openAnalysis(true);}}
            onReturn={()=>setModal(null)}
            onReplay={(gameId,frame,eventId)=>{
              if (gameId!==v.id || !ended || modal!=="analysis") return;
              // Explicit god review -> read-only replay, never a live step.
              setReviewReturn({gameId,cursor,god,eventId});
              setPlaying(false);setGod(true);setCursor(frame);setImmersive(false);setModal(null);
            }}/>
          : analysis
            ? <PostgameAnalysisReport report={analysis} voices={analysis.voices} />
            : <div className="analysis-loading"><span className="ritual-breath" /><p>正在读取完整存档并整理赛程…</p></div>
        )}
        {dialogPage === "rules" && (
          <>
            <span className="eyebrow">BEFORE THE CURTAIN RISES</span>
            <h2>一张圆桌，{v.players.length} 个秘密。</h2>
            <p className="modal-intro">
              本剧场使用自定义 {v.players.length} 人规则，由程序裁判执行。
            </p>
            <RulesQuickStart rule={v.limits.winRule} />
            <div className="role-roster">
              {roster.map((r) => (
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
                  <span>{String(i + 1).padStart(2, "0")}</span>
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
        {dialogPage === "data" && <DataCenter {...settings} onConfig={updateConfig} onModels={() => setModal("config")} />}
        {dialogPage === "settings" && <SettingsCenter {...settings} onArchive={openArchive} onData={() => setModal("data")} onModels={() => setModal("config")} onRules={() => setModal("rules")} />}
        {dialogPage === "new" && <MatchSetup restart busy={busy} config={config}
          moonTheme={isMoonV2(window.location.search) ? (dark ? "night" : "day") : undefined} onCancel={() => setModal(null)} onConfig={updateConfig}
          initial={prefs.restartFrom === "defaults" ? defaultSetup(prefs, !!config?.ready) : { mode: v.mode, size: v.players.length, board: v.board, winRule: v.limits.winRule ?? DEFAULT_WIN_RULE, rounds: v.limits.rounds,
            calls: v.limits.calls, maxTokens:guard?.policy.tokens,
            maxCny:guard?.policy.costMicros===undefined?undefined:guard.policy.costMicros/1e6, seats: resizeSeats([], v.players.length) }}
          onApply={requestGame} />}
        {dialogPage === "config" && !config && <p role="status">正在读取模型配置，请确认本机服务已启动。</p>}
        {dialogPage === "config" && config && <ModelConnections config={config} onChange={updateConfig} />}
        {(dialogPage === "archive" || dialogPage === "recovery") && <ArchivePanel
          records={records} results={results} busy={busy} god={god} running={v.running}
          loadState={uiV2 && dialogPage === "archive" ? archiveLoad : undefined} onRetry={() => void openArchive()}
          direct={dialogPage === "recovery" ? v.id : undefined}
          moon={uiV2 && dialogPage === "archive" ? { theme: dark ? "night" : "day", active: modal === "archive", returnLabel: "返回剧场",
            onReturn: () => setModal(null), onToggleTheme: () => update({theme: dark ? "light" : "dark"}), onSettings: () => setModal("settings") } : undefined}
          memory={archiveMemory} onRemember={setArchiveMemory} onReplay={(id,frame)=>void openReplay(id,frame,"archive")} onResume={resumeGame} onConfig={() => setModal("config")} />}
        {dialogPage === "player" && selectedPlayer && (
          <PlayerProfile key={selectedPlayer.id} mentions={mentionProps} view={v} player={selectedPlayer}
            god={god} replay={replay} seeking={seeking}
            tasks={tasks}
            renderEvent={e => <EventCard key={e.id} event={e} players={v.players} mentions={mentionProps} />} />
        )}
        </TheatreDialog>
    </div>
    </ThemeProvider>
  );
}
function EventCard({
  event: e,
  players,
  mentions,
}: {
  mentions: MentionProps;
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
  const plan = e.type==="wolfDiscuss" && e.audience==="private"
    ? (e.data as {wolfPlan?:WolfPlan} | undefined)?.wolfPlan : undefined;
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
        (["dawn", "votes", "exile", "tie", "wolfBomb", "hunterShoot", "hunterTrigger", "wolfVote", "inspect", "potion", "guard", "exposure", "badge"].includes(e.type) ? "key-event" : "")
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
        <p><Emphasized text={naturalSeats(e.text)} mentions={["speech", "lastWords", "wolfDiscuss"].includes(e.type) ? mentions : undefined} /></p>
      )}
      {plan && <div className="wolf-proposal" aria-label="个人提议">
        <span>{{lead:"主跳",support:"接应",hide:"潜伏",distance:"切割"}[plan.duty]}</span>
        {plan.attack && <span>提议夜袭 {byId(plan.attack)?.name}</span>}
        {plan.push && <span>拟放逐 {byId(plan.push)?.name}</span>}
      </div>}
    </article>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
