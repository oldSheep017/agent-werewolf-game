import { useId, useState, type ReactNode } from "react";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { Avatar, agentLabel } from "./Avatar";
import { Monologues } from "./Monologues";
import { AssessmentTimeline } from "./Assessments";
import { CognitionPanel } from "./Cognition";
import { IDENTITY_CARDS, RoleCard } from "./IdentityCards";
import { Emphasized, type MentionProps } from "./speech-mark";
import { naturalSeats } from "./viewpoint";
import type { View } from "./view-types";

type Props = {
  view: View;
  player: View["players"][number];
  god: boolean;
  seeking: boolean;
  replay: boolean;
  tasks: Record<string, string>;
  mentions?: MentionProps;
  renderEvent: (event: View["events"][number]) => ReactNode;
};

export function PlayerProfile({
  view: v, player, god, seeking, replay, tasks, renderEvent, mentions,
}: Props) {
  const id = useId();
  const [page, setPage] = useState("public");
  const index = v.players.findIndex(p => p.id === player.id);
  const seat = String(player.seat ?? index + 1).padStart(2, "0");
  const ended = v.stage === "finished";
  const role = god || ended ? player.role : undefined;
  const card = role && IDENTITY_CARDS[role];
  const events = seeking ? [] : v.events.filter(e => e.playerId === player.id);
  const speeches = events.filter(e => e.audience === "public" && (e.type === "speech" || e.type === "lastWords"));
  const declarations = seeking ? [] : v.declarations.filter(d => d.playerId === player.id);
  const privateState = god && !seeking ? v.privateState : undefined;
  const audits = privateState?.audits.filter(a => a.playerId === player.id) ?? [];
  const latest = audits.at(-1);
  const ctx = latest?.context;
  const input = latest?.inputTokens ?? ctx?.estimated ?? 0;
  const secrets = events.filter(e => e.audience !== "public");
  const model = player.agent?.modelId;
  const usage = model && (god || ended) ? v.usage.byModel?.[model] : undefined;
  const pages = [
    ["public", "公开发言"],
    ["identity", "人物档案"],
    ...(god || ended ? [["reads", "局势判断"]] : []),
    ...(god ? [["private", "私密记录"]] : []),
  ];
  const active = pages.some(([key]) => key === page) ? page : "public";
  return (
    <div className="profile">
      <header className="profile-banner">
        <Avatar name={player.portrait ?? player.name} profile
          index={index} agent={player.agent} color={player.color} dead={!player.alive} />
        <div>
          <div className="profile-meta">
            <span>{seat} 号位</span><span>{player.alive ? "在场" : "已出局"}</span>
            {v.sheriff === player.id && <span>警长</span>}
            <span>{card?.name ?? "身份未公开"}</span>
          </div>
          <h2>{player.name}</h2>
          <p>{player.style}</p>
        </div>
      </header>
      <Tabs value={active} onChange={(_, next) => setPage(next)} aria-label="玩家详情"
        variant="fullWidth" className="profile-tabs">
        {pages.map(([key, label]) => <Tab key={key} value={key} label={label}
          id={id + key} aria-controls={id + "-panel"} />)}
      </Tabs>
      <section className="profile-page" key={active} role="tabpanel" id={id + "-panel"}
        aria-labelledby={id + active} tabIndex={0}>
        {active === "public" && <>
          <div className="profile-line">
            <span>{replay ? "回放至此" : v.round ? `第 ${v.round} 轮` : "等待开局"} · {speeches.length} 段发言</span>
            <span>{agentLabel(player, index)}</span>
          </div>
          {speeches.length ? <ol className="profile-lines">
            {speeches.map(e => <li key={e.id}>
              <small>第 {e.round} 天 · {e.type === "lastWords" ? "遗言" : e.stage === "tie" ? "平票发言" : "发言"}</small>
              <p><Emphasized text={naturalSeats(e.text)} mentions={mentions} /></p>
            </li>)}
          </ol> : <p className="profile-empty">{seeking ? "正在定位回放…" : `${player.name}还没有公开发言。`}</p>}
          {declarations.length > 0 && <CognitionPanel declarations={declarations} />}
        </>}
        {active === "identity" && <>
          {role && card ? <div className="profile-role">
            <RoleCard role={role} />
            <div><h3>{card.name} · {card.camp}</h3><p>{card.summary}</p>
              <small>{ended ? "终局已揭晓" : "仅上帝视角可见"}</small>
            </div>
          </div> : <p className="profile-hidden">身份将在终局揭晓。玩家在发言中自称的身份尚未得到确认。</p>}
          <dl className="profile-model">
            <dt>扮演模型</dt><dd>{agentLabel(player, index)}</dd>
            {model && <><dt>模型 ID</dt><dd>{model}</dd></>}
            {model && (god || ended) && <><dt>模型合计用量</dt><dd>{usage?.calls ?? 0} 次请求 · {((usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0)).toLocaleString()} Token</dd></>}
          </dl>
        </>}
        {active === "reads" && (god || ended) && <>
          {privateState?.reviews[player.id] && <CognitionPanel declarations={declarations} showDeclarations={false} review={privateState.reviews[player.id]} />}
          <AssessmentTimeline snapshots={seeking ? [] : (v.assessments ?? []).filter(s => s.playerId === player.id)} players={v.players} round={v.round} />
        </>}
        {active === "private" && god && <>
          <h3>内心独白</h3>
          <Monologues view={v} god={god} seeking={seeking} playerId={player.id} tasks={tasks} />
          <h3>私有情报与策略摘要</h3>
          <p className="help">策略摘要来自玩家自述，可能与事实不符。</p>
          {secrets.length ? secrets.map(renderEvent) : <p className="profile-empty">暂无私有情报</p>}
          {ctx && <>
            <h3>最近一次上下文 · {ctx.window / 1024}K</h3>
            <progress style={{width:"100%",accentColor:"var(--accent)"}} max={ctx.window} value={input + ctx.reserved} />
            <p className="help">{latest?.inputTokens == null ? "预估输入" : "实际输入"} {input.toLocaleString()} · 预留输出 {ctx.reserved} · 合计占窗口 {Math.ceil((input + ctx.reserved) / ctx.window * 100)}%</p>
          </>}
          <h3>行动信息包</h3>
          {audits.map((a, i) => <details key={i} className="audit">
            <summary>第 {a.packet.round} 轮 · {tasks[a.kind]} · {a.modelId ?? "演示"}
              {a.error ? (a.response ? " · 判断未采纳" : " · 请求未成功") : ""}
            </summary>
            {a.timing && <p className="help">
              耗时 {(a.elapsedMs / 1000).toFixed(2)} 秒 · 上限 {a.timing.timeoutMs / 1000} 秒
              {a.timing.headersMs != null && " · 响应头 " + a.timing.headersMs + " ms"}
              {a.timing.firstContentMs != null && " · 首段正文 " + a.timing.firstContentMs + " ms"}
              {a.timing.lastContentMs != null && " · 末段正文 " + a.timing.lastContentMs + " ms"}
            </p>}
            {a.error && <p className="help">{a.error}</p>}
            {a.context && <p className="help">
              {a.context.blocked ? "容量不足，未发送" : a.context.compressed ? "已压缩" : "完整上下文"}{a.context.retry && " · 缩减重试"}
              {" · 预估输入 "}{a.context.original} → {a.context.estimated} tokens
              {a.inputTokens != null && " · 实际输入 " + a.inputTokens}
              {" · 预留输出 "}{a.context.reserved} / {a.context.window}
              {a.context.compressed && " · 省略 " + a.context.omitted + " 条历史"}
              {!!a.context.excerpts && " · 节选 " + a.context.excerpts + " 条发言"}
              {!!a.context.retrieved.length && " · 找回原文 #" + a.context.retrieved.join("、#")}
            </p>}
            <pre>{JSON.stringify(a.packet, null, 2)}</pre>
          </details>)}
          {!audits.length && <p className="help">该玩家尚无请求记录。</p>}
        </>}
      </section>
    </div>
  );
}
