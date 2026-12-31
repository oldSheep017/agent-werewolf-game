import type { Audit, State } from "../server/engine";
import { defaultAI, parseAI } from "../shared/ai-settings";

export const profile = "product-default-v1";

export type Sample = {
  state: State;
  stability?: { profile: string; resumes: number };
};

function p95(values: number[]) {
  return values.length
    ? values.slice().sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]
    : null;
}

function timedOut(a: Audit) {
  // Legacy logs combined stream cancellation with timeout.
  return (
    a.transportFailure === "timeout" ||
    (!a.response && /^模型(?:流式)?请求超时/.test(a.error ?? ""))
  );
}

function metrics(attempts: Audit[]) {
  const tagged = attempts.length > 0 && attempts.every((a) => a.origin);
  const accepted = attempts.filter((a) => a.response);
  return {
    requests: attempts.length,
    accepted: accepted.length,
    timeoutsOrLegacyCancellations: attempts.filter(timedOut).length,
    interruptions: tagged
      ? attempts.filter((a) => a.transportFailure && !timedOut(a)).length
      : null,
    automaticRequests: tagged
      ? attempts.filter((a) => a.origin === "automatic").length
      : null,
    resumedRequests: tagged
      ? attempts.filter((a) => a.origin === "resume").length
      : null,
    requestP95Ms: p95(attempts.map((a) => a.elapsedMs)),
    actionP95Ms: p95(
      accepted.flatMap((a) =>
        a.actionElapsedMs === undefined ? [] : [a.actionElapsedMs]
      )
    ),
  };
}

// Read only the final cumulative ledger. Never export speech, user input,
// hidden roles, prompts, provider messages, API keys or raw game frames.
export function stabilityReport(samples: Sample[]) {
  const reasons = new Set<string>();
  const ids = new Set<string>();
  if (samples.length !== 3) reasons.add("需要同一批次三局实战存档");
  const all: Audit[] = [];
  const games = samples.map(({ state: s, stability }) => {
    const issue = (text: string) => reasons.add(s.id.slice(0, 6) + " " + text);
    if (ids.has(s.id)) issue("重复对局");
    ids.add(s.id);
    if (
      s.mode !== "model" ||
      s.players.length !== 6 ||
      s.stage !== "finished" ||
      !["good", "wolves", "draw"].includes(s.result ?? "")
    )
      issue("非完整六人模型局");
    const ai = parseAI(s.limits.ai);
    if (
      stability?.profile !== profile ||
      ai.timeoutMs !== defaultAI.timeoutMs ||
      ai.retries !== defaultAI.retries
    )
      issue("缺少正式产品默认配置的实测证据");
    else if (stability.resumes !== 0) issue("中途重新启动过批次");
    const attempts = s.audits.filter((a) => !a.context?.blocked);
    all.push(...attempts);
    if (
      !attempts.length ||
      attempts.length !== s.usage.calls ||
      s.usage.calls > s.limits.calls ||
      s.audits.length !== attempts.length
    )
      issue("请求计数不符、超额或存在未发送的行动");
    const groups = new Map<string, Audit[]>();
    for (const a of attempts) {
      const key = JSON.stringify([a.atEvent, a.playerId, a.kind]);
      const group = groups.get(key) ?? [];
      group.push(a);
      groups.set(key, group);
      if (
        !a.origin ||
        !Number.isFinite(a.actionElapsedMs) ||
        a.actionElapsedMs! < 0 ||
        (a.response && a.timing?.timeoutMs !== defaultAI.timeoutMs) ||
        (a.timing && a.timing.timeoutMs !== defaultAI.timeoutMs)
      )
        issue("请求来源、时限或行动耗时证据不全");
      if (a.origin === "resume") issue("存在手动重试");
    }
    // Game.apply emits one private strategy event for each committed action,
    // including ballots, which share their pre-reveal event offset.
    const applied = s.events
      .filter((e) => e.type === "strategy")
      .map((e) =>
        JSON.stringify([e.playerId, (e.data as { kind?: string })?.kind])
      )
      .sort();
    const sealed = attempts.filter(
      (a) =>
        a.response &&
        a.atEvent === s.events.length &&
        (a.kind === "vote" || a.kind === "sheriffVote") &&
        s.tasks.some((t) => t.playerId === a.playerId && t.kind === a.kind)
    );
    if (sealed.length) issue(`已保存 ${sealed.length} 张有效票，尚未统一揭票`);
    const accepted = attempts
      .filter((a) => a.response && !sealed.includes(a))
      .map((a) => JSON.stringify([a.playerId, a.kind]))
      .sort();
    if (
      (s.stage === "finished" && !applied.length) ||
      JSON.stringify(applied) !== JSON.stringify(accepted)
    )
      issue("已提交行动与采纳记录不一致");
    let recovered = 0;
    for (const group of groups.values()) {
      const last = group.at(-1)!;
      if (!last.response) issue(`${last.playerId} 的 ${last.kind} 尚未完成`);
      if (group.filter((a) => a.response).length > 1)
        issue("存在重复采纳的行动");
      if (
        group.length > ai.retries + 1 ||
        group.slice(0, -1).filter((a) => a.transportFailure).length > 1
      )
        issue("超过单次行动重试限制");
      if (
        group.some(
          (a, i) =>
            a.modelId !== group[0].modelId ||
            (a.origin && a.origin !== (i === 0 ? "initial" : "automatic"))
        )
      )
        issue("行动曾重新调度或更换模型");
      if (
        last.response &&
        group.some((a) => a.transportFailure) &&
        group[0].origin === "initial" &&
        group.slice(1).every((a) => a.origin === "automatic")
      )
        recovered++;
    }
    return {
      id: s.id.slice(0, 6),
      result: s.result ?? "unfinished",
      restarts: stability?.resumes ?? null,
      calls: s.usage.calls,
      unknownUsage: s.usage.unknownUsage,
      ...metrics(attempts),
      transportRecoveries:
        attempts.length && attempts.every((a) => a.origin) ? recovered : null,
    };
  });
  const total = metrics(all);
  if (total.actionP95Ms === null || total.actionP95Ms > defaultAI.timeoutMs)
    reasons.add("已采纳行动的 P95 耗时缺失或超过默认单次时限");
  const models = [...new Set(all.map((a) => a.modelId))].map((model) => ({
    model: model ?? "未知",
    ...metrics(all.filter((a) => a.modelId === model)),
  }));
  return {
    pass: reasons.size === 0,
    reasons: [...reasons],
    games,
    models,
    total,
  };
}
