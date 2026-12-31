import { sourceChecks, type Claim } from "./evidence";
import { wolfBounds } from "./night-outlook";
import type { Packet } from "./engine";
import { publicDeclarations, spokenReports } from "./cognition";

type Seat = Pick<
  Packet,
  "memory" | "player" | "task" | "roster" | "cognition" | "mind" | "round"
>;
type Fact = { eventId: number; side: "good" | "wolf" };
type Signal = {
  kind:
    | "falseSave"
    | "ownRole"
    | "falseReport"
    | "reversed"
    | "roleChange"
    | "brokenVote"
    | "voteAgainstCheck"
    | "rival"
    | "accused"
    | "clearedByClaim"
    | "aligned"
    | "opposed";
  eventId: number;
  relatedId?: number;
  other?: string;
};
type Case = {
  id: string;
  evidence: Signal[];
  priority: "verify" | "question" | "crossCheck";
  reconsider?: "trust" | "suspect";
};
type Challenge = { from: string; eventId: number };
type Pressure = { target: string; sources: Challenge[]; reply?: number };

// Index multi-speaker challenges before compression. Only public, explicit
// criticism counts. A reply records a speaking opportunity, not its adequacy.
function publicPressure(log: Seat["memory"], p: Seat): Pressure[] {
  if (!["speak", "vote"].includes(p.task.type)) return [];
  const groups = new Map<string, Map<string, Challenge>>();
  const turns = new Map<string, number>();
  for (const e of log) {
    if (
      e.round !== p.round ||
      e.type !== "speech" ||
      !e.playerId ||
      (e.data as { sheriff?: boolean })?.sheriff
    )
      continue;
    turns.set(e.playerId, e.id);
    const text = e.text
      .replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|'[^']*'/gu, "…")
      .replace(/[\s*]/gu, "");
    let addressed: string | undefined;
    for (const line of text.split(/[。！？!?；;]/u)) {
      // Keep the addressee through a short follow-up ("4号，...。可你为什么...？").
      const address = line.match(/^(?:亲爱的|我问|我想问)?(1[0-2]|[1-9])号/);
      if (address || /\d+号/.test(line)) addressed = address?.[1];
      if (
        /如果|假如|假设|要是|转述|有人说|并不|不怀疑|不能凭|不是说|不是怀疑/.test(
          line
        )
      )
        continue;
      const direct = line.match(
        /^(?:我(?:现在|比较|更)?(?:怀疑|质疑|想投|要投|不信|不认|盯着)|我这票(?:给|投)|我投)(1[0-2]|[1-9])号/
      );
      const question =
        /(?:怎么|为何|为什么|质疑|解释|回避|打包票|默认|说不通|漏洞|不对劲|可疑|矛盾|到底|不敢|说清楚|交代|对不上|破绽|站不住|什么身份|说不清)/.test(
          line
        );
      const n =
        direct?.[1] ??
        (question && (address || line.includes("你")) ? addressed : undefined);
      if (!n) continue;
      const target = "p" + n;
      if (
        target === e.playerId ||
        !p.roster.some((r) => r.id === target && r.alive)
      )
        continue;
      const sources = groups.get(target) ?? new Map<string, Challenge>();
      sources.delete(e.playerId);
      sources.set(e.playerId, { from: e.playerId, eventId: e.id });
      groups.set(target, sources);
    }
  }
  return [...groups]
    .flatMap(([target, group]) => {
      if (group.size < 2) return [];
      const sources = [...group.values()].slice(-4);
      const reply = turns.get(target);
      return [
        {
          target,
          sources,
          ...(reply !== undefined && reply > sources.at(-1)!.eventId
            ? { reply }
            : {}),
        },
      ];
    })
    .slice(-3);
}
type Pair = { pair: string[]; rounds: number[]; events: number[] };

