import type { Action, Packet } from "./engine";
import type { RuleId } from "../shared/awareness";
import { isWolf } from "../shared/victory";

type PublicSource = Pick<Packet, "round" | "memory" | "roster">;
type Speech = {
  eventId: number;
  round: number;
  playerId: string;
  phase: "day" | "tie" | "sheriff" | "lastWords";
};

// Keep references through context compression. Never include authored text,
// pending tasks, wolf chat, or inferred identities in this index.
export function speechIndex(p: PublicSource): Speech[] {
  const ids = new Set(p.roster.map((r) => r.id));
  const out: Speech[] = [];
  for (const e of p.memory) {
    if (
      e.audience !== "public" ||
      !e.playerId ||
      !ids.has(e.playerId) ||
      !["speech", "lastWords"].includes(e.type) ||
      e.round < p.round - 1 ||
      e.round > p.round
    )
      continue;
    const phase =
      e.type === "lastWords"
        ? "lastWords"
        : (e.data as { sheriff?: boolean })?.sheriff
        ? "sheriff"
        : e.stage === "tie"
        ? "tie"
        : "day";
    out.push({ eventId: e.id, round: e.round, playerId: e.playerId, phase });
  }
  return out;
}

// Revealed votes are public facts retained even in the smallest context.
// Read from the original event so speech promises and sealed ballots cannot enter.
export function ballots(p: PublicSource) {
  const ids = new Set(p.roster.map((r) => r.id));
  return p.memory.flatMap((e) => {
    if (e.type !== "votes" || e.audience !== "public" || e.round > p.round)
      return [];
    const d = e.data as
      | { votes?: Record<string, string | null>; runoff?: boolean }
      | undefined;
    if (!d?.votes) return [];
    const votes = Object.fromEntries(
      Object.entries(d.votes).filter(
        ([who, to]) => ids.has(who) && (to === null || ids.has(to))
      )
    );
    return [
      {
        round: e.round,
        eventId: e.id,
        runoff: !!d.runoff || e.stage === "tie",
        votes,
      },
    ];
  });
}

export function recordBrief(p: Packet) {
  if (
    ![
      "speak",
      "vote",
      "potion",
      "lastWords",
      "wolfDiscuss",
      "wolfVote",
    ].includes(p.task.type)
  )
    return "";
  const hints: string[] = [];
  if (p.turn) {
    if (p.round === 1 && p.speechIndex?.length === 0)
      hints.push("本局还没有人公开说过话，不能引用他人发言。");
    else if (p.speechIndex?.length)
      hints.push(
        "speechIndex 按先后列出近两轮公开发言及原文编号。先核对谁说过、之后有没有机会回应；缺原文勿补写。"
      );
    if (p.round === 1) hints.push("首日没有昨天的发言。");
    const silent = waitingAfterReport(p);
    if (silent.size)
      hints.push(
        [...silent].map((id) => id.slice(1) + "号").join("、") +
          "被报查杀后尚未再次发言，不能因未自辩加疑。"
      );
  }
  for (const b of ballots(p).slice(-3)) {
    const row = Object.entries(b.votes).map(
      ([id, to]) =>
        (id === p.player.id ? "我" : id.slice(1)) +
        "→" +
        (to === null ? "弃" : to.slice(1))
    );
    if (row.length)
      hints.push(
        "第" +
          b.round +
          "天" +
          (b.runoff ? "PK复投" : "首投") +
          "#" +
          b.eventId +
          "：" +
          row.join("、") +
          "。"
      );
  }
  return hints.join("");
}

function waitingAfterReport(p: Packet) {
  const index = p.speechIndex ?? (!p.history ? speechIndex(p) : undefined);
  const waiting = new Set<string>();
  if (!index) return waiting;
  for (const report of p.cognition?.reports ?? []) {
    if (
      report.claimed !== "wolf" ||
      report.round !== p.round ||
      !index.some((s) => s.eventId === report.eventId)
    )
      continue;
    if (
      !index.some(
        (s) => s.playerId === report.targetId && s.eventId > report.eventId
      )
    )
      waiting.add(report.targetId);
  }
  return waiting;
}

const dayPattern =
  /(昨天|昨日|上轮|上一轮|前天|第[一二三四五六七八九十\d]+[轮天日]|首日|今天|今日|本轮)/u;
function statedDay(raw: string, round: number) {
  if (/^(昨天|昨日|上轮|上一轮)$/.test(raw)) return round - 1;
  if (raw === "前天") return round - 2;
  if (raw === "首日") return 1;
  if (!raw.startsWith("第")) return round;
  const n = raw.slice(1, -1);
  return Number(n) || "零一二三四五六七八九十".indexOf(n);
}

