import type { Action, Packet } from "./engine";
import type { RuleId } from "../shared/awareness";
import { spokenReports } from "./cognition";
import { publicWolfRange } from "./night-outlook";
import { isWolf } from "../shared/victory";

const seat = (id: string) => Number(id.slice(1)) + "号";
const list = (ids: string[]) => ids.map(seat).join("、");

// Only the acting seat's information is available here. A surviving wolf is
// guaranteed during ordinary play, but not in a pending death/skill chain.
export function tableBrief(p: Packet) {
  const task = p.task.type;
  const self = p.player.id;
  const alive = p.roster.filter((r) => r.alive).map((r) => r.id);
  const parts: string[] = [];
  if (task === "potion" && p.task.potions) {
    parts.push(
      "本夜结算前存活" +
        alive.length +
        "人（" +
        list(alive) +
        "），开局配置不是剩余人数。"
    );
    const { victim, canSave, antidote } = p.task.potions;
    if (victim === self) {
      parts.push(
        canSave
          ? "今晚刀口是你自己，首夜是唯一自救机会。若你死亡，余药无法再用。权衡自救、用毒或不用药的具体代价。"
          : "你本人遇袭，已不能自救。若出局无法再用药，核对剩余药量再作决定。"
      );
    } else if (victim && canSave) {
      parts.push(
        "本夜已知刀口为" +
          seat(victim) +
          "，未知阵营。比较救人与留药的风险，首夜过后解药不能自救。"
      );
    } else if (!antidote) parts.push("解药已用，未获知刀口。");
    if ((p.winRule ?? "parity") === "parity")
      parts.push("估算本夜减员后狼数是否可能追平好人，别假设一定有明天。");
  }
  if (task !== "speak" && task !== "vote") return parts.join("");
  parts.push(
    `你是${seat(self)}。当前存活${alive.length}人（${list(alive)}）。`
  );
  if (task === "speak" && p.turn?.last)
    parts.push(
      "你是本阶段最后一位，过麦前不会再有人回应。可以留问题，别等待回答才做决定。"
    );
  if (isWolf(p.player.role)) return parts.join("");

  const results = p.cognition?.ownResults ?? [];
  if (p.player.role === "seer") {
    const checks = results.map((r) => {
      const event = p.memory.find(
        (e) => e.id === r.eventId && e.type === "inspect" && e.playerId === self
      );
      return (
        (event ? "第" + event.round + "夜" : "") +
        seat(r.targetId) +
        (r.alignment === "good" ? "好人" : "狼人") +
        (alive.includes(r.targetId) ? "" : "（已离席）")
      );
    });
    parts.push(
      "本人查验仅有：" +
        (checks.join("、") || "无") +
        "。推断、别人报验都不算本人验过。"
    );
    const hits = results.filter(
      (r) => r.alignment === "wolf" && alive.includes(r.targetId)
    );
    if (hits.length && task === "speak")
      parts.push(
        "你有在场查杀。比较亮身份争票和藏身份用公开证据施压的收益，考虑藏到下一轮是否来得及。"
      );
  }

  const known = new Map(p.goodRead?.facts.map((f) => [f.id, f.side]));
  if (p.player.role === "seer")
    for (const r of results) known.set(r.targetId, r.alignment);
  if (alive.length <= 5) {
    if (p.winRule === "city")
      parts.push("屠城要所有好人出局才算狼胜，人数相等仍可能继续。");
    if (p.winRule === "edge")
      parts.push("屠边局仍在继续，至少一名村民、一名神职和一名狼人还活着。");
    if (p.task.allowAbstain)
      parts.push(
        "弃票不会直接跳过白天，其他人的有效票仍可放逐。比较投票、弃票和可能的平票结果。"
      );
  }
  const possible = alive.filter(
    (id) => id !== self && known.get(id) !== "good"
  );
  if (
    possible.length === 1 &&
    alive.includes(self) &&
    ["day", "tie"].includes(p.stage)
  )
    parts.push(
      `对局仍在继续，至少一狼存活。按本人确证排除后仅${seat(
        possible[0]
      )}可能为狼；排除结论与实际查验分开。请核对合法目标，决定如何行动。`
    );
  if ((p.winRule ?? "parity") === "parity" && alive.length === 3)
    parts.push(
      "人数优势规则下三人残局必为一狼两好，误放好人可能让狼人立即获胜，弃票可能让一票决定放逐。"
    );
  return parts.join("");
}

