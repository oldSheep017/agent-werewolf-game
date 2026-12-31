import type { Assessment, Event, Player } from "./engine";
import { ROLE_NAMES, rosterFor, type Board, type Role } from "../shared/boards";

export type Source = "publicFact" | "privateFact" | "statement" | "inference";

export function memorySource(event: Event): Source {
  if (["speech", "lastWords", "wolfDiscuss"].includes(event.type)) return "statement";
  if (["strategy", "assessment"].includes(event.type)) return "inference";
  return event.audience === "public" ? "publicFact" : "privateFact";
}

type Reference = { eventId: number; round: number };
type Position = Reference & { stance: "trust" | "suspect"; reason: string };
export type Relation = Position & {
  playerId: string;
  changes: number;
  previous?: Position;
};

type Statement = Reference & { playerId: string; quote: string };
export type Declaration = Statement & (
  | { kind: "role"; claimedRole: Role }
  | { kind: "vote"; targetId: string; outcome?: { eventId: number; targetId: string | null } }
);
export type Check = Reference & {
  kind: "roleChange" | "voteChange" | "unsupported" | "skillConflict" | "stanceConflict";
  quote: string;
  note: string;
  relatedId?: number;
};
export type SeatReview = { relations: Relation[]; checks: Check[]; declarations: Declaration[] };

const roleNames = Object.entries(ROLE_NAMES) as [Role, string][];
const ref = (e: Event): Reference => ({ round: e.round, eventId: e.id });
const seat = (id: string) => id.slice(1) + "号";
const publicSpeech = (e: Event) =>
  e.audience === "public" && (e.type === "speech" || e.type === "lastWords") && !!e.playerId;

// 保守提取明确的第一人称短句。删除引文后再分句，条件句和疑问句整句跳过。
function clauses(text: string): string[] {
  return text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu, "…")
    .replace(/\*\*|[ \t]+/gu, "")
    .replace(/(?:^|(?<=[，,。！!]))(?:我(?:本人)?(?:是)?(?:完全|很|非常)?(?:知情|清楚|确定)(?:的)?|我摊开说|我明确表态|我表个态|我先报身份|(?:所以)?我的态度)[：:]/gu, "")
    .replace(/(号(?:玩家)?)[,，](?=(?:结果)?是(?:狼人|好人|金水|查杀))/gu, "$1")
    .replace(/我的票很明确[,，]必须投/gu, "我的票很明确必须投")
    .replace(/\bp(1[0-2]|[1-9])\b/gi, "$1号")
    .split(/(?<=[。！？!?；;])|\n/u)
    .filter(line => !/如果|假如|假设|倘若|要是|除非|可能|或许|也许|假装|比如|原话|转述|据说|(?:他说|她说|号(?:玩家)?说|他讲|他表示)[，,：:]|[?？]|吗[。！!]?$/u.test(line))
    .flatMap(line => line.split(/[，,。！!；;]/u))
    .filter(Boolean);
}

const identity = /^(?:我(?:的身份)?(?:就是|才是|是|真是)|我跳|我认|我这边是|我底牌是|我的底牌是)(?:一名|一个|一张|真|普通)?(白狼王|狼人|预言家|女巫|守卫|猎人|白痴|村民)(?:牌|身份)?(?:了|啊)?$/u;
type Roster = readonly Pick<Player, "id" | "name">[];
const pledge = /^(?:(?:今天|这轮|本轮|这一轮)?我(?:(?:今天|这轮|本轮|决定|一定|就|会|决定要)?(?:投给|投|票给|锁票)|(?:的票|这一票|这票|票)(?:就|决定)?(?:投给|投|给|挂给|挂在|挂|压))|这票我(?:投|给|压)|我的票定了[：:]|(?:今天)?我的票很明确必须投)(1[0-2]|[1-9])号(.*)$/u;
function promisedTarget(part: string, roster: Roster) {
  const match = part.match(pledge);
  if (!match) return;
  const player = roster.find(p => p.id === "p" + match[1]);
  if (!player) return;
  const suffix = match[2].replace(/^玩家/, "");
  if (suffix === player.name || /^(?:到底|不改了)?$/u.test(suffix)) return player.id;
}

