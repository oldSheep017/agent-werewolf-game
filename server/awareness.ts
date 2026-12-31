import { recordIssue } from "./public-record";
import { seatIssue } from "./seat-reasoning";
import { factIssue } from "./table-facts";
import { reviewSpeech } from "./speech-review";
import type { Action, Packet, State, Task, Audit } from "./engine";
import {
  awarenessRules,
  type AwarenessRow,
  type RuleId,
} from "../shared/awareness";

// Build before context compression. Never send task objects, private checks or sealed votes.
export function publicTurn(s: State, t: Task) {
  const phase =
    t.kind === "lastWords"
      ? "遗言"
      : t.sheriff || t.kind === "sheriffVote" || s.sheriffStage === "speak"
      ? "警上"
      : t.runoff || s.stage === "tie"
      ? "平票PK"
      : "白天";
  const speech = t.kind === "speak";
  const spoken: string[] = [],
    votes = s.events.filter(
      (e) => e.type === "votes" && e.audience === "public"
    );
  if (speech || t.kind === "vote" || t.kind === "sheriffVote") {
    for (const e of s.events) {
      if (
        e.round !== s.round ||
        e.type !== "speech" ||
        e.audience !== "public" ||
        !e.playerId
      )
        continue;
      const segment = (e.data as { sheriff?: boolean })?.sheriff
        ? "警上"
        : e.stage === "tie"
        ? "平票PK"
        : "白天";
      if (segment === phase) spoken.push(e.playerId);
    }
  }
  const queue = s.tasks
    .filter(
      (q) =>
        q.kind === "speak" &&
        !!q.runoff === !!t.runoff &&
        !!q.sheriff === !!t.sheriff
    )
    .map((q) => q.playerId);
  const index = queue.indexOf(t.playerId);
  const pending = speech && index >= 0 ? queue.slice(index + 1) : [];
  const excluded = s.players
    .filter(
      (x) =>
        x.alive &&
        (phase === "警上"
          ? !(s.sheriffSignups ?? []).includes(x.id)
          : phase === "平票PK"
          ? !(s.candidates ?? []).includes(x.id)
          : false)
    )
    .map((x) => x.id);
  return {
    phase,
    spoken,
    pending,
    excluded,
    current: speech || t.kind === "lastWords" ? t.playerId : null,
    last: speech && index >= 0 && !pending.length,
    noVote:
      t.kind === "sheriffVote"
        ? s.sheriffCandidates ?? []
        : [
            ...new Set([
              ...(s.fool ? [s.fool] : []),
              ...(phase === "平票PK" ? s.candidates ?? [] : []),
            ]),
          ],
    previousBallots: votes.filter((e) => e.round < s.round).length,
    revealedToday: votes.filter((e) => e.round === s.round).length,
  };
}

export function awarenessBrief(p: Packet) {
  const common =
    "【信息边界】判断、独白、发言和投票都只用当时可见信息。不能观察声音、表情、镜头、系统耗时或未揭选票。跨局关系不是身份依据。区分本人原话、转述、假设和否定。" +
    (p.size !== 12 && ["speak", "wolfDiscuss", "lastWords"].includes(p.task.type)
      ? "本局没有警长、警徽和上警环节，谈后续验人直接说准备验谁。"
      : "");
  if (!p.turn) return common;
  return (
    common +
    "turn 是本阶段公开机会，spoken 已讲，current 当前，pending 按实际顺序待讲，excluded 无本阶段发言资格，last 为末位，noVote 为无票权者。过麦不能插话。没轮到、不能讲、被问后未获新机会都不能算沉默、潜水或回避，更不能因此加疑或投票。可请后置位轮到时回答，也可质疑有记录的旧发言。末位别等后续发言，出局者不能再回答或行动。previousBallots 是往日已揭放逐票次数，revealedToday 是今日已揭次数。警长票、意向和实际放逐票分开，统一揭票没有决策顺序。"
  );
}

const numbers = [
  "",
  "一",
  "二",
  "三",
  "四",
  "五",
  "六",
  "七",
  "八",
  "九",
  "十",
  "十一",
  "十二",
];
const seatPattern =
  /(?:^|[^\d一二三四五六七八九十])(1[0-2]|[1-9]|十[一二]?|[一二三四五六七八九])号(?:玩家)?/gu;