// Only reject a completed action with an unambiguous date and public result.
// “推/想投/跟票” may describe a stance, not the actual vote.
export function wrongBallot(p: Packet, line: string, addressed?: string) {
  if (
    /警长|警徽|警上|竞选|说过|据说|转述|原话|听说|复述|声称|你说|他说|她说|号说|想投|要投|打算|承诺|准备|计划|本来|假装|或许|可能|如果|要是|不是投|不代表|没投|记错|记反|说错|的话|[?？]$/.test(
      line
    )
  )
    return false;
  const when = dayPattern.exec(line);
  if (!when) return false;
  const day = statedDay(when[1], p.round);
  const body = line.replace(dayPattern, "");
  // In a runoff, a fresh promise can differ from the revealed first vote.
  if (day === p.round && !/投了|投给了|投的是|实际|那一票|已经|首投/.test(body))
    return false;
  const claim = body.match(
    /^(?:(?:PK|平票)(?:轮|后|时)?|复投|首投)?(我|你|(?:1[0-2]|[1-9])号)(?:玩家)?(?:在)?(?:PK轮?|平票后|复投|首投)?(?:实际|明明|最后|直接|单票|那一票|这票|的票|是)*(?:投给了?|投了|投的是|投|首投|复投|票投|单票冲|冲)(1[0-2]|[1-9])号(?=$|[,。!]|玩家|因为|不是认|的时候)/u
  );
  const abstained = body.match(
    /^(我|你|(?:1[0-2]|[1-9])号)(?:玩家)?(?:首投|复投)?(?:实际|最后|已经)?弃票了?[。!]?$/u
  );
  const by = claim?.[1] ?? abstained?.[1];
  if (!by || day < 1 || day > p.round) return false;
  const voter =
    by === "我" ? p.player.id : by === "你" ? addressed : "p" + parseInt(by);
  if (!voter) return false;
  const rows = ballots(p).filter(
    (b) =>
      b.round === day &&
      (/复投|PK|平票/.test(body)
        ? b.runoff
        : /首投/.test(body)
        ? !b.runoff
        : true)
  );
  if (rows.length !== 1) return false;
  const actual = rows[0].votes[voter];
  return actual !== undefined && actual !== (claim ? "p" + claim[2] : null);
}

const address = /^(?:亲爱的|我问|我想问)?(1[0-2]|[1-9])号(?:玩家)?[,：:]/;
function referred(p: Packet, line: string) {
  const id = address.exec(line)?.[1];
  if (id) return "p" + id;
  const matches = p.roster.filter(
    (r) => r.name && line.startsWith(r.name + ",")
  );
  if (matches.length === 1) return matches[0].id;
}