export function publicDeclarations(events: readonly Event[], roster: Roster): Declaration[] {
  const result: Declaration[] = [];
  const pending = new Map<string, Extract<Declaration, { kind: "vote" }>>();
  let sheriffSpeeches = false;
  for (const e of events) {
    if (e.audience !== "public") continue;
    // 老存档的警上发言与普通发言共用事件类型。
    if (e.type === "sheriff") sheriffSpeeches = e.text.includes("依次发表警上发言");
    if (e.type === "night" || e.type === "tie") {
      pending.clear();
      sheriffSpeeches = false;
    }
    if (e.type === "votes") {
      const data = e.data as { votes?: Record<string, string | null>; runoff?: boolean } | undefined;
      if (!data?.runoff && e.stage !== "tie" && data?.votes) {
        for (const [id, promise] of pending) {
          if (promise.round === e.round && Object.hasOwn(data.votes, id))
            promise.outcome = { eventId: e.id, targetId: data.votes[id] };
        }
      }
      pending.clear();
    }
    if (!publicSpeech(e)) continue;
    const playerId = e.playerId!;
    const parts = clauses(e.text);
    for (const quote of parts) {
      // An explicit account of using one's own antidote is a public claim only.
      const selfSave = /^我(?:首夜|昨夜|昨晚|第一夜)?(?:确实)?(?:用(?:了)?解药)?自救(?:了|成功)?$/u.test(quote);
      const matched = selfSave ? "女巫" : quote.match(identity)?.[1];
      const role = roleNames.find(([, name]) => name === matched)?.[0];
      if (role) result.push({ ...ref(e), playerId, quote, kind: "role", claimedRole: role });
    }
    // 平票候选人无权投第二轮票。警上竞选和遗言也不作放逐承诺。
    if (e.type !== "speech" || e.stage !== "day" || sheriffSpeeches ||
        (e.data as { sheriff?: boolean } | undefined)?.sheriff) continue;
    const promises = parts.flatMap(quote => {
      const targetId = promisedTarget(quote, roster);
      return targetId && targetId !== playerId ? [{ quote, targetId }] : [];
    });
    // 同一发言重复确认只计一次，多个目标不推测最终承诺。
    if (new Set(promises.map(p => p.targetId)).size !== 1) continue;
    const promise: Extract<Declaration, { kind: "vote" }> = {
      ...ref(e), playerId, kind: "vote", ...promises[0],
    };
    pending.set(playerId, promise);
    result.push(promise);
  }
  return result;
}

function updateRelations(ledger: Map<string, Relation>, e: Event) {
  const assessment = (e.data as { assessment?: Assessment } | undefined)?.assessment;
  if (!assessment) return;
  for (const [key, stance] of [["suspects", "suspect"], ["trusted", "trust"]] as const) {
    for (const { playerId, reason } of assessment[key] ?? []) {
      const old = ledger.get(playerId);
      const change = old && old.stance !== stance;
      const previous = change
        ? { eventId: old.eventId, round: old.round, stance: old.stance, reason: old.reason }
        : old?.previous;
      ledger.set(playerId, {
        ...ref(e), playerId, reason, stance, previous,
        changes: (old?.changes ?? 0) + (change ? 1 : 0),
      });
    }
  }
}

const hit = /^(?:我(?:本人)?(?:首夜|第一夜|昨晚|昨夜)?|(?:首夜|第一夜|昨晚|昨夜)我)(?:确实|的确|肯定|确定|真的|就是|自己)?(?:吃到刀|吃刀|挨刀|中刀|被刀|被救|被女巫救)(?:了|的|过)?$/u;
const checkClaim = /^(?:我的查验结果[：:]|(?:我(?:首夜|第一夜|昨夜|昨晚)?|(?:首夜|第一夜|昨夜|昨晚)我)(?:查验|验|查)(?:了|的是|的就是)?)(1[0-2]|[1-9])号(?:玩家)?(?:的结果|结果)?(?:是|为)(狼人|好人|金水|查杀)$/u;
// 用药、守护目标会逐夜变化。只有明确说出日期时才核对，且核对的是行动而非是否救活。
const nightClaim = /^(?:我(首夜|第一夜|昨晚|昨夜)|(首夜|第一夜|昨晚|昨夜)我)(救|毒|守护|守)了?(1[0-2]|[1-9])号(?:玩家)?$/u;

function nightActionCheck(quote: string, e: Event, actions: Map<number, Event>): Check | undefined {
  const match = quote.match(nightClaim);
  if (!match) return;
  const round = ["首夜", "第一夜"].includes(match[1] ?? match[2]) ? 1 : e.round;
  const record = actions.get(round);
  const data = record?.data as { targetId?: string | null; potion?: string } | undefined;
  if (!record || !data) return;
  const action = match[3] === "救" ? "antidote" : match[3] === "毒" ? "poison" : "guard";
  if ((action === "guard") !== (record.type === "guard")) return;
  const actual = record.type === "guard" ? "guard" : data.potion;
  if (!actual || (actual !== "none" && !data.targetId)) return;
  if (actual === action && data.targetId === "p" + match[4]) return;
  return { ...ref(e), kind: "skillConflict", quote, relatedId: record.id,
    note: `本人第 ${round} 夜的行动记录为「${record.text}」。` };
}