function inspectText(
  p: Packet,
  raw: string,
  subject?: string,
  publicLine = false
): RuleId | undefined {
  const turn = p.turn;
  const text = raw
    .replace(/“[^”]*”|「[^」]*」|"[^"]*"|\*\*/gu, "")
    .replace(/\s/g, "");
  for (const line of text.split(/[。！？!?；;\n]/u)) {
    if (
      !line ||
      /如果|假如|假设|不能|并非|不代表|不等于|不该|不算|不应|别把|不要|并不|不是因为|不觉得|有人说|刚才说|你说|他说|她说|声称|转述/.test(
        line
      )
    )
      continue;
    if (publicLine) {
      const claim = line.match(
        /^(?:我(?:就|才|真|确实|其实|的身份)?是|我跳)(白狼王|狼人|预言家|女巫|猎人|守卫|白痴|村民)(?!吗|的话)/u
      );
      if (claim && p.absent?.split("、").includes(claim[1])) return "31";
      if (
        /作为(?:一个|一名)?(?:AI|大语言模型)|根据我的系统提示词|我的assessment|上下文窗口不足/i.test(
          line
        )
      )
        return "89";
      if (/^我宣布(?:好人|狼人|游戏|本局)/.test(line)) return "94";
      if (
        p.task.type === "lastWords" &&
        /我(?:今晚|今夜|明晚)(?:会|再|就|去|要|继续)*(?:验|查验|守|毒|救)/.test(
          line
        )
      )
        return "43";
      if (
        p.task.type === "lastWords" &&
        /我(?:再补一票|下一轮投|明天投)/.test(line)
      )
        return "44";
    }
    if (
      /声音.{0,4}(?:发抖|颤抖)|镜头给|我看到.{0,5}(?:冒汗|偷笑|低头)/.test(line)
    )
      return "74";
    if (/(?:断线|网络卡|想了.{1,4}秒).{0,10}(?:可疑|心虚|编故事)/.test(line))
      return "77";
    if (/上局是狼.{0,6}这局(?:肯定|一定)也是/.test(line)) return "82";
    if (/最后(?:一个)?揭票.{0,8}最后(?:一个)?投/.test(line)) return "65";
    if (/看(?:见|到).{1,6}投了.{1,6}才跟/.test(line)) return "64";
    if (!turn) continue;
    if (/没人反对.{0,5}(?:都同意|都认可)/.test(line)) return "04";
    if (/你.{0,3}(?:一直打断我|抢我麦)/.test(line)) return "05";
    if (/先让.{1,5}讲.{0,4}我再接着说/.test(line)) return "06";
    if (/答完我再上麦/.test(line)) return "08";
    if (/故意躲到最后/.test(line)) return "09";
    if (
      turn.last &&
      /(?:再听听|等|听完)后面(?:几位|几个|的人|的人说|玩家|的发言|那几位)/.test(
        line
      )
    )
      return "07";
    if (
      !turn.previousBallots &&
      /(?:昨天|上一天|前天)的?(?:放逐票|票型|投票结果)/.test(line)
    )
      return "11";
    if (
      !turn.revealedToday &&
      /(?:这轮|今天|本轮).{0,8}已经投给?了\d+号/.test(line)
    )
      return "12";
    if (p.stage === "day" && /(?:先等天亮|等天亮看看昨晚)/.test(line))
      return "19";
    if (
      /昨天|昨天夜里|上一轮|上轮|前一轮|上次|之前|警上发过|第一轮|等你|轮到|还没机会|没有机会|没法|无法|下次|待会|等会/.test(
        line
      )
    )
      continue;
    const seats = Array.from(
      line.matchAll(seatPattern),
      (m) => "p" + (Number(m[1]) || numbers.indexOf(m[1]))
    );
    if (seats.length > 1) continue;
    const target =
      seats[0] ??
      subject ??
      p.roster.find((x) => x.name && line.startsWith(x.name))?.id;
    if (!target || target === p.player.id) continue;
    if (turn.noVote.includes(target) && /弃票/.test(line)) return "67";
    if (
      p.roster.some((x) => x.id === target && !x.alive) &&
      /你.{0,6}(?:解释一下|回答|出来说)/.test(line)
    )
      return "41";
    if (/(?:你|号)(?:现在|马上|立刻)(?:就|给我)?(?:回答|解释|说话)/.test(line))
      return "03";
    const blame =
      /(?:反常|不太正常|不正常|奇怪|可疑|心虚|默认|有鬼|像狼|怀疑|不对劲|有问题|蹊跷|嫌疑|躲|逃避|故意|装死|铁狼|(?<!别)潜水|回避|投他|投她)/.test(
        line
      );
    if (!blame && !subject) continue;
    const unanswered = p.coordination?.questions?.some(
      (q) => q.to === target && q.nextSpeech === undefined
    );
    if (
      (unanswered || turn.pending.includes(target)) &&
      /不答|没答|不回|没回|回避|不解释|没解释|默认/.test(line)
    )
      return "02";
    if (/(?:首夜|夜里|夜间).{0,6}沉默/.test(line)) return "01";
    if (
      !/沉默|发言很少|潜水|不说话|没(?:有)?(?:怎么|啥|说过|开口|说话|发言|出声|说)|不发言|不吭声|一言不发|一句话都不说|装死/.test(
        line
      )
    )
      continue;
    if (turn.excluded.includes(target))
      return turn.phase === "警上" ? "68" : "72";
    if (turn.pending.includes(target)) return "01";
  }
}

