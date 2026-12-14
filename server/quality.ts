import type { State } from "./engine";
import type { SeatReview } from "./cognition";

// 保留分子和分母，多局按实际样本量合并。没有可评估样本时不显示百分比。
export function seatQuality(state: State, id: string, review: SeatReview,
  votes: { correctVotes: number; votes: number }) {
  const attempts = (state.audits ?? []).filter(a => a.playerId === id);
  const completed = attempts.filter(a => a.response);
  const promises = review.declarations.filter(d => d.kind === "vote" && d.outcome);
  // 狼队开局就知道同伴，不纳入好人识别率。每位好人对每个对象只取最后一次表态。
  const wolves = new Set(state.players.filter(p => p.role === "wolf" || p.role === "wolfKing").map(p => p.id));
  const reads = wolves.has(id) ? [] : review.relations.filter(r => state.players.some(p => p.id === r.playerId));
  return {
    reads: reads.length,
    aligned: reads.filter(r => (r.stance === "suspect") === wolves.has(r.playerId)).length,
    attempts: attempts.length,
    accepted: completed.length,
    assessed: completed.filter(a => a.response?.assessment).length,
    votes: votes.votes,
    correctVotes: votes.correctVotes,
    promises: promises.length,
    kept: promises.filter(d => d.kind === "vote" && d.targetId === d.outcome?.targetId).length,
    flags: review.checks.length,
    changes: review.relations.reduce((n, r) => n + r.changes, 0),
  };
}

export type Quality = ReturnType<typeof seatQuality>;

export function sumQuality(rows: Quality[]): Quality {
  const total: Quality = {
    reads: 0, aligned: 0, attempts: 0, accepted: 0, assessed: 0, votes: 0, correctVotes: 0,
    promises: 0, kept: 0, flags: 0, changes: 0,
  };
  for (const row of rows) {
    for (const key of Object.keys(total) as (keyof Quality)[]) total[key] += row[key];
  }
  return total;
}