// This function only sees the acting player's packet. Build before context trimming.
// No inference from the cause of an ordinary death, a missing vote or a protected night.
export function goodRead(p: Seat) {
  const self = p.player.id;
  if (
    ["wolf", "wolfKing"].includes(p.player.role) ||
    ![
      "speak",
      "lastWords",
      "vote",
      "inspect",
      "guard",
      "hunterShoot",
      "potion",
    ].includes(p.task.type)
  )
    return;
  const seats = new Set(p.roster.map((x) => x.id));
  const living = new Set(
    p.roster.filter((x) => x.alive && x.id !== self).map((x) => x.id)
  );
  const known = new Map<string, Fact>();
  if (p.player.role === "seer")
    for (const r of p.cognition?.ownResults ?? [])
      known.set(r.targetId, { eventId: r.eventId, side: r.alignment });
  const log = p.memory.filter((e) => e.audience === "public");
  for (const e of log) {
    const data = e.data as
      | { exiled?: string; foolReveal?: boolean; targetId?: string }
      | undefined;
    if (
      e.type === "exile" &&
      data?.foolReveal &&
      data.exiled &&
      seats.has(data.exiled)
    )
      known.set(data.exiled, { eventId: e.id, side: "good" });
    if (
      e.playerId &&
      seats.has(e.playerId) &&
      data?.targetId &&
      seats.has(data.targetId)
    ) {
      if (e.type === "wolfBomb")
        known.set(e.playerId, { eventId: e.id, side: "wolf" });
      if (e.type === "hunterShoot")
        known.set(e.playerId, { eventId: e.id, side: "good" });
    }
  }
  const evidence = new Map<string, Map<Signal["kind"], Signal>>();
  function add(id: string, s: Signal) {
    if (id === self || !seats.has(id)) return;
    const row = evidence.get(id) ?? new Map();
    row.set(s.kind, s);
    evidence.set(id, row);
  }
  const roles = new Map<string, { role: string; eventId: number }>();
  for (const d of publicDeclarations(log, p.roster)) {
    if (d.kind === "role") {
      const old = roles.get(d.playerId);
      if (old && old.role !== d.claimedRole)
        add(d.playerId, {
          kind: "roleChange",
          eventId: d.eventId,
          relatedId: old.eventId,
        });
      roles.set(d.playerId, { role: d.claimedRole, eventId: d.eventId });
    } else if (d.outcome && d.outcome.targetId !== d.targetId)
      add(d.playerId, {
        kind: "brokenVote",
        eventId: d.outcome.eventId,
        relatedId: d.eventId,
        other: d.targetId,
      });
  }
  for (const [id, d] of roles)
    if (d.role === p.player.role && d.role !== "villager")
      add(id, { kind: "ownRole", eventId: d.eventId });
  const seers = [...roles].filter(([, d]) => d.role === "seer");
  for (const [id, d] of roles) {
    if (
      d.role !== "villager" &&
      (d.role === p.player.role ||
        [...roles].some(([other, r]) => other !== id && r.role === d.role))
    )
      add(id, { kind: "rival", eventId: d.eventId });
  }

  const reports = new Map<string, Claim>();
  const reportHistory: Claim[] = [];
  const pairs = new Map<string, Pair>();
  const counted = new Set<number>();
  const dawns = new Map<number, number>();
  for (const e of log) {
    const dead = (e.data as { dead?: unknown } | undefined)?.dead;
    if (e.type === "dawn" && Array.isArray(dead) && dead.length)
      dawns.set(e.round, e.id);
    if (
      (e.type === "speech" || e.type === "lastWords") &&
      e.playerId &&
      seats.has(e.playerId)
    ) {
      const from = e.playerId;
      // One witch, one potion per night. A successful antidote leaves no cause of death.
      for (const line of e.text
        .replace(/\*\*|[ \t]/gu, "")
        .replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu, "…")
        .split(/[。！!；;\n]/u)) {
        const save = line.match(
          /^(?:我是女巫[，,])?(?:我(昨晚|昨夜|首夜|第一夜)|(昨晚|昨夜|首夜|第一夜)我)(?:用解药)?救了(1[0-2]|[1-9])号(?:玩家)?$/u
        );
        if (!save || !seats.has("p" + save[3])) continue;
        const dawn = dawns.get(
          ["首夜", "第一夜"].includes(save[1] ?? save[2]) ? 1 : e.round
        );
        if (dawn !== undefined)
          add(from, {
            kind: "falseSave",
            eventId: e.id,
            relatedId: dawn,
            other: "p" + save[3],
          });
      }
      for (const r of spokenReports(e.text, p.roster)) {
        if (from === r.targetId) continue;
        const key = from + ":" + r.targetId,
          prior = reports.get(key);
        if (prior && prior.side !== r.claimed && prior.eventId !== e.id)
          add(from, {
            kind: "reversed",
            eventId: e.id,
            relatedId: prior.eventId,
            other: r.targetId,
          });
        const claim = {
          from,
          target: r.targetId,
          side: r.claimed,
          eventId: e.id,
        };
        reports.set(key, claim);
        reportHistory.push(claim);
      }
    }
    if (e.type !== "votes" || e.stage === "tie" || counted.has(e.round))
      continue;
    const data = e.data as
      | { votes?: Record<string, string | null>; runoff?: boolean }
      | undefined;
    if (!data?.votes || data.runoff) continue;
    counted.add(e.round);
    const groups = new Map<string, string[]>();
    for (const [id, target] of Object.entries(data.votes)) {
      if (!target || !seats.has(id) || !seats.has(target) || id === target)
        continue;
      const group = groups.get(target) ?? [];
      group.push(id);
      groups.set(target, group);
      const report = reports.get(id + ":" + target);
      if (report?.side === "good")
        add(id, {
          kind: "voteAgainstCheck",
          eventId: e.id,
          relatedId: report.eventId,
          other: target,
        });
      const fact = known.get(target);
      if (fact?.side === "wolf")
        add(id, {
          kind: "opposed",
          eventId: e.id,
          relatedId: fact.eventId,
          other: target,
        });
    }
    // Only compare contested first ballots. A unanimous vote says little about collusion.
    if (groups.size < 2) continue;
    for (const group of groups.values()) {
      group.sort();
      for (const [i, a] of group.entries())
        for (const b of group.slice(i + 1)) {
          if (a === self || b === self) continue;
          const key = a + ":" + b;
          const link = pairs.get(key) ?? {
            pair: [a, b],
            rounds: [],
            events: [],
          };
          link.rounds.push(e.round);
          link.events.push(e.id);
          pairs.set(key, link);
        }
    }
  }
  for (const r of reports.values()) {
    const fact = known.get(r.target);
    if (
      (fact && fact.side !== r.side) ||
      (r.target === self && r.side === "wolf")
    )
      add(r.from, {
        kind: "falseReport",
        eventId: r.eventId,
        relatedId: fact?.eventId,
        other: r.target,
      });
  }
  // A second first-person report can contest an explicit seer even if the
  // speaker never literally says “我是预言家”. It is not proof of identity.
  const reporters = new Set([...reports.values()].map((r) => r.from));
  const provisional = new Set<string>();
  const tentative = new Set<string>();
  for (const r of reports.values()) {
    if (
      r.from === self ||
      known.get(r.from)?.side === "wolf" ||
      evidence.get(r.from)?.has("falseReport") ||
      evidence.get(r.from)?.has("reversed")
    )
      continue;
    if (
      reporters.size === 1 &&
      (seers.length === 0 || (seers.length === 1 && seers[0][0] === r.from)) &&
      (!roles.has(r.from) || roles.get(r.from)?.role === "seer") &&
      p.player.role !== "seer" &&
      !evidence.get(r.from)?.has("roleChange") &&
      !evidence.get(r.from)?.has("voteAgainstCheck") &&
      !evidence.get(r.from)?.has("falseSave") &&
      !evidence.get(r.from)?.has("brokenVote")
    ) {
      if (r.side === "wolf") provisional.add(r.target);
      else tentative.add(r.target);
      tentative.add(r.from);
    }
    add(r.target, {
      kind: r.side === "wolf" ? "accused" : "clearedByClaim",
      eventId: r.eventId,
      other: r.from,
    });
  }
  const links = [...pairs.values()]
    .filter(
      (x) =>
        x.rounds.length >= 2 &&
        x.pair.some((id) => living.has(id)) &&
        x.pair.every((id) => living.has(id) || known.get(id)?.side === "wolf")
    )
    .sort((a, b) => b.rounds.length - a.rounds.length);
  for (const { pair, events } of links)
    for (const other of pair) {
      const id = pair.find((x) => x !== other)!;
      if (known.get(other)?.side === "wolf")
        add(id, {
          kind: "aligned",
          eventId: events.at(-1)!,
          relatedId: events[0],
          other,
        });
    }
  const cases: Case[] = [];
  for (const [id, row] of evidence) {
    if (!living.has(id) || known.has(id)) continue;
    // An accusation, counterclaim or same-vote pair alone never warrants a forced elimination.
    const hard =
      row.has("ownRole") ||
      row.has("falseSave") ||
      row.has("falseReport") ||
      row.has("reversed");
    const words = row.has("roleChange") || row.has("rival");
    const ballot = row.has("brokenVote") || row.has("voteAgainstCheck");
    const counter = row.has("opposed") || row.has("clearedByClaim");
    const backed =
      !counter &&
      ((words && ballot) || (row.has("aligned") && (words || ballot)));
    const priority =
      hard || backed
        ? "crossCheck"
        : words || ballot || row.has("aligned")
        ? "question"
        : "verify";
    if (
      priority === "verify" &&
      !row.has("accused") &&
      !p.mind?.suspects?.some((x) => x.playerId === id)
    )
      continue;
    const reconsider = p.mind?.trusted?.some((x) => x.playerId === id)
      ? "trust"
      : p.mind?.suspects?.some((x) => x.playerId === id) && counter
      ? "suspect"
      : undefined;
    cases.push({
      id,
      priority,
      evidence: [...row.values()],
      ...(reconsider && { reconsider }),
    });
  }
  const rank = { crossCheck: 0, question: 1, verify: 2 };
  cases.sort(
    (a, b) =>
      rank[a.priority] - rank[b.priority] ||
      b.evidence.length - a.evidence.length
  );
  const pressure = publicPressure(log,p);
  const comparisons = ["speak","vote","lastWords","potion"].includes(p.task.type)
    ? sourceChecks(log, reportHistory, p.round) : [];
  const facts = [...known].map(([id, fact]) => ({ id, ...fact }));
  const retired =
    p.mind?.suspects
      ?.filter(
        (x) => !living.has(x.playerId) || known.get(x.playerId)?.side === "good"
      )
      .map((x) => x.playerId) ?? [];
  if (
    !comparisons.length &&
    !pressure.length &&
    !facts.length &&
    !cases.length &&
    !links.length &&
    !retired.length &&
    !tentative.size
  )
    return;
  const legal = (id: string) =>
    ["speak", "lastWords"].includes(p.task.type) ||
    p.task.legalTargets.includes(id);
  const shortlist = cases.filter((c) => legal(c.id)).slice(0, 4);
  const unopposed = shortlist
    .filter(
      (c) =>
        provisional.has(c.id) &&
        !c.evidence.some((x) => x.kind === "clearedByClaim")
    )
    .map((c) => c.id);
  return {
    facts,
    ...(pressure.length ? {pressure} : {}),
    ...(comparisons.length ? {sourceChecks: comparisons} : {}),
    retired,
    cases: shortlist,
    links: links.slice(0, 3),
    unopposed,
    provisionalGood: [...tentative].filter(
      (id) =>
        legal(id) &&
        living.has(id) &&
        !known.has(id) &&
        !evidence.get(id)?.has("accused") &&
        !cases.some((c) => c.id === id && c.priority !== "verify")
    ),
  };
}