const numerals = [
  "零",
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
const value = (n: string) =>
  n === "两" ? 2 : /^\d+$/.test(n) ? Number(n) : numerals.indexOf(n);
const number = /(?:1[0-2]|\d|十[一二]?|[一二两三四五六七八九零])/u.source;
const count = new RegExp(
  `(?:场上|在场|现在|目前|存活|还剩|剩下|只剩|剩余|还活着)(?:场上|存活|还剩|还活着|一共|只有|只剩|还有|就|的|着|下)*(${number})(?:个)?人(?!局|里|中|有|能|可|会|说|投|没|未)`,
  "u"
);
const sides = new RegExp(
  `(${number})(?:个|名)?(好人?|狼人?)[、,和加+]?(${number})(?:个|名)?(好人?|狼人?)`,
  "u"
);
const composition = new RegExp(
  `^(?:现在|场上|当前|还剩|剩余|剩下|剩|是|只剩|今天|今晚|目前|在场|存活)+(${number})狼(?:人)?[、和]?(${number})神(?:职)?[、和]?(${number})(?:村)?民`,
  "u"
);
// Public bounds only. Never reject a claim because it disagrees with a hidden role.
function impossibleCounts(
  p: Packet,
  alive: number,
  wolves: number,
  good: number
) {
  const { min, max } = publicWolfRange(p, alive);
  return wolves + good !== alive || wolves < min || wolves > max;
}
const seatGroup =
  /(?:1[0-2]|[1-9])号(?:(?:、|和|跟|与|及)?(?:1[0-2]|[1-9])号)*/u.source;
const report = new RegExp(
  `(?:^|[,：:—])(?:我(?:是预言家,?)?)?(?:第[一二三四五六七八九十0-9]+夜|首夜|昨晚|昨夜|今晚|这轮)?(?:我)?(?:已)?(?:查验|验)(?:过了?|了|出|到)?(${seatGroup})(?:玩家)?,?(?:都|皆|全)?(?:是|为|的)?(好人|金水|狼人?|查杀|双好)?`,
  "gu"
);
const reverse = new RegExp(
  `(?<![0-9])(${seatGroup})(?:玩家)?(?:(?:都|全)?(?:是)?我(?:都|全)?(?:查验|验)(?:过|了|到|出)|皆验)(?:的|了|是|双)*(好人|金水|狼人?|查杀|好)?`,
  "gu"
);

function falseInspection(p: Packet, clause: string) {
  const checks = p.cognition?.ownResults;
  // An old archive with no inspection index cannot establish a contradiction.
  if (!checks?.length) return false;
  for (const r of spokenReports(clause, p.roster))
    if (checks.find((c) => c.targetId === r.targetId)?.alignment !== r.claimed)
      return true;
  for (const re of [report, reverse]) {
    for (const m of clause.matchAll(re)) {
      if (
        !m[2] &&
        (!/验[过了到出]/u.test(m[0]) ||
          /^的(?:说法|发言|逻辑)/.test(clause.slice(m.index! + m[0].length)))
      )
        continue;
      for (const target of m[1].matchAll(/(\d+)号/g)) {
        const row = checks.find((r) => r.targetId === "p" + target[1]);
        const night = m[0].match(
          /第([一二三四五六七八九十0-9]+)夜|首夜|昨晚|昨夜/
        );
        if (night && p.stage === "day") {
          const round = night[1]
            ? value(night[1])
            : night[0] === "首夜"
            ? 1
            : p.round;
          // A missing event in a compressed or older packet proves nothing.
          const event = p.memory.find(
            (e) =>
              e.type === "inspect" &&
              e.round === round &&
              e.playerId === p.player.id
          );
          const id = (event?.data as { targetId?: string } | undefined)
            ?.targetId;
          if (id && id !== "p" + target[1]) return true;
        }
        if (
          !row ||
          (m[2] && row.alignment !== (/狼|查杀/.test(m[2]) ? "wolf" : "good"))
        )
          return true;
      }
    }
  }
  return false;
}

function statements(text: string) {
  return (
    text
      .normalize("NFKC")
      .replace(/[\s*]/gu, "")
      .replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|'[^']*'|『[^』]*』/gu, "…")
      .match(/[^。!？?;]+[。!？?;]?/gu) ?? []
  );
}

