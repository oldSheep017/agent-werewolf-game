import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { view, Role, Event, Audit } from "../../server/engine";
import "./style.css";
import "./theatre-theme.css";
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
};
const phases: Record<string, string> = {
  ready: "静候开幕",
  night: "夜幕降临",
  day: "白昼议事",
  tie: "平票辩论",
  finished: "终幕揭晓",
};
const tasks: Record<string, string> = {
  wolfDiscuss: "狼人私密讨论",
  wolfVote: "狼人选择目标",
  inspect: "预言家查验",
  potion: "女巫用药",
  speak: "公开发言",
  vote: "封存选票",
};
const results: Record<string, string> = {
  good: "好人阵营获胜",
  wolves: "狼人阵营获胜",
  draw: "本局平局",
  aborted: "对局中止",
};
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
        <path d="M8 5v14M16 5v14" />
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
    gear: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="m9 3 6 0 1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Z" />
      </>
    ),
    arrow: <path d="m8 5 7 7-7 7" />,
    check: <path d="m5 12 4 4L20 5" />,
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
function App() {
  const [artStyle, setArtStyle] = useState<CardVariant>(() =>
    localStorage.getItem("theater-card-style") === "anime" ? "anime" : "flat",
  );
  const [v, setV] = useState<View | null>(null),
    [config, setConfig] = useState<Config | null>(null),
    [god, setGod] = useState(false),
    [cursor, setCursor] = useState<number | null>(null),
    [recordId, setRecordId] = useState<string | null>(null),
    [modal, setModal] = useState<string | null>(() =>
      localStorage.getItem("theater-rules-v1") ? "" : "rules",
    ),
    [selected, setSelected] = useState<string | null>(null),
    [tab, setTab] = useState("record"),
    [records, setRecords] = useState<RecordItem[]>([]),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [mode, setMode] = useState("demo"),
    [maxRounds, setMaxRounds] = useState(8),
    [budget, setBudget] = useState(120),
    [playing, setPlaying] = useState(false);
  const logRef = useRef<HTMLDivElement>(null),
    requestSerial = useRef(0),
    context = useRef("");
  context.current = `${god}:${cursor}:${recordId}`;
  async function refresh() {
    const serial = ++requestSerial.current,
      key = context.current;
    try {
      const query = new URLSearchParams({ god: String(god) });
      if (cursor !== null) query.set("cursor", String(cursor));
      if (recordId) query.set("id", recordId);
      const next = await api<View>("state?" + query);
      if (serial === requestSerial.current && key === context.current)
        setV(next);
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  useEffect(() => {
    void api<Config>("config")
      .then(setConfig)
      .catch((e) => setNotice(e.message));
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 650);
    return () => clearInterval(timer);
  }, [god, cursor, recordId]);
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
  const replay = cursor !== null || !!recordId;
  function changeView(next: boolean) {
    setGod(next);
    if (!next) {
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
  async function newGame() {
    setBusy(true);
    try {
      await api("new", { mode, rounds: maxRounds, calls: budget });
      requestSerial.current++;
      setRecordId(null);
      setCursor(null);
      setPlaying(false);
      setSelected(null);
      setModal(null);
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
    ended = v.stage === "finished";
  const eventList = v.events
    .filter((e) => god || e.audience === "public")
    .filter((e) =>
      tab === "votes"
        ? ["votes", "tie", "exile"].includes(e.type)
        : tab === "private"
          ? e.audience !== "public"
          : e.audience === "public",
    );
  const lastSpeech = v.events.filter((e) => e.type === "speech").at(-1);
  const selectedPlayer = v.players.find((p) => p.id === selected);
  const status = replay
    ? "回放中"
    : v.inFlight
      ? v.running
        ? "等待玩家响应"
        : "已暂停 · 当前请求仍在完成"
      : v.pending
        ? "已暂停 · 有一份响应待提交"
        : v.running
          ? "演出进行中"
          : v.error
            ? "异常暂停"
            : ended
              ? "演出结束"
              : "已暂停";
  const goLive = () => {
    setRecordId(null);
    setCursor(null);
    setPlaying(false);
  };
  const stylePicker = (
    <div className="card-style-switch" role="group" aria-label="身份卡画风">
      {(["flat", "anime"] as CardVariant[]).map((variant) => (
        <button
          key={variant}
          className={artStyle === variant ? "selected" : ""}
          onClick={() => {
            setArtStyle(variant);
            localStorage.setItem("theater-card-style", variant);
          }}
        >
          {variant === "flat" ? "扁平插画" : "动画插画"}
        </button>
      ))}
    </div>
  );
  return (
    <div className={"app " + (night ? "is-night" : "is-day")}>
      <header className="masthead">
        <div className="brand">
          <div className="brand-mark">
            <Wolf size={36} />
          </div>
          <div>
            <h1>
              月下疑局<span>智能体狼人杀剧场</span>
            </h1>
            <p>THE AGENT WEREWOLF THEATRE</p>
          </div>
        </div>
        <nav>
          <button onClick={() => setModal("identities")}>
            <Icon name="cards" />
            身份图鉴
          </button>
          <button onClick={() => setModal("rules")}>
            <Icon name="book" />
            游戏规则
          </button>
          <button onClick={openArchive}>
            <Icon name="archive" />
            本机档案
          </button>
          <button onClick={() => setModal("config")}>
            <Icon name="gear" />
            模型接入
            <span className={"config-dot " + (config?.ready ? "ready" : "")} />
          </button>
        </nav>
      </header>
      <div className="subhead">
        <div className="scene-title">
          <span className="live-dot" />
          <span>{v.mode === "demo" ? "演示剧场" : "真实模型剧场"}</span>
          <span className="slash">/</span>
          <span className="muted">六人简化局</span>
          <span className="mode-tag">
            {v.mode === "demo"
              ? "规则机器人 · 非真实 AI"
              : config?.model || "独立模型请求"}
          </span>
        </div>
        <div className="view-switch" role="group" aria-label="观战视角">
          <button
            className={!god ? "selected" : ""}
            onClick={() => changeView(false)}
          >
            <Icon name="eye" size={15} />
            普通观战
          </button>
          <button
            className={god ? "selected god" : ""}
            onClick={() => changeView(true)}
          >
            <Icon name="lock" size={14} />
            上帝视角
          </button>
        </div>
      </div>
      <p className="seat-brand-note">
        {v.mode === "demo"
          ? "演示机器人 · Logo 仅作席位标识，不调用真实模型。"
          : "SiliconFlow 多模型实战 · 六个不同 Agent · 图标跟随真实模型 · 每局独立随机座位与身份"}
      </p>
      <main className={"theatre-layout" + (seeking ? " is-seeking" : "")}>
        <section className="stage-panel" aria-label="六人圆桌剧场">
          <div className="stage-top">
            <div>
              <span className="eyebrow">
                {night
                  ? "ACT I · UNDER THE MOON"
                  : "THE TABLE · EVERY WORD COUNTS"}
              </span>
              <h2>
                {ended ? results[v.result!] : phases[v.stage]}
                <span>{v.round ? `第 ${v.round} 轮` : "序章"}</span>
              </h2>
            </div>
            <div className="alive-count">
              <span>{v.players.filter((p) => p.alive).length}</span> / 6{" "}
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
          <div className="arena">
            <div className="orbit orbit-outer" />
            <div className="orbit orbit-inner" />
            <div className="table">
              <div className="table-border" />
              <div className="table-center">
                <div className="celestial">
                  <Icon name={night ? "moon" : "sun"} size={37} />
                </div>
                <span className="table-kicker">
                  {ended
                    ? "THE FINAL CURTAIN"
                    : night
                      ? "NIGHT FALLS"
                      : "TRUTH OR LIES"}
                </span>
                <h3>
                  {ended
                    ? results[v.result!]
                    : v.stage === "ready"
                      ? "故事，尚未开始"
                      : night
                        ? "闭眼之后，暗流涌动"
                        : "每一句话，都有重量"}
                </h3>
                <div className="table-divider">
                  <i />
                  <span>✦</span>
                  <i />
                </div>
                <p>
                  {replay
                    ? "此刻的记录"
                    : v.error
                      ? "请求未完成，等待重试"
                      : v.activeId
                        ? `${active?.name} · ${tasks[v.taskKind ?? ""] ?? "等待行动"}`
                        : night
                          ? "夜间行动进行中"
                          : ended
                            ? "身份已公开，可回看全局"
                            : "六个身份，一场未知的博弈"}
                </p>
              </div>
              <span className="table-label">
                NO. {v.id.slice(0, 6).toUpperCase()}
              </span>
            </div>
            {v.players.map((p, i) => {
              const positions = [
                [27, 18],
                [73, 18],
                [90, 45],
                [73, 79],
                [27, 79],
                [10, 45],
              ];
              const isActive = p.alive && v.activeId === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setSelected(p.id);
                    setModal("player");
                  }}
                  style={
                    {
                      left: positions[i][0] + "%",
                      top: positions[i][1] + "%",
                      "--person": p.color,
                    } as React.CSSProperties
                  }
                  className={
                    "player player-" +
                    i +
                    (p.role
                      ? ` identity-known role-${p.role}`
                      : " identity-hidden") +
                    (isActive ? " active" : "") +
                    (!p.alive ? " eliminated" : "")
                  }
                  data-role={p.role ?? "hidden"}
                  aria-label={`${p.name}，${p.role ? roles[p.role] : "身份未公开"}，${p.alive ? "存活" : "已淘汰"}，查看身份卡与记录`}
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
                    <span className="seat-number">0{i + 1}</span>
                    {isActive && (
                      <span className="speaking-indicator">
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                    {!p.alive && (
                      <span className="eliminated-label">已离席</span>
                    )}
                  </div>
                  <div className="player-name">
                    <span title={p.name}>{p.name}</span>
                    <span className={"life-dot " + (p.alive ? "alive" : "")} />
                  </div>
                  <RoleBadge role={p.role} />
                  <span
                    className="player-style"
                    title={`${p.agent?.modelId ?? "演示机器人"} · ${p.tag}`}
                  >
                    {p.name === agentLabel(p, i) ? p.tag : agentLabel(p, i)}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="stage-caption">
            {lastSpeech ? (
              <>
                <div className="quote-avatar">
                  {v.players
                    .find((p) => p.id === lastSpeech.playerId)
                    ?.name.slice(0, 1)}
                </div>
                <div>
                  <span>
                    {v.players.find((p) => p.id === lastSpeech.playerId)?.name}{" "}
                    <small>· 最近公开发言</small>
                  </span>
                  <p>“{lastSpeech.text}”</p>
                </div>
              </>
            ) : (
              <>
                <div className="quote-avatar">
                  <Icon name="moon" />
                </div>
                <div>
                  <span>入席须知</span>
                  <p>
                    {god
                      ? "你能看到秘密，但这些信息不会进入任何其他玩家的请求。"
                      : "这里没有全知的编剧。每位玩家，只能根据自己知道的事作出选择。"}
                  </p>
                </div>
              </>
            )}
          </div>
          <div className="stage-footnote">
            <span>
              ✦{" "}
              {god
                ? "上帝视角含角色秘密 · 策略摘要仅为模型自述"
                : "观众只能看到公开信息 · 点击玩家查看发言历史"}
            </span>
            <span>本机自动保存</span>
          </div>
        </section>
        <aside className="chronicle">
          <div className="chronicle-heading">
            <div>
              <span className="eyebrow">THE CHRONICLE</span>
              <h2>剧场纪事</h2>
            </div>
            <span className="event-count">{eventList.length} 条</span>
          </div>
          <div className="log-tabs">
            <button
              className={tab === "record" ? "selected" : ""}
              onClick={() => setTab("record")}
            >
              公开记录
            </button>
            <button
              className={tab === "votes" ? "selected" : ""}
              onClick={() => setTab("votes")}
            >
              投票结果
            </button>
            {god && (
              <button
                className={tab === "private" ? "selected" : ""}
                onClick={() => setTab("private")}
              >
                私密情报
              </button>
            )}
          </div>
          <div className="log-scroll" ref={logRef} aria-live="polite">
            {!eventList.length && (
              <div className="empty-log">
                <Icon name={tab === "private" ? "lock" : "book"} size={30} />
                <p>
                  {tab === "votes"
                    ? "选票尚未揭晓"
                    : tab === "private"
                      ? "还没有私密行动"
                      : "静候第一句话"}
                </p>
                <small>事件发生后会记录在这里</small>
              </div>
            )}
            {eventList.map((e) => (
              <EventCard key={e.id} event={e} players={v.players} />
            ))}
          </div>
          <div className="referee">
            <div>
              <span className={"status-light " + (v.running ? "on" : "")} />
              <b>程序裁判</b>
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
                      : `第 ${v.round} / ${v.limits.rounds} 轮 · 所有行动经校验后结算`)}
            </p>
            {v.error && !replay && (
              <button
                className="retry-button"
                onClick={() => control("step")}
                disabled={busy || v.inFlight}
              >
                重试当前行动
              </button>
            )}
          </div>
        </aside>
      </main>
      <section className="control-bar" aria-label="对局控制">
        <div className="playback-controls">
          <button
            className="primary"
            disabled={busy || (!replay && (ended || v.running))}
            onClick={() => {
              if (replay) {
                setPlaying(!playing);
              } else void control("run");
            }}
          >
            <Icon name={replay && playing ? "pause" : "play"} size={18} />
            {replay
              ? playing
                ? "暂停回放"
                : "播放回放"
              : v.stage === "ready"
                ? "开始演出"
                : v.error
                  ? "重试并继续"
                  : "继续演出"}
          </button>
          {!replay && (
            <>
              <button
                className="icon-button"
                aria-label="暂停"
                title="暂停后不再发起新请求"
                onClick={() => control("pause")}
                disabled={busy || (!v.running && !v.inFlight)}
              >
                <Icon name="pause" />
              </button>
              <button
                className="secondary"
                onClick={() => control("step")}
                disabled={busy || v.running || v.inFlight || ended}
              >
                <Icon name="step" />
                单步
              </button>
            </>
          )}
          <span className="control-separator" />
          <button
            className="text-button"
            onClick={() => {
              setMode(v.mode);
              setModal("new");
            }}
          >
            <Icon name="reset" />
            重新开局
          </button>
        </div>
        <div className="usage">
          <div>
            <span>{v.mode === "demo" ? "机器人决策" : "模型请求"}</span>
            <strong>
              {v.usage.calls}
              <small> / {v.limits.calls}</small>
            </strong>
          </div>
          <div>
            <span>累计请求耗时</span>
            <strong>
              {(v.usage.elapsedMs / 1000).toFixed(1)}
              <small> s</small>
            </strong>
          </div>
          <div>
            <span>Token 用量</span>
            <strong>
              {v.mode === "demo"
                ? "—"
                : (v.usage.inputTokens + v.usage.outputTokens).toLocaleString()}
              <small>{v.usage.unknownUsage ? " + 未知" : ""}</small>
            </strong>
          </div>
          {v.usage.costAvailable && (
            <div>
              <span>{v.usage.unknownUsage ? "已知用量估算" : "估算费用"}</span>
              <strong>¥ {v.usage.estimatedCost.toFixed(4)}</strong>
            </div>
          )}
        </div>
      </section>
      <section className="timeline">
        <button
          onClick={async () => {
            if (!replay && v.running) await control("pause");
            setCursor(replay ? Math.max(0, (cursor ?? v.cursor) - 1) : 0);
            setPlaying(false);
          }}
        >
          <Icon name="archive" size={15} />
          {replay ? "回放进度" : "事件回放"}
        </button>
        <input
          aria-label="回放事件位置"
          type="range"
          min="0"
          max={Math.max(0, v.frameCount - 1)}
          value={cursor ?? v.cursor}
          onChange={(e) => {
            if (v.running) void control("pause");
            setModal(null);
            setPlaying(false);
            setCursor(Number(e.target.value));
          }}
        />
        <span>
          {(cursor ?? v.cursor) + 1} / {v.frameCount}
        </span>
        <button onClick={exportGame}>
          <Icon name="download" size={14} />
          导出{god ? "上帝视角" : "公开记录"}
        </button>
      </section>
      <footer className="page-footer">
        <span>六个独立视角 · 同一个未知结局</span>
        <span>
          {v.mode === "demo"
            ? "演示模式不调用模型接口，不消耗额度。"
            : "每次继续最多推进一轮；价格未核实时不估算费用。"}
        </span>
      </footer>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {!!modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <section
            className={
              "modal " +
              (modal === "rules"
                ? "rules-modal"
                : modal === "identities"
                  ? "identity-modal"
                  : "")
            }
            role="dialog"
            aria-modal="true"
            aria-label={modal === "rules" ? "完整游戏规则" : "剧场详情"}
          >
            <button
              className="modal-close"
              aria-label="关闭"
              onClick={() => setModal(null)}
            >
              <Icon name="close" />
            </button>
            {modal === "identities" && (
              <>
                <span className="eyebrow">IDENTITY CARD COLLECTION</span>
                <h2>四种身份，四种立场。</h2>
                <p className="modal-intro">
                  狼人、女巫、预言家、村民。卡底标注身份名称，实际玩家身份按观战视角展示。
                </p>
                {stylePicker}
                <RoleGallery variant={artStyle} />
              </>
            )}
            {modal === "rules" && (
              <>
                <span className="eyebrow">BEFORE THE CURTAIN RISES</span>
                <h2>一张圆桌，六个秘密。</h2>
                <p className="modal-intro">
                  本剧场使用自定义六人简化规则，由程序裁判执行。
                </p>
                <div className="role-roster">
                  <span>
                    狼人 <b>× 2</b>
                  </span>
                  <span>
                    预言家 <b>× 1</b>
                  </span>
                  <span>
                    女巫 <b>× 1</b>
                  </span>
                  <span>
                    村民 <b>× 2</b>
                  </span>
                </div>
                {stylePicker}
                <RoleGallery variant={artStyle} />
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
                <button
                  className="primary wide"
                  onClick={() => {
                    localStorage.setItem("theater-rules-v1", "yes");
                    setModal(null);
                  }}
                >
                  已了解，进入剧场 <Icon name="arrow" size={16} />
                </button>
              </>
            )}
            {modal === "new" && (
              <>
                <span className="eyebrow">A NEW STORY</span>
                <h2>重新拉开帷幕</h2>
                <p className="modal-intro">
                  本局已自动存入本机档案。新局会独立随机抽取六个不同
                  Agent、分配座位人物和身份。
                </p>
                <div className="mode-options">
                  <button
                    onClick={() => setMode("demo")}
                    className={mode === "demo" ? "selected" : ""}
                  >
                    <b>演示模式</b>
                    <span>规则机器人，不消耗接口额度</span>
                  </button>
                  <button
                    disabled={!config?.ready}
                    onClick={() => setMode("model")}
                    className={mode === "model" ? "selected" : ""}
                  >
                    <b>真实模型</b>
                    <span>
                      {config?.ready
                        ? `从 ${config.agents?.length ?? 6} 个模型随机选六`
                        : "尚未配置 · 查看模型接入"}
                    </span>
                  </button>
                </div>
                <div className="form-row">
                  <label>
                    最长轮数
                    <input
                      type="number"
                      min="1"
                      max="12"
                      value={maxRounds}
                      onChange={(e) => setMaxRounds(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    本局请求预算
                    <input
                      type="number"
                      min="1"
                      max="200"
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                    />
                  </label>
                </div>
                <p className="help">
                  请求预算包含非法输出的重试。每次继续最多推进一轮；上限只会中止对局，不强行判胜。
                </p>
                <button
                  className="primary wide"
                  disabled={busy}
                  onClick={newGame}
                >
                  让六位玩家入席 <Icon name="arrow" size={16} />
                </button>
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
                  SiliconFlow
                  候选模型已分别通过真实接口连通性测试。每局随机抽六个不同模型，各玩家独立请求。单次超时
                  45 秒，正文上限 500 Token；实际用量以接口返回为准。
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
                <div className="archive-list">
                  {records.map((r) => (
                    <button
                      key={r.id}
                      onClick={async () => {
                        if (v.running) await control("pause");
                        setRecordId(r.id);
                        setCursor(0);
                        setPlaying(false);
                        setModal(null);
                      }}
                    >
                      <div>
                        <b>
                          {new Date(r.createdAt).toLocaleString("zh-CN", {
                            hour12: false,
                          })}
                        </b>
                        <span>
                          {r.mode === "demo" ? "演示机器人" : "真实模型"} · 第{" "}
                          {r.round} 轮 ·{" "}
                          {r.result ? results[r.result] : "未完结"}
                        </span>
                      </div>
                      <span>
                        {r.frameCount} 帧 <Icon name="arrow" size={14} />
                      </span>
                    </button>
                  ))}
                </div>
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
                <h3 className="detail-label">公开发言历史</h3>
                <div className="history-list">
                  {v.events
                    .filter(
                      (e) => e.type === "speech" && e.playerId === selected,
                    )
                    .map((e) => (
                      <EventCard key={e.id} event={e} players={v.players} />
                    ))}
                  {!v.events.some(
                    (e) => e.type === "speech" && e.playerId === selected,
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
          </section>
        </div>
      )}
    </div>
  );
}
function EventCard({
  event: e,
  players,
}: {
  event: Omit<Event, "audience"> & { audience: string };
  players: { id: string; name: string; color: string }[];
}) {
  const p = players.find((p) => p.id === e.playerId);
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
        (e.type === "result" ? "result-event" : "")
      }
    >
      <div className="event-meta">
        <span>
          {e.audience !== "public" && <Icon name="lock" size={11} />}{" "}
          {p ? (
            <>
              <i style={{ background: p.color }} />
              {p.name}
            </>
          ) : e.type === "votes" ? (
            "票箱揭晓"
          ) : (
            "程序裁判"
          )}
        </span>
        <time>
          {e.round
            ? `第 ${e.round} ${e.stage === "night" ? "夜" : "日"}`
            : "序章"}
          {e.type === "strategy" ? " · 策略自述" : ""}
        </time>
      </div>
      {votes ? (
        <div className="vote-list">
          <span className="help">
            {votes.runoff ? "第二轮投票" : "第一轮投票"}
          </span>
          {Object.entries(votes.votes).map(([id, target]) => (
            <div key={id}>
              <span>{players.find((p) => p.id === id)?.name}</span>
              <span className="vote-arrow">→</span>
              <b>{players.find((p) => p.id === target)?.name ?? "弃票"}</b>
            </div>
          ))}
        </div>
      ) : (
        <p>{e.text}</p>
      )}
    </article>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