// 只比较发言前本人已掌握的证据。永远不查看目标的真实身份或裁判的夜间状态。
export function seatReview(
  player: Pick<Player, "id" | "role">,
  events: readonly Event[],
  declarations: Declaration[],
): SeatReview {
  const ledger = new Map<string, Relation>();
  const checks: Check[] = [];
  const own = declarations.filter(d => d.playerId === player.id);
  let lastRole: Extract<Declaration, { kind: "role" }> | undefined;
  const inspections = new Map<string, Event>();
  const actions = new Map<number, Event>();
  for (const e of events) {
    if (e.playerId !== player.id) continue;
    if (Array.isArray(e.audience) && e.audience.includes(player.id)) {
      if (e.type === "assessment") updateRelations(ledger, e);
      if ((player.role === "witch" && e.type === "potion") || (player.role === "guard" && e.type === "guard"))
        actions.set(e.round, e);
      if (e.type === "inspect") {
        const target = (e.data as { targetId?: string } | undefined)?.targetId;
        if (target) inspections.set(target, e);
      }
    }
    if (!publicSpeech(e)) continue;
    for (const d of own.filter(item => item.eventId === e.id)) {
      if (d.kind === "role") {
        if (lastRole && lastRole.claimedRole !== d.claimedRole)
          checks.push({ ...ref(e), quote: d.quote, kind: "roleChange", relatedId: lastRole.eventId,
            note: `此前自称${ROLE_NAMES[lastRole.claimedRole]}，本次自称${ROLE_NAMES[d.claimedRole]}。` });
        lastRole = d;
      } else {
        const relation = ledger.get(d.targetId);
        if (relation?.stance === "trust" && relation.round === e.round)
          checks.push({ ...ref(e), quote: d.quote, kind: "stanceConflict", relatedId: relation.eventId,
            note: `公开表示要投${seat(d.targetId)}，本轮最近一次对其表态为信任。` });
        if (d.outcome && d.targetId !== d.outcome.targetId)
          checks.push({ ...ref(e), quote: d.quote, kind: "voteChange", relatedId: d.outcome.eventId,
            note: `发言时选择${seat(d.targetId)}，揭票时${d.outcome.targetId ? "投给" + seat(d.outcome.targetId) : "弃票"}。` });
      }
    }
    for (const quote of clauses(e.text)) {
      const nightCheck = nightActionCheck(quote, e, actions);
      if (nightCheck) checks.push(nightCheck);
      if (hit.test(quote) && ["villager", "seer", "guard", "hunter", "fool"].includes(player.role))
        checks.push({ ...ref(e), kind: "unsupported", quote,
          note: "该身份不会收到本人遇袭或获救的通知。其他玩家的说法不能作为亲历凭证。" });
      const claim = quote.match(checkClaim);
      if (!claim || player.role !== "seer") continue;
      const record = inspections.get("p" + claim[1]);
      const known = (record?.data as { alignment?: string } | undefined)?.alignment;
      if (record && known && known !== (["狼人", "查杀"].includes(claim[2]) ? "wolf" : "good"))
        checks.push({ ...ref(e), kind: "skillConflict", quote, relatedId: record.id,
          note: `本人的查验记录显示${claim[1]}号为${known === "wolf" ? "狼人" : "好人"}。` });
    }
  }
  return { relations: [...ledger.values()], checks, declarations: own };
}