// A bluff affects public text only. Never derive true roles from an accusation,
// and never turn a vote, abstention or potion choice into a validation failure.
export function factIssue(p: Packet, a: Action): RuleId | undefined {
  const seer = p.player.role === "seer";
  const alive = p.roster.filter((r) => r.alive).length;
  const speech = a.type === "speak" || a.type === "lastWords";
  const bluff =
    typeof a.strategySummary === "string" &&
    /^佯报[:：].+/.test(a.strategySummary.trim());
  if (speech && typeof a.text === "string" && /^佯报[:：]/.test(a.text.trim()))
    return "98";
  const fields: [string | undefined, boolean][] = [
    [speech ? a.text : undefined, true],
    [a.strategySummary, false],
    [a.assessment?.intent, false],
  ];
  for (const group of [a.assessment?.trusted, a.assessment?.suspects])
    if (Array.isArray(group))
      for (const item of group) fields.push([item?.reason, false]);
  for (const [text, publicLine] of fields) {
    if (typeof text !== "string" || !text) continue;
    for (const sentence of statements(text)) {
      if (
        !publicLine &&
        a.type === "potion" &&
        p.task.potions?.antidote &&
        !/假设|如果|要是|假如|(?:不能|不可|无法|没法|不再|不可能).{0,4}自救/.test(
          sentence
        ) &&
        (/(?:以后|之后|明晚|下夜|下晚|下个夜晚|下一轮|下轮|留着|留药|留解药).{0,6}(?:可以|还能|用来|再|能)?自救/.test(
          sentence
        ) ||
          ((!p.task.potions.canSave || p.task.potions.victim !== p.player.id) &&
            /解药(?:尚可|还能|仍能)自救/.test(sentence)))
      )
        return "36";
      if (
        /如果|假设|假如|要是|万一|倘若|若|假定|推演|明早|天亮后|届时|说过|原话|转述|声称|(?:他|她|你|有人|\d号(?:玩家)?)(?:刚才)?(?:说|报|称)|明天|下一轮|下轮|下次|计划|准备|打算|假装|假报|佯报|谎报|冒充|并非|并不|不代表|不等于|不可能/.test(
          sentence
        )
      )
        continue;
      if (
        /排除(?:了)?(?:狼人?|狼队)空刀这种(?:最)?基本的可能/.test(sentence) &&
        !/反驳|错误|不成立/.test(sentence)
      )
        return "99";
      const demand = sentence.match(
        /^(\d+)号,?你(?:还)?(?:愣着干嘛|愣什么|怎么不回答|怎么还不说话)/
      );
      if (publicLine && demand && p.turn?.spoken.includes("p" + demand[1]))
        return "03";
      if (sentence.endsWith("?")) continue;
      if (seer && (!publicLine || !bluff) && falseInspection(p, sentence))
        return "98";
      if (
        !publicLine &&
        !["speak", "vote", "potion", "lastWords"].includes(a.type)
      )
        continue;
      for (const clause of sentence.split(/[,：:]/)) {
        if (
          /^(?:昨夜|昨晚|今晚)?(?:狼队|狼人?|狼方)(?:可能|或许|也许|可以选择|选择了?|能选择|允许)(?:空刀|不出刀|不刀人)[。!;]?$/.test(
            clause
          )
        )
          return "99";
        if (
          /昨天|昨日|上轮|曾经|开局|原来|假设|也许|可能|不是|不对|错误|算错|不成立|别说|没说|并没有|反驳|为何|怎么会/.test(
            clause
          )
        )
          continue;
        if (
          /^(?:本局|这局|六人局|昨晚|昨夜|今晚|规则允许)*(?:狼队|狼人?|狼方)(?:是|本来)?(?:能|可以|允许|选择了?|能选择|可以选择|能直接|可以直接|也能|也可以|有权)?(?:空刀|不出刀)(?:了|的|啊)?[。!;]?$/.test(
            clause
          )
        )
          return "99";
        const night =
          p.stage === "night" &&
          ["potion", "inspect", "guard", "wolfDiscuss", "wolfVote"].includes(
            a.type
          );
        if (
          (!night && !["day", "tie"].includes(p.stage)) ||
          a.type === "lastWords"
        )
          continue;
        if (
          /^(?:要是|若|假如)|之后|到时候|变成|就会|就剩|死后|走后|出局后|再走|再死/.test(
            clause
          )
        )
          continue;
        if (
          !publicLine &&
          /^(?:现在|目前|场上|在场|活人|存活的玩家|已|中|里)*(?:没有狼了|已无狼坑|已经没狼了|狼全死了)[。!;]?$/.test(
            clause
          )
        )
          return "97";
        const n = count.exec(clause);
        if (n && value(n[1]) !== alive) return "97";
        const triple = composition.exec(clause);
        if (
          triple &&
          impossibleCounts(
            p,
            alive,
            value(triple[1]),
            value(triple[2]) + value(triple[3])
          )
        )
          return "97";
        const split = sides.exec(clause);
        if (
          split &&
          split[2][0] !== split[4][0] &&
          /^(?:现在|场上|当前|还剩|剩余|剩下|剩|是|只剩|今天|今晚|目前|在场|就|存活)*$/.test(
            clause.slice(0, split.index)
          ) &&
          impossibleCounts(
            p,
            alive,
            value(split[split[2][0] === "狼" ? 1 : 3]),
            value(split[split[2][0] === "狼" ? 3 : 1])
          )
        )
          return "97";
        if (a.type !== "speak" || !publicLine) continue;
        const me = Number(p.player.id.slice(1));
        const self = clause.match(
          /^(?:我是|我就是|我自己是)(\d+)号(?=玩家|[。!;]|$)/
        );
        const alias = clause.match(/(?:把|将|拿)(\d+)号我(?:踩|推|投)/);
        const wait = clause.match(
          /^(?:我)?(?:还|先|再|想|打算)*(?:听听|听|等)(\d+)号(?:玩家)?(?:怎么说|发言|开口|回答|回应)/
        );
        if (
          (self && Number(self[1]) !== me) ||
          (alias && Number(alias[1]) !== me) ||
          (wait && Number(wait[1]) === me)
        )
          return "96";
        if (
          p.turn?.last &&
          (wait ||
            /^(?:我)?(?:先|再)?等(?:他|她|你|\d+号)(?:答|解释|回应|开口|表态).{0,12}再(?:说|投|定|决定)/.test(
              clause
            ))
        )
          return "07";
        if (wait && p.turn?.spoken.includes("p" + wait[1])) return "03";
      }
    }
  }
}

// Private audit note only. Never rewrite a valid decision to change its style.
export function speechFeedback(p: Packet, a: Action, length: string) {
  if (!a.text || (a.type !== "speak" && a.type !== "lastWords")) return;
  const limit = length === "brief" ? 120 : length === "detailed" ? 380 : 300;
  if (Array.from(a.text.replace(/[＊*\s]/gu, "")).length > limit)
    return "发言明显过长。保留立场和关键证据，删掉重复铺垫，用几句完整口语说完。";
  const words = a.text
    .replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu, "")
    .match(/\b[a-z]{6,}\b/g);
  if (
    words?.some((w) => !p.roster.some((r) => r.name?.toLowerCase().includes(w)))
  )
    return "发言夹杂外语。保留原有立场和语气，改用自然中文口语。";
}