function statementConflict(
  p: Packet,
  line: string,
  subject: string | undefined,
  whom: string | undefined,
  waiting: Set<string>
): RuleId | undefined {
  const ref = line.match(
    /^(?:(?:我|大家)(?:听到|听见))?(1[0-2]|[1-9])号(?:玩家)?(?:[,：:]?你)?(?:刚才|刚刚|前面|之前|今天|本轮|已经)(?:也|就|明明)?(?:说|提到|提了|表示|发言|讲|问|提过|暗示)/
  );
  const names = p.roster.filter(
    (r) =>
      r.name &&
      line.startsWith(r.name) &&
      /^(?:刚才|刚刚|今天|本轮)(?:说|提到|讲|表示|问)/.test(
        line.slice(r.name.length)
      )
  );
  const id = ref
    ? "p" + ref[1]
    : names.length === 1
    ? names[0].id
    : whom ?? subject;
  const current = p.speechIndex ?? (!p.history ? speechIndex(p) : undefined);
  if (
    p.round === 1 &&
    /(?:昨天|昨日|上一轮)(?:的)?(?:发言时|发言里|发言中|发言顺序|亲耳听到|说过|说了|提到|有人说)/.test(
      line
    ) &&
    !/没有|没说|没人|不存在/.test(line)
  )
    return "102";
  if (
    id &&
    current &&
    p.turn &&
    id !== p.player.id &&
    (ref ||
      names.length === 1 ||
      /^你(?:刚才|刚刚|之前|前面|今天)(?:也|就|明明)?(?:说|提到|表示|讲|问|暗示)/.test(
        line
      ) ||
      /^(?:刚才|刚刚)你?(?:说了|提到|讲过)/.test(line)) &&
    !current.some((s) => s.playerId === id && s.round === p.round) &&
    !(p.round > 1 && /之前|前面/.test(line)) &&
    !/昨天|昨日|上轮|之前那天|上局|上把|夜里|夜间|私聊|警上/.test(line)
  )
    return "102";

  const named = line.match(
    /^(1[0-2]|[1-9])号(?:玩家)?(?:被|首发|没有|未|无|这|刚|的|跳|报)/
  );
  const who = named ? "p" + named[1] : subject ?? whom;
  if (
    who &&
    waiting.has(who) &&
    /未(?:见|作|做)?(?:自我?)?(?:辩护|辩解|自辩|回应)|无(?:好人)?自辩|没(?:有|看到他|看到她)?(?:给自己补|自我辩护|自辩|回应)|被查杀反应不足/.test(
      line
    ) &&
    !/不能|机会|过麦|插话|还没轮到|不怪|没法|不算|不应|不足以/.test(line)
  )
    return "02";
  const label = line.match(
    /^(?:(1[0-2]|[1-9])号(?:玩家)?|你)(?:这张?|的|跳预言家|刚才|给(?:1[0-2]|[1-9])号|发了?|报了?|的那张)*(金水|查杀)(?:来得|来源|从哪|给了|是|逻辑|不|有|太|$)/
  );
  if (label) {
    const speaker = label[1] ? "p" + label[1] : whom;
    const reports =
      p.cognition?.reports.filter(
        (r) => r.playerId === speaker && r.round === p.round
      ) ?? [];
    if (
      reports.length === 1 &&
      (label[2] === "查杀") !== (reports[0].claimed === "wolf") &&
      /报|发|跳预言家|来源|来得|从哪/.test(line)
    )
      return "103";
  }
}

export function recordIssue(p: Packet, a: Action): RuleId | undefined {
  const spoken = a.type === "speak" || a.type === "lastWords";
  const bluff = spoken && /^佯报[:：].+/.test(a.strategySummary?.trim() ?? "");
  const waiting = waitingAfterReport(p);
  const fields: { raw?: string; subject?: string }[] = [
    {
      raw: (spoken && !bluff) || a.type === "wolfDiscuss" ? a.text : undefined,
    },
    { raw: a.strategySummary },
    { raw: a.assessment?.intent },
    { raw: a.monologue },
  ];
  for (const group of [a.assessment?.suspects, a.assessment?.trusted])
    if (Array.isArray(group))
      for (const item of group)
        fields.push({ raw: item?.reason, subject: item?.playerId });
  const alone =
    a.type === "wolfDiscuss" &&
    isWolf(p.player.role) &&
    p.teammates &&
    !p.teammates.some((t) => p.roster.some((r) => r.id === t.id && r.alive));
  for (const { raw, subject } of fields) {
    if (typeof raw !== "string") continue;
    const cleaned = raw
      .normalize("NFKC")
      .replace(/[\s*]/gu, "")
      .replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|'[^']*'|『[^』]*』/gu, "…");
    for (const sentence of cleaned.match(/[^。!?;]+[。!?;]?/gu) ?? []) {
      if (
        /如果|假如|假设|要是|倘若|比如|转述|复述|原话|有人说|(?:他说|她说|你说|号说)[,:]|听说|据说|假装|佯报|打算|准备|演练|模拟|明天我会|上局|上把/.test(
          sentence
        )
      )
        continue;
      const contact = referred(p, sentence);
      let whom = contact;
      const opportunity =
        /(?:没有|没|未获|还没)(?:有)?(?:再|发言|自辩|回应|插话|过麦)?机会|过麦|还没轮到|不(?:能|该|应)怪/.test(
          sentence
        );
      if (
        alone &&
        raw === a.text &&
        contact &&
        contact !== p.player.id &&
        /你(?:昨天|刚才|第|上轮|说|给我|怎么|为什么|凭什么|解释)|我投你/.test(
          sentence
        )
      )
        return "104";
      if (sentence.endsWith("?") && !/昨天发言时|昨天亲耳听到/.test(sentence))
        continue;
      for (const part of sentence.split(/[,：:]|——/)) {
        const label = referred(p, part + ",");
        if (label) whom = label;
        if (!part || /^(?:不是|并非|若|可能|也许|没说|否认|别说)/.test(part))
          continue;
        if (wrongBallot(p, part, whom)) return "15";
        const issue = statementConflict(p, part, subject, whom, waiting);
        if (issue && !(opportunity && issue === "02")) return issue;
      }
    }
  }
}
