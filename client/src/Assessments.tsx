import React from "react";
import type { AssessmentSnapshot, Player } from "../../server/engine";
const actions: Record<string, string> = {
  wolfDiscuss: "夜间私聊前", wolfVote: "袭击选择前", inspect: "查验前",
  potion: "用药前", guard: "守护前", hunterShoot: "开枪前", wolfBomb: "自爆抉择前", speak: "发言前", lastWords: "遗言前", vote: "投票前",
};
export function AssessmentTimeline({ snapshots, players, round }: {
  snapshots: AssessmentSnapshot[];
  players: Pick<Player, "id" | "name">[];
  round: number;
}) {
  const name = (id: string) => `${id.slice(1)}号 · ${players.find(p => p.id === id)?.name ?? id}`;
  return <div className="assessment-timeline">
    <p className="assessment-note">当时的局势判断 · 模型自述，可能失实，不代表真实动机。仅使用该玩家当时可见的信息；未列出的人表示尚未表态。</p>
    {Array.from({ length: round }, (_, i) => i + 1).map(r => {
      const items = snapshots.filter(s => s.round === r);
      return <details className="assessment-round" key={r} open={r === (snapshots.at(-1)?.round ?? round)}>
        <summary>第 {r} 轮 <span>{items.length} 份快照</span></summary>
        {!items.length && <p className="assessment-note">该轮未行动、记录未采集，或模型返回的判断格式不合规；不补写。</p>}
        {items.map((s, i) => <details className="assessment-entry" key={s.eventId} open={i === items.length - 1}>
          <summary><b>{name(s.playerId)}</b><span>{s.stage === "night" ? "夜间" : s.stage === "tie" ? "平票" : "白天"} · {actions[s.kind] ?? s.kind}</span></summary>
          {([ ["suspects", "怀疑", "suspect"], ["trusted", "信任", "trust"] ] as const).map(([key, label, cls]) =>
            <div className={`assessment-list ${cls}`} key={key}>
              <h4>{label}</h4>
              {!s.assessment[key].length && <p>暂无明确对象</p>}
              {s.assessment[key].map(item => <div key={item.playerId}><strong>{name(item.playerId)}</strong><p>{item.reason}</p></div>)}
            </div>)}
          <div className="assessment-intent"><h4>下一步意图</h4><p>{s.assessment.intent}</p></div>
          <small>事件 #{s.eventId + 1} · 行动前快照</small>
        </details>)}
      </details>;
    })}
    {!round && <p className="assessment-note">开局后，在每名玩家决策时采集判断，不额外发起模型请求。</p>}
  </div>;
}
