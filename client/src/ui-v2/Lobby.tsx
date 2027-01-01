import { useEffect, useState } from "react";
import type { Setup } from "../../../shared/lineup";
import type { RecordItem } from "../Recovery";
import { api } from "../api";
import { MoonButton, MoonShell, type MoonDestination, type MoonUtility } from "./Shell";
import type { MoonTheme } from "./tokens";
import { lobbyMatchPhase, lobbyMatchTitle, type LobbyMatch } from "./match";

export const lobbyArt = {
  day: "/ui-v2/lobby-day.webp",
  night: "/ui-v2/lobby-night.webp",
} as const;
const results: Record<string, string> = { good: "好人胜利", wolves: "狼人胜利", draw: "平局", aborted: "已中止" };
export function recentMatches(records: RecordItem[]) {
  return [...records].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3);
}
/** Thematic editorial covers, never represented as snapshots of the recorded match. */
export function archiveCover(record: RecordItem, theme: MoonTheme) {
  if (record.result === "good") return lobbyArt.day;
  if (record.result === "wolves") return lobbyArt.night;
  return lobbyArt[theme];
}

export type LobbyV2Props = {
  theme: MoonTheme;
  motion: string;
  modal: string | null;
  busy: boolean;
  quickMode: Setup["mode"];
  liveMatch?: LobbyMatch | null;
  onToggleTheme: () => void;
  onModal: (modal: string | null) => void;
  onStart: () => void;
  onStartDemo: () => void;
  onReturnLive?: () => void;
  onOpenArchive: (local?: RecordItem[]) => void;
  onOpenStudio: () => void;
  onOpenRecord: (id: string) => void;
};

export type RecentState = { state: "loading" | "error" } | { state: "ready"; records: RecordItem[] };

/** Only reads real archive metadata; all mutations and game/session actions belong to App. */
export function LobbyV2(props: LobbyV2Props) {
  const [recent, setRecent] = useState<RecentState>({ state: "loading" });
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setRecent({ state: "loading" });
    api<RecordItem[]>("records").then(records => {
      if (active) setRecent({ state: "ready", records: recentMatches(records) });
    }).catch(() => { if (active) setRecent({ state: "error" }); });
    return () => { active = false; };
  }, [attempt]);
  return <LobbyV2View {...props} recent={recent} onRetry={() => retry(i => i + 1)} />;
}

function LobbyScene({ theme, motion }: { theme: MoonTheme; motion: string }) {
  return <div className="moon-lobby-art" data-moon-motion={motion} aria-hidden="true">
    {/* Both layers share the camera composition. Switch opacity rather than remounting the scene. */}
    <img src={lobbyArt.day} alt="" className="moon-scene-day" data-active={theme === "day"} fetchPriority={theme === "day" ? "high" : "low"} draggable={false} />
    <img src={lobbyArt.night} alt="" className="moon-scene-night" data-active={theme === "night"} fetchPriority={theme === "night" ? "high" : "low"} draggable={false} />
    <div className="moon-scene-scrim" />
  </div>;
}