// 索引说法，不把报验当作查验。仅保留每位发言者对同一目标的最后一次说法。
type Report = Reference & { playerId: string; targetId: string; claimed: "good" | "wolf" };
// 口语报验常把目标、名字和结果拆成两段。省略主语只接受紧接本人亮身份的句式。
export function spokenReports(text: string, roster: Roster) {
  const lines = text.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|"[^"]*"/gu, "…")
    .replace(/\*\*|[ \t]+/gu, "").split(/(?<=[。！？!?；;])|\n/u);
  const found: Pick<Report,"targetId"|"claimed">[] = [];
  const record = (targetId:string, claimed:"wolf"|"good") => {
    if (!found.some(r => r.targetId === targetId && r.claimed === claimed))
      found.push({targetId,claimed});
  };
  for (const line of lines) {
    if (/如果|假如|假设|倘若|要是|除非|可能|或许|也许|假装|比如|原话|转述|据说|[?？吗]|(?:他说|她说|你说|号(?:玩家)?说|他讲|他表示|他声称)[，,：:]|[“”‘’「」"]/u.test(line)) continue;
    // Ellipsis is common at the table. Require a report marker or an
    // inspection verb, never infer a report from a bare accusation.
    if (/(?:听说|听到|听见|有人说|复述|引用|(?:他|她|你|他们|她们|[0-9]+号(?:玩家)?)(?:刚才|刚刚|之前)?(?:说|报|跳|表示|声称|提到|认为))/.test(line)) continue;
    const body = line.replace(/[。！!；;]$/u, "");
    const parts = body.split(/[，,]/u);
    const marked = body.match(/^(?:我(?:先)?报验[：:,，]|报验[：:,，])?(1[0-2]|[1-9])号(?:玩家)?(?:是|为)?(?:我的)?(金水|查杀)(?:[，,]报验)?$/u);
    if (marked && /报验|我的(?:金水|查杀)/.test(body) && roster.some(x=>x.id==="p"+marked[1]))
      record("p"+marked[1],marked[2]==="查杀"?"wolf":"good");
    // Explicit first-person results with the target before the verb or after a dash.
    // A bare accusation such as “3号是狼” is never an inspection.
    const reverse=line.match(/^(1[0-2]|[1-9])号([^，,。！!]{0,12})[，,](?:昨晚|昨夜|首夜)?我(?:查验|验)(?:过|了)[，,](狼人|查杀|好人|金水)[。！!]?$/u);
    const forward=line.match(/^(?:昨夜|昨晚|首夜)(?:验人结果出来了[，,]我直接说|我验的就是)[—：:]+(1[0-2]|[1-9])号([^，,。！!]{0,12})[，,](狼人|查杀|好人|金水)[，,。！!]/u);
    const resultLine=reverse??forward;
    if(resultLine) {
      const seat=roster.find(r=>r.id==="p"+resultLine[1]);
      if(seat && (!resultLine[2] || resultLine[2]===seat.name))
        record(seat.id,/^(狼|查杀)/.test(resultLine[3])?"wolf":"good");
    }
    for (const [i, part] of parts.entries()) {
      const intro = /^(?:我是预言家|我跳预言家|我就是预言家)$/u.test(parts[i-1] ?? "");
      const direct = part.replace(/^(?:先说一件我确认的事|我要说的是自己的视角|我明确表态|我先报身份|先把[^，,：:]{1,10}摆出来)[：:]/u, "");
      const own = intro || i === 0 || /^(?:不过|但|所以)?我(?:倒是)?(?:决定)?(?:站出来了|报验|直接报验|报一下验人结果)$/.test(parts[i-1]);
      const phrase = own && /^(?:首夜|第一夜|昨夜|昨晚)(?:查验|验|查)/u.test(direct) ? "我" + direct : direct;
      const m = phrase.match(/^(?:我的查验结果[：:]|(?:我(?:首夜|第一夜|昨夜|昨晚)?|(?:首夜|第一夜|昨夜|昨晚)我)(?:查验|验|查)(?:了|的就是|的是|的)?)(1[0-2]|[1-9])号(?:玩家)?(.*)$/u);
      if (!m) continue;
      const target = roster.find(p => p.id === "p" + m[1]);
      if (!target) continue;
      let tail = m[2];
      if (target.name && tail.startsWith(target.name)) tail = tail.slice(target.name.length);
      const result = (tail || parts[i+1] || "").replace(/^——/u, "")
        .replace(/^(?:的)?结果(?:非常明确|很明确|明确)?/u,"").replace(new RegExp("^" + m[1] + "号"),"");
      const answer = result.match(/^(?:是|为|就是)?(狼人|狼|好人|金水|查杀|金水（好人）|查杀（狼人）)$/u);
      if (answer) record(target.id,/^(狼|查杀)/u.test(answer[1]) ? "wolf" : "good");
    }
  }
  return found;
}

function evidenceIndex(player: Pick<Player, "id" | "role">, memory: Event[], roster: Roster,
  declarations: Declaration[], board: Board) {
  const seats = new Set(roster.map(p => p.id));
  const roles = new Map<string, Extract<Declaration, {kind:"role"}>>();
  const reports = new Map<string, Report>();
  const verified = new Map<string, {eventId: number; alignment: "good" | "wolf"}>();
  const changes: string[] = [], ballots: string[] = [], conflicts: string[] = [];
  const previousVotes = new Map<string, {target: string; round: number; eventId: number}>();
  for (const d of declarations) {
    if (d.kind === "role") {
      const old = roles.get(d.playerId);
      if (old && old.claimedRole !== d.claimedRole)
        changes.push(`${seat(d.playerId)}自称从${ROLE_NAMES[old.claimedRole]}改为${ROLE_NAMES[d.claimedRole]} (#${old.eventId}→#${d.eventId})`);
      roles.set(d.playerId, d);
    } else if (d.outcome && d.outcome.targetId !== d.targetId) {
      const actual = d.outcome.targetId ? "投" + seat(d.outcome.targetId) : "弃票";
      ballots.push(`${seat(d.playerId)}说投${seat(d.targetId)} (#${d.eventId})，实际${actual} (#${d.outcome.eventId})`);
    }
  }
  for (const {role, name, count} of rosterFor(roster.length, board)) {
    const claims = [...roles.values()].filter(d => d.claimedRole === role);
    if (claims.length > count)
      conflicts.push(`${name}仅${count}席，${claims.map(d => seat(d.playerId) + " #" + d.eventId).join("、")}均自称`);
  }
  for (const e of memory) {
    if (player.role === "seer" && e.type === "inspect" && e.playerId === player.id &&
        Array.isArray(e.audience) && e.audience.includes(player.id)) {
      const data = e.data as {targetId?: string; alignment?: string} | undefined;
      if (data?.targetId && seats.has(data.targetId) && (data.alignment === "good" || data.alignment === "wolf"))
        verified.set(data.targetId, {eventId:e.id, alignment:data.alignment});
    }
    if (publicSpeech(e)) {
      const playerId = e.playerId!;
      for (const {targetId, claimed} of spokenReports(e.text, roster)) {
        if (targetId === playerId) continue;
        const key = playerId + ":" + targetId;
        const old = reports.get(key);
        if (old && old.claimed !== claimed)
          changes.push(`${seat(playerId)}对${seat(targetId)}报验反转 (#${old.eventId}→#${e.id})`);
        reports.set(key, {...ref(e), playerId, targetId, claimed});
      }
    }
    if (e.audience !== "public" || e.type !== "votes") continue;
    const data = e.data as {votes?: Record<string,string|null>; runoff?: boolean} | undefined;
    if (!data?.votes || data.runoff || e.stage === "tie") continue;
    for (const [id, target] of Object.entries(data.votes)) {
      if (!target || !seats.has(target)) continue;
      const prior = previousVotes.get(id);
      const report = reports.get(id + ":" + target);
      if (report?.claimed === "good")
        ballots.push(`${seat(id)}报${seat(target)}为好人 (#${report.eventId})，后又投该席 (#${e.id})`);
      else if (prior?.target === target && prior.round === e.round - 1)
        ballots.push(`${seat(id)}连续两日投${seat(target)} (#${prior.eventId}、#${e.id})`);
      previousVotes.set(id, {target, round:e.round, eventId:e.id});
    }
  }
  const latest = [...reports.values()].sort((a,b) => a.eventId - b.eventId);
  for (const target of seats) {
    const claims = latest.filter(r => r.targetId === target);
    if (new Set(claims.map(r => r.claimed)).size > 1)
      conflicts.push(`对${seat(target)}报验相反：${claims.map(r => seat(r.playerId) + " #" + r.eventId).join("、")}`);
  }
  const recentTargets = new Set(latest.slice(-roster.length).map(r => r.targetId));
  return {
    // 同一目标的冲突说法一并保留，避免截断后把有争议的报验当作单方报验。
    reports: latest.filter(r => recentTargets.has(r.targetId)),
    leads: [...conflicts.slice(-4), ...changes.slice(-3), ...ballots.slice(-4)],
    ...(verified.size ? {ownResults: [...verified].map(([targetId, result]) => ({targetId,...result}))} : {}),
  };
}

// 请求里只索引原始事件，不重复抄写发言和判断理由。先用席位可见的完整历史生成索引，再按模型窗口筛选原文。
export function packetCognition(player: Pick<Player, "id" | "role">, memory: Event[], roster: Roster, board: Board = "standard") {
  const declarations = publicDeclarations(memory, roster);
  const review = seatReview(player, memory, declarations);
  return {
    ...evidenceIndex(player, memory, roster, declarations, board),
    relations: review.relations.map(({ playerId, stance, round, eventId, changes }) =>
      ({ playerId, stance, round, eventId, changes })),
    declarations: declarations.slice(-roster.length * 2).map(({ quote, ...d }) => d),
    checks: review.checks.slice(-4).map(({ quote, ...c }) => c),
  };
}
