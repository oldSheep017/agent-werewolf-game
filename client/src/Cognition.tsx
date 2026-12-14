import React from "react";
import type { Check, Declaration, Relation, SeatReview } from "../../server/cognition";
import type { Quality } from "../../server/quality";
import { ROLE_NAMES } from "../../shared/boards";

const seat = (id: string) => `${id.slice(1)} 号`;
const point = (r: { round: number; eventId: number }) => `第 ${r.round} 轮 · #${r.eventId + 1}`;
const stance = (r: Pick<Relation, "stance">) => r.stance === "trust" ? "信任" : "怀疑";
const labels: Record<Check["kind"], string> = {
  unsupported: "亲历缺乏依据", roleChange: "身份改口", voteChange: "票型变化",
  skillConflict: "与技能记录不符", stanceConflict: "表态与判断不同",
};

export function QualityMetrics({ value }: { value: Quality }) {
  const metrics = [
    ["投向对方阵营", value.correctVotes, value.votes],
    ["好人判断吻合", value.aligned, value.reads],
    ["投票与承诺一致", value.kept, value.promises],
    ["请求返回合法行动", value.accepted, value.attempts],
    ["合法行动含判断", value.assessed, value.accepted],
  ] as const;
  return <div className="quality-metrics">
    {metrics.map(([label, count, total]) => <div key={label}>
      <span>{label}</span>
      <b>{total ? `${Math.round(count / total * 100)}%` : "—"}</b>
      <small>{total ? `${count} / ${total}` : "无样本"}</small>
    </div>)}
  </div>;
}

function declarationLine(d: Declaration) {
  if (d.kind === "role") return `自称${ROLE_NAMES[d.claimedRole]}`;
  const vote = d.outcome;
  const result = !vote ? "暂无对应票型" : vote.targetId === d.targetId ? "投票一致" :
    vote.targetId ? `实际投给 ${seat(vote.targetId)}` : "实际弃票";
  return `承诺投 ${seat(d.targetId)} · ${result}`;
}

export function CognitionPanel({ declarations, review, showDeclarations = true }: {
  declarations: Declaration[];
  review?: SeatReview;
  showDeclarations?: boolean;
}) {
  const relations = review?.relations ?? [];
  const checks = review?.checks ?? [];
  return <div className="cognition">
    {showDeclarations && <details open={declarations.length > 0}>
      <summary>公开身份声明与投票承诺 <span>{declarations.length} 条</span></summary>
      <p>仅提取明确表态，可能遗漏。自称身份未经确认。</p>
      {declarations.map((d, i) => <div className="cognition-row" key={i}>
        <small>{point(d)}</small>
        <div><b>{declarationLine(d)}</b><p>“{d.quote}”</p></div>
      </div>)}
    </details>}
    {review && <>
      <details open={relations.length > 0}>
        <summary>最近一次明确判断 <span>{relations.length} 席</span></summary>
        <p>仅依据这位玩家自己的记录。未再次提及的座位保留上一次判断。</p>
        {[...relations].sort((a,b) => b.eventId - a.eventId).map(r =>
          <div key={r.playerId} className="cognition-row">
            <small>{point(r)}</small>
            <div>
              <b>{seat(r.playerId)} · <span className={r.stance}>{stance(r)}</span></b>
              <p>{r.reason}</p>
              {r.previous && <small>共改变 {r.changes} 次。此前在{point(r.previous)} {stance(r.previous)}，{r.previous.reason}</small>}
            </div>
          </div>)}
      </details>
      <details open={checks.length > 0}>
        <summary>值得核对的发言 <span>{checks.length} 条</span></summary>
        <p>根据当时可见的记录比对。改口可能出于策略，提示不影响评分或投票。</p>
        {checks.map((c, i) => <div key={i} className="cognition-row">
          <small>{point(c)}</small>
          <div>
            <b>{labels[c.kind]}</b>
            <p>“{c.quote}”</p>
            <small>{c.note}{c.relatedId !== undefined && ` 对照 #${c.relatedId + 1}`}</small>
          </div>
        </div>)}
      </details>
    </>}
  </div>;
}