export function detectAwareness(p: Packet, a: Action): RuleId | undefined {
  const issue = factIssue(p, a) ?? seatIssue(p, a) ?? recordIssue(p,a) ?? reviewSpeech(p, a);
  if (issue) return issue;
  const publicLine = a.type === "speak" || a.type === "lastWords";
  for (const text of [
    a.text,
    a.monologue,
    a.strategySummary,
    a.assessment?.intent,
  ]) {
    if (typeof text !== "string") continue;
    const hit = inspectText(p, text, undefined, publicLine && text === a.text);
    if (hit) return hit;
  }
  if (Array.isArray(a.assessment?.suspects))
    for (const item of a.assessment.suspects) {
      if (typeof item?.reason === "string") {
        const hit = inspectText(p, item.reason, item.playerId);
        if (hit) return hit;
      }
    }
}

// Only explicit contradictions use the normal model correction budget.
export function checkAwareness(audit: Audit, action: Action) {
  const rule = detectAwareness(audit.packet, action);
  if (!rule) return;
  audit.awareness = rule;
  if (
    ["01", "02", "03", "07", "11", "15", "36", "29", "38", "40", "31", "43", "44", "68", "72", "89", "94", "96", "97", "98", "99", "100", "23", "41", "101", "102", "103", "104"].includes(
      rule
    )
  )
    throw new Error(
      "认知规范 " +
        rule +
        "：" +
        awarenessRules[rule] +
        "。请核对当时可见的事件，重新判断。"
    );
}

export function awarenessReport(
  s: State,
  frames: State[] = []
): AwarenessRow[] {
  if (!s.result || s.result === "aborted") return [];
  const history = new Map(frames.map((f) => [f.events?.length, f]));
  const rows: AwarenessRow[] = [];
  const passed = new Set<string>();
  for (const a of [...(s.audits ?? [])].reverse()) {
    if (!a?.packet?.task || !a.packet.player || !Array.isArray(a.packet.roster))
      continue;
    const key = [a.atEvent, a.playerId, a.kind].join("/");
    let rule = a.awareness;
    if (!rule && a.error?.startsWith("目标非法"))
      rule = a.kind === "vote" || a.kind === "sheriffVote" ? "66" : "36";
    if (!rule && a.error && /^(不能使用解药|毒药目标或余量非法)/.test(a.error))
      rule = "36";
    if (!rule && a.response) {
      // Historical packets may lack a queue. Reconstruct only from public events before that action.
      const p = a.packet;
      let turn = p.turn;
      const before = history.get(a.atEvent);
      const task = before?.tasks?.find(
        (t) => t.playerId === a.playerId && t.kind === a.kind
      );
      if (
        !turn &&
        before &&
        task &&
        before.round === p.round &&
        ["speak", "vote", "sheriffVote", "lastWords"].includes(a.kind)
      )
        turn = publicTurn(before, task);
      if (
        !turn &&
        a.kind === "speak" &&
        p.stage === "day" &&
        s.players.length !== 12
      ) {
        const events = s.events
          .slice(0, a.atEvent)
          .filter((e) => e.audience === "public");
        const spoken = events
          .filter((e) => e.round === p.round && e.type === "speech")
          .map((e) => e.playerId);
        turn = {
          phase: "白天",
          current: a.playerId,
          spoken: spoken.filter((id): id is string => !!id),
          pending: p.roster
            .filter(
              (x) => x.alive && x.id !== a.playerId && !spoken.includes(x.id)
            )
            .map((x) => x.id),
          last: false,
          excluded: [],
          noVote: [],
          previousBallots: events.filter(
            (e) => e.type === "votes" && e.round < p.round
          ).length,
          revealedToday: events.filter(
            (e) => e.type === "votes" && e.round === p.round
          ).length,
        };
      }
      rule = detectAwareness({ ...p, turn }, a.response);
    }
    if (rule && Object.hasOwn(awarenessRules, rule))
      rows.push({
        rule,
        round: a.packet.round,
        seat: a.playerId,
        at: a.atEvent,
        model: a.modelId ?? (s.mode === "demo" ? "演示" : "未知模型"),
        status: a.response ? "待核查" : passed.has(key) ? "已纠正" : "已拦截",
      });
    if (a.response) passed.add(key);
  }
  return rows.reverse();
}
