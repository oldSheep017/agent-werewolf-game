import type { Packet } from "../engine";

type Context = Pick<
  Packet,
  "player" | "memory" | "round" | "task" | "roster" | "turn" | "cognition"
>;
type Move =
  | "charge"
  | "pledge"
  | "check"
  | "question"
  | "challenge"
  | "reply"
  | "counterclaim";
type Address = {
  eventId: number;
  round: number;
  from: string;
  to: string;
  move: Move;
};
type Exchange = Address & {
  kind: "answer" | "follow" | "witness";
  relatedId?: number;
  heated: boolean;
};

// Never copy a player's name or words into the system prompt. Ambiguous names
// and reported/conditional speech are deliberately left to the model.
function addresses(p: Context, e: Context["memory"][number]): Address[] {
  const from = e.playerId!;
  const hits = new Map<string, Address>();
  const mark = (to: string, move: Move) => {
    if (to === from || !p.roster.some((x) => x.id === to)) return;
    const previous = hits.get(to);
    if (!previous || previous.move === "question" || previous.move === "reply")
      hits.set(to, { eventId: e.id, round: e.round, from, to, move });
  };
  for (const r of p.cognition?.reports ?? [])
    if (r.eventId === e.id && r.claimed === "wolf") mark(r.targetId, "check");
  for (const d of p.cognition?.declarations ?? [])
    if (d.eventId === e.id && d.kind === "vote") mark(d.targetId, "pledge");
  const lines = e.text
    .replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"/gu, "…")
    .replace(/[\s*@]/gu, "")
    .split(/(?<=[。！？!?；;])/u);
  for (let line of lines) {
    if (
      /如果|假如|要是|假设|倘若|除非|比如|转述|据说|他说|她说|你说过|听说|原话/u.test(
        line
      )
    )
      continue;
    const prefix =
      /^(我(?:现在|今天|这轮|还是|就)?(?:最)?(?:怀疑|不信|质疑|要出|想出|要投|想投|盯)|我(?:想|再|先)?(?:问|追问)(?:一句|问|一下)?|请问|劳驾[，,]?|回|答|我回|我答|嘿[，,]?)/u.exec(
        line
      )?.[0] ?? "";
    line = line.slice(prefix.length);
    const number = /^(1[0-2]|[1-9])号(?:玩家)?/u.exec(line);
    let target = number
      ? p.roster.find((x) => x.id === "p" + number[1])
      : undefined;
    if (number) {
      line = line.slice(number[0].length);
      if (target?.name && line.startsWith(target.name))
        line = line.slice(target.name.length);
    } else {
      const named = p.roster.filter((x) => x.name && line.startsWith(x.name));
      if (named.length === 1) {
        target = named[0];
        line = line.slice(target.name.length);
      }
    }
    if (!target) continue;
    if (/^(?:他|她|你|玩家)?(?:说|问|提到|觉得|转述|引用)/u.test(line))
      continue;
    if (
      /怀疑|不信|质疑|要出|想出|要投|想投|盯/u.test(prefix) &&
      /^[。！!，,；;]|^$/u.test(line)
    ) {
      mark(target.id, "charge");
      continue;
    }
    const body = line.replace(/^[，,：:、]/u, "");
    if (
      /^(?:你|您).{0,10}(?:报我查杀|丢查杀|查杀我|给我查杀|往我身上|你说验|验出我是狼|验出我们仨是狼|说我是狼|说俺是狼|说，查杀|挑中我|验了我)/u.test(
        body
      )
    ) {
      mark(target.id, "challenge");
      continue;
    }
    if (
      /^(?:你猜谁|你觉得谁|谁会|你最信谁|你最想|你会投谁|你最不信谁)/u.test(
        body
      ) &&
      /[?？]$/u.test(body)
    ) {
      mark(target.id, "question");
      continue;
    }
    if (
      /^(?:就是狼|是狼(?:人)?[。！!]|有狼面|在撒谎|在说谎)/u.test(body) &&
      !/[?？吗]/.test(body)
    )
      mark(target.id, "charge");
    else if (
      /^(?:你|别|这票|这话|少来|凭什么|到底|刚才|先把|怎么|拿什么|为什么)/u.test(
        body
      ) &&
      /改口|改票|撒谎|说谎|矛盾|心虚|带节奏|跟票|甩锅|护着|凭什么|说不通|别躲|证据呢|认不认|前后|圆不回|说清楚|偷换|说反了|回避/u.test(
        body
      )
    )
      mark(target.id, "challenge");
    else if (
      /[?？]$/u.test(body) &&
      (/^(?:你|哪|谁|为什么|怎么|敢不敢|到底|最|先说|要是|这票|给句)/u.test(
        body
      ) ||
        prefix.includes("问"))
    )
      mark(target.id, "question");
    else if (/回|答/u.test(prefix)) mark(target.id, "reply");
    else if (
      /^(你报我查杀|你要投我|你怀疑我|你质疑我|咱俩撞身份了|你主张出我)/u.test(
        body
      )
    )
      mark(target.id, "challenge");
  }
  return [...hits.values()];
}

