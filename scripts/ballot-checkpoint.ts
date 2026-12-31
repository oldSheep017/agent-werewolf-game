import type { State } from "../server/engine";
import { JSON_FAILURE } from "../server/action-json";

// Only the current unrevealed ballot matters. Never print a vote or private text.
export function ballotCheckpoint(state: State) {
  const kind = state.tasks[0]?.kind;
  if ((kind !== "vote" && kind !== "sheriffVote") || !state.tasks.every(t => t.kind === kind)) return;
  const current = state.audits.filter(a => a.atEvent === state.events.length && a.kind === kind);
  const sealed = new Set(current.filter(a => a.response).map(a => a.playerId));
  const missing = state.tasks.filter(t => !sealed.has(t.playerId));
  const failures = missing.flatMap(({ playerId }) => {
    const agent = state.players.find(p => p.id === playerId)?.agent;
    const errors = current.filter(a => a.playerId === playerId && !a.response && a.error &&
      (!a.agentId || a.agentId === agent?.id) && (!agent?.modelId || !a.modelId || a.modelId === agent.modelId));
    const invalid = errors.filter(a => a.error!.startsWith("目标非法") ||
      a.error!.startsWith(JSON_FAILURE) || a.error!.startsWith("输出达到正文长度上限"));
    if (!invalid.length) return [];
    return [{
      playerId,
      selfVotes: invalid.filter(a => a.error!.startsWith('目标非法：targetId收到"' + playerId + '"')).length,
      malformed: invalid.filter(a => a.error!.startsWith(JSON_FAILURE)).length,
      invalid: invalid.length,
      failedResume: invalid.some(a => a.origin === "resume"),
    }];
  });
  return { sealed: state.tasks.length - missing.length, missing, failures };
}