export function goodBrief(p: Packet) {
  const read = p.goodRead;
  if (["wolf", "wolfKing"].includes(p.player.role)) return "";
  const alive = p.roster.filter((x) => x.alive);
  const { min: lower, max: upper } = wolfBounds(p);
  const urgent =
    !["speak", "vote"].includes(p.task.type) ? ""
    : p.winRule === "edge" ? `在场最多可能有${upper}狼。分别评估最后一名神职或村民被误放逐的风险，别把身份声明当成确证。`
    : p.winRule === "city" ? `在场最多可能有${upper}狼。人数追平仍继续，核对剩余票权与技能，争取清除最后一狼。`
    : alive.length - 2 * upper === 1
      ? `在场最多可能有${upper}狼。若达到上限，误放逐一名好人就会输。比较可争取的有效票和分票风险，仍要保留反证，不假定狼全在。`
      : alive.length - 2 * upper === 2
      ? `${lower === upper ? "按已知信息有" : "若仍有"}${upper}狼，今天误放好人、今晚再只刀死一个好人就会追平。比较各个投票选择会让谁获利，别默认明天还能纠错。`
      : "";
  if (!read) return urgent;
  const lines = [
    urgent,
    "goodRead 是本席复核清单，facts 仅含本人查验或裁判明示的阵营，retired 从当前狼坑移除。普通出局不翻身份，不据此认好或认狼。",
  ];
  if (read.cases.length)
    lines.push(
      "cases 是待查假设，crossCheck 优先核矛盾，question 追问，verify 待验。ownRole 自称你的唯一神职，falseSave 声称救人但当夜有人死亡，每夜限一种药。falseReport 报验与已知信息冲突，reversed 报验反转，roleChange 改身份，rival 对跳，brokenVote 违背最后承诺，voteAgainstCheck 投自己金水，aligned 多轮同票已知狼，opposed 投过已知狼。accused 与 clearedByClaim 仅是他人报验。reconsider 标记需要复查的旧立场。回看事件原话和反证，允许诈身份、改票和倒钩。"
    );
  if (read.provisionalGood.length)
    lines.push(
      "provisionalGood 标出暂时自洽的预言家说法和其金水，不能当成确证，对跳或矛盾出现时复查。"
    );
  if (read.unopposed.length)
    lines.push(
      "unopposed 是未遇对跳或相反报验的查杀对象，值得重点核对，真预也可能潜伏或已离场。"
    );
  if (read.links.length)
    lines.push(
      "links 只统计不同轮有分歧的首轮放逐同票。查谁先给理由、谁只附和，也考虑独立判断碰巧一致，不能仅凭同票定狼。"
    );
  if (p.task.type === "vote" || p.task.type === "speak")
    lines.push(
      "按最新信息重排存活嫌疑人，比较至少两种解释。有改判时在 assessment 中简述触发证据，不把清单当投票指令。公开只谈可解释的具体分歧，不念字段或编号。"
    );
  if (p.task.type === "inspect")
    lines.push(
      "优先区分对跳、报验冲突或多轮同票的关键席位。跳过已查明者，想想两种结果分别能排除哪种解释。"
    );
  if (p.task.type === "potion")
    lines.push("口头查杀、同票与对跳都未确证，结合独立依据与剩余轮次评估风险。");
  if (p.task.type === "guard")
    lines.push(
      "比较可能被袭击的信息位与争议位，优先保有可验证贡献的人，不能只凭自称。"
    );
  if (p.task.type === "hunterShoot")
    lines.push("在合法目标中优先核对多条独立线索，避开裁判已确认的好人。");
  return lines.join("");
}