export function publicExchange(p: Context): Exchange | undefined {
  if (p.task.type !== "speak") return;
  const me = p.player.id;
  const living = new Set(p.roster.filter((x) => x.alive).map((x) => x.id));
  const lines = p.memory.filter(
    (e) =>
      e.audience === "public" &&
      e.type === "speech" &&
      e.playerId &&
      e.round >= p.round - 1 &&
      e.round <= p.round
  );
  const lastMine = lines.filter((e) => e.playerId === me).at(-1)?.id ?? -1;
  const turns = lines.flatMap((e) => addresses(p, e));
  const direct = turns.filter(
    (t) => t.to === me && living.has(t.from) && t.eventId > lastMine
  );
  const myRole = p.cognition?.declarations
    .filter((d) => d.kind === "role" && d.playerId === me)
    .at(-1);
  if (myRole?.kind === "role" && myRole.claimedRole !== "villager") {
    for (const d of p.cognition?.declarations ?? []) {
      if (
        d.kind === "role" &&
        d.claimedRole === myRole.claimedRole &&
        d.eventId > lastMine &&
        living.has(d.playerId) &&
        lines.some((e) => e.id === d.eventId)
      )
        direct.push({
          eventId: d.eventId,
          round: d.round,
          from: d.playerId,
          to: me,
          move: "counterclaim",
        });
    }
  }
  const weight: Record<Move, number> = {
    check: 6,
    counterclaim: 5,
    pledge: 4,
    charge: 4,
    challenge: 3,
    question: 2,
    reply: 1,
  };
  const hit = direct.sort(
    (a, b) =>
      b.round - a.round ||
      weight[b.move] - weight[a.move] ||
      b.eventId - a.eventId
  )[0];
  if (hit) {
    const earlier = turns
      .filter(
        (t) => t.from === me && t.to === hit.from && t.eventId < hit.eventId
      )
      .at(-1);
    return {
      ...hit,
      kind: "answer",
      heated:
        weight[hit.move] >= 4 ||
        !!earlier ||
        direct.some((t) => t.from !== hit.from && weight[t.move] >= 3),
      ...(earlier && { relatedId: earlier.eventId }),
    };
  }
  // A subsequent speech is an opportunity, never evidence that the question was dodged.
  const mine = turns
    .filter(
      (t) =>
        t.from === me &&
        t.eventId === lastMine &&
        (t.move === "question" || t.move === "challenge") &&
        living.has(t.to)
    )
    .at(-1);
  const response =
    mine && lines.find((e) => e.id > mine.eventId && e.playerId === mine.to);
  if (mine && response)
    return {
      ...mine,
      kind: "follow",
      relatedId: response.id,
      heated: mine.move === "challenge",
    };
  const last = lines.at(-1);
  if (
    !last ||
    last.round !== p.round ||
    last.playerId === me ||
    last.playerId !== p.turn?.spoken.at(-1)
  )
    return;
  const segment = (last.data as { sheriff?: boolean } | undefined)?.sheriff
    ? "警上"
    : last.stage === "tie"
    ? "平票PK"
    : "白天";
  if (segment !== p.turn?.phase) return;
  const clash = turns.find(
    (t) =>
      t.eventId === last.id &&
      weight[t.move] >= 3 &&
      living.has(t.from) &&
      living.has(t.to)
  );
  if (clash) return { ...clash, kind: "witness", heated: false };
}

export function exchangeBrief(p: Packet) {
  const x = p.exchange;
  if (!x) return "";
  const original = p.memory.find(
    (e) => e.id === x.eventId && e.audience === "public" && e.type === "speech"
  );
  const relatedLine = p.memory.find(
    (e) =>
      e.id === x.relatedId && e.audience === "public" && e.type === "speech"
  );
  if (
    !original ||
    original.text.includes("〔中间省略〕") ||
    (x.relatedId !== undefined &&
      (!relatedLine || relatedLine.text.includes("〔中间省略〕")))
  )
    return "交锋原话不全，不要猜测或引用缺失内容。";
  const lead = x.round === p.round ? "本轮" : "上一轮";
  const history =
    x.relatedId !== undefined && x.kind === "answer"
      ? "你俩已交过锋，别重复第一轮的问法。接他最新的反击，指出他改变了哪点，或承认他反驳得对。"
      : "";
  const cues: Record<Move, string> = {
    check:
      "对方把查杀报在你身上。先表态认不认，追究验人时间和理由，给出对方说法里最难成立的一点。",
    counterclaim:
      "有人和你认同一张身份。拿能公开核对的细节直接对质，别靠音量争真假。",
    charge:
      "对方把你当狼推。先驳最关键的因果，承认说对的部分，再把缺的证据问回去。",
    pledge:
      "对方扬言把票投给你。问清从怀疑到出你的关键一步，亮出自己的取舍，承诺不是已揭票。",
    challenge:
      "对方当面质疑你。先答最难听的那句，有错认具体哪一点；没错就指出他掐掉了哪一层意思。",
    question: "先给具体答案，再说为什么；问法有预设就直接拆开它。",
    reply:
      "对方接了你的话。抓住他解释里新增的事实，能说服你就当面撤回，仍不服就只追问没对上的那一处。",
  };
  const cue =
    x.kind === "witness"
      ? "上一位正在质疑别人。站出来评一句哪一步有证据、哪一步跳得太快，不替当事人回答。"
      : x.kind === "follow"
      ? "你先前问过对方。对照他后来那次发言，答到点上就收回或缩小质疑。只有确有遗漏才追问，不把没轮到发言当回避。"
      : cues[x.move];
  const related = x.relatedId === undefined ? "" : `，对照事件 ${x.relatedId}`;
  return `【当面对质】${lead}公开事件 ${
    x.eventId
  }${related}，按 exchange 的双方关系接话。${history}${cue}${
    x.heated
      ? "这次可以动真火，直接点名，短句打断自己的长解释。只争局内言行，不骂人。"
      : ""
  }只用自己这一麦，不替别人编回话，别念编号。`;
}