/** A presentation-only layer so every archive state can be verified without network or storage. */
export function LobbyV2View(props: LobbyV2Props & { recent: RecentState; onRetry: () => void }) {
  const { recent } = props;
  const current: MoonDestination = props.modal === "archive" || props.modal === "characters" || props.modal === "studio" ? props.modal : "lobby";
  function navigate(destination: MoonDestination) {
    if (destination === "lobby") props.onModal(null);
    else if (destination === "archive") props.onOpenArchive();
    else if (destination === "studio") props.onOpenStudio();
    else props.onModal("characters");
  }
  function utility(destination: MoonUtility) { props.onModal(destination); }
  const hasLive = !!props.onReturnLive;
  const match = hasLive ? props.liveMatch : undefined;
  const headline = match ? lobbyMatchTitle(match) : hasLive ? "继续当前对局" : "剧场大厅";
  return <MoonShell theme={props.theme} current={current} onNavigate={navigate} onUtility={utility} onToggleTheme={props.onToggleTheme}
    backdrop={<LobbyScene theme={props.theme} motion={props.motion} />}>
    <div className="moon-lobby-inner">
      <section className="moon-entrance" aria-labelledby="moon-lobby-title">
        <p className="moon-lobby-state"><span className={hasLive ? "moon-state-live" : "moon-state-idle"} aria-hidden="true" />{hasLive ? match?.running ? "对局进行中" : "对局待续" : "等待开场"}</p>
        <h1 id="moon-lobby-title">{headline}</h1>
        <p className="moon-lead">{match ? lobbyMatchPhase(match) : hasLive ? "回到原有现场，继续未完结的对局。" : "选择一场对局，见证十二位角色的推理与故事。"}</p>
        <div className="moon-entrance-actions">
          {hasLive ? <MoonButton variant="primary" disabled={props.busy} onClick={props.onReturnLive}>
            <span className="moon-play-icon" aria-hidden="true" />{props.busy ? "正在入席…" : "返回现场"}
          </MoonButton> : <MoonButton variant="primary" disabled={props.busy} onClick={() => props.onModal("setup")}>
            <span className="moon-play-icon" aria-hidden="true" />{props.busy ? "正在入席…" : "配置新对局"}
          </MoonButton>}
          <div className="moon-new-match">
            {hasLive && <h2>开启新对局</h2>}
            <div className="moon-alternate-actions">
              {hasLive && <MoonButton variant="quiet" disabled={props.busy} onClick={() => props.onModal("setup")}>配置新对局 <span aria-hidden="true">↗</span></MoonButton>}
              <MoonButton variant="quiet" disabled={props.busy} onClick={props.onStartDemo}><span className="moon-mini-play" aria-hidden="true" />观看演示局</MoonButton>
              {props.quickMode === "model" && <MoonButton variant="quiet" disabled={props.busy} onClick={props.onStart}>快速 AI 对局 <span aria-hidden="true">→</span></MoonButton>}
            </div>
            <p className="moon-meta">演示局 · 6 人入门局 · 不调用模型接口</p>
            {props.quickMode === "model" && <p className="moon-meta">快速 AI 对局使用已配置模型，按量计费，启动前确认预算。</p>}
          </div>
        </div>
      </section>
      <section className="moon-recent" aria-labelledby="moon-recent-title">
        <div className="moon-section-heading">
          <h2 id="moon-recent-title">最近对局</h2>
          <MoonButton variant="quiet" onClick={() => props.onOpenArchive()}>全部档案 <span aria-hidden="true">→</span></MoonButton>
        </div>
        {recent.state === "loading" && <p className="moon-meta" role="status">正在读取本机档案…</p>}
        {recent.state === "error" && <div className="moon-recent-empty" role="status">暂时无法读取档案 <MoonButton variant="quiet" onClick={props.onRetry}>重试</MoonButton></div>}
        {recent.state === "ready" && (recent.records.length ? <ol className="moon-records">
          {recent.records.map((record, index) => <li key={record.id}>
            <button type="button" className="moon-record" disabled={props.busy} onClick={() => props.onOpenRecord(record.id)}>
              <span className="moon-record-cover" data-cover-position={index}><img src={archiveCover(record, props.theme)} alt="" loading="lazy" /></span>
              <span className="moon-record-main"><span className="moon-record-title">{record.mode === "demo" ? "演示局" : "模型局"} · 第 {record.round} 轮</span>
                <span className="moon-record-status">{record.result ? results[record.result] ?? "已结束" : "未完结"}</span></span>
              <time className="moon-record-meta" dateTime={record.createdAt}>{new Date(record.createdAt).toLocaleDateString("zh-CN")}</time>
            </button>
          </li>)}
        </ol> : <p className="moon-meta" role="status">还没有对局档案。开始第一局后，回放会出现在这里。</p>)}
      </section>
    </div>
  </MoonShell>;
}