// Never turn a private inspection, suspicion or a conjectured wolf team into dialogue.
export function publicProbe(p: Packet, name: (id: string) => string) {
  const read = p.goodRead;
  if (!read || p.task.type !== "speak") return;
  for (const c of read.cases) {
    if (
      p.coordination?.questions?.some(
        (q) => q.from === p.player.id && q.to === c.id
      )
    )
      continue;
    const who = name(c.id);
    for (const s of c.evidence) {
      if (s.kind === "falseSave")
        return `${who}，你说那晚用了救药，可天亮有人离席。一晚只能用一种药，这两件事怎么对得上？`;
      if (s.kind === "reversed" && s.other)
        return `${who}，你对${name(
          s.other
        )}的查验结果前后不一样，哪次才是你要认的？`;
      if (s.kind === "voteAgainstCheck" && s.other)
        return `${who}，你报过${name(
          s.other
        )}是好人，后来为什么又把票投给了对方？`;
      if (s.kind === "brokenVote" && s.other)
        return `${who}，你说要投${name(
          s.other
        )}，揭票却没投。哪句话让你改了主意？`;
      if (s.kind === "roleChange")
        return `${who}，你前后说的身份不一样，最初为什么要藏？`;
    }
  }
  const pair = read.links.find((link) =>
    link.pair.every((id) => p.roster.some((x) => x.id === id && x.alive))
  );
  if (pair)
    return `${name(pair.pair[0])}和${name(pair.pair[1])}有${
      pair.rounds.length
    }轮投给同一个人。我想听听你们各自是怎么决定的，光凭同票我还不敢下结论。`;
}
