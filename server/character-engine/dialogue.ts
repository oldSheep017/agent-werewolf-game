import type { Packet } from "../engine";
import type { Mood } from "../../shared/emotion";
import { deliveryBrief, voice } from "./voices";
import { exchangeBrief } from "./exchange";
import { trustedSoul } from "../souls";

const delivery: Partial<Record<Mood, string>> = {
  警觉: "听到含糊的词，抓住那个词问清楚。",
  恼火: "开头可以冲一点，立刻落到让你不服的那件事上。",
  委屈: "说清哪句话被人听岔了，别反复喊冤。",
  失落: "语气可以低下来，把还在意的事说完就停。",
  紧张: "可以顿一下，或把刚说得太满的话收窄一点。",
  释然: "松口气，点出什么让你想通了。",
  得意: "可以轻轻打趣一句，只调侃局内说法，别攻击人。",
  笃定: "说得干脆，讲完关键依据就收住。",
};

function normalize(text: string) {
  return text.replace(/\d+\s*号(?:玩家)?/g, "某号").replace(/[\s\p{P}*]/gu, "");
}

// Compare character trigrams after normalizing seat references. Short answers and
// direct votes provide too little material for fuzzy matching.
export function similarSpeech(left: string, right: string) {
  const a = normalize(left),
    b = normalize(right);
  if (Math.min(a.length, b.length) < 12) return false;
  const grams = (text: string) =>
    new Set(
      Array.from({ length: text.length - 2 }, (_, i) => text.slice(i, i + 3))
    );
  const x = grams(a),
    y = grams(b);
  let overlap = 0;
  for (const part of x) if (y.has(part)) overlap++;
  return (2 * overlap) / (x.size + y.size) >= 0.78;
}

// Compare public lines locally. Only fixed instructions and numeric event references
// reach the system prompt, never the players' original words.
export function dialogueBrief(p: Packet): string {
  const kind = p.task.type;
  if (kind === "wolfDiscuss") {
    const prior = p.memory.some(
      (e) =>
        e.type === "wolfDiscuss" &&
        e.round === p.round &&
        e.playerId !== p.player.id
    );
    const opening = p.round === 1
      ? "首夜还没有公开发言和票型，不要编造谁话多、沉默、带票或跳过身份。没线索可以直说盲刀。"
      : "";
    return opening + "先核对 teammates。刀自己或同伴属于自刀，若提议自刀，说明收益和代价，不能指望必被救下，出局者次日不能配合发言。私聊尽量两三句，点明首选刀口和自己的分工。" + (prior
      ? "私聊接话：先对队友刚提的办法表态，只补分工、风险或改法，别把整套计划从头念一遍。约定和刀口仍要明确。"
      : "私聊开场：像跟熟人商量，直接提办法，留一个最担心的风险给同伴接话。");
  }
  if (kind !== "speak" && kind !== "lastWords") return "";
  const lines = p.memory.filter(
    (e) => e.type === "speech" && e.audience === "public" && e.playerId
  );
  const recent = lines.slice(-6);
  const own = lines.filter((e) => e.playerId === p.player.id).slice(-3);
  const current = lines.filter(
    (e) => e.round === p.round && e.playerId !== p.player.id
  );
  const asked = current
    .slice()
    .reverse()
    .find((e) =>
      p.coordination?.questions?.some(
        (q) =>
          q.eventId === e.id &&
          q.to === p.player.id &&
          q.nextSpeech === undefined
      )
    );
  const last = current
    .filter((e) => {
      if (!p.turn) return true;
      const segment = (e.data as { sheriff?: boolean })?.sheriff
        ? "警上"
        : e.stage === "tie"
        ? "平票PK"
        : "白天";
      return segment === p.turn.phase && e.playerId === p.turn.spoken.at(-1);
    })
    .at(-1);
  const cue =
    kind === "lastWords"
      ? "遗言只剩这一次。可以有不甘、认错或一句叮嘱，留下别人能查的细节，别再向人索要当场回复。"
      : asked
      ? `有人点名问你，回看 memory 中事件 ${asked.id}，先接住问题再讲自己的看法。若原文有删节，不要猜缺的部分。`
      : last
      ? `回看 memory 中事件 ${last.id}，有值得接的话就直接对那人说，挑一个词、一个推断或一处遗漏，补上自己的新判断。没分歧别硬抬杠。`
      : "眼下没有可接的本段公开发言。从已知的事或你想确认的问题开口，别假装有人刚表过态。";
  const exchange = exchangeBrief(p);
  const hints = [
    "【桌边对白】" +
      (exchange && (!asked || asked.id !== p.exchange?.eventId)
        ? exchange
        : cue + exchange),
    deliveryBrief(p),
    ...(p.teammates
      ? ["公开 text 从你伪装的身份出发，只写桌上能说出口的话。狼队视角的复盘、同伴名单、昨夜实际选刀和分工留在私密字段。发出前删掉跳出伪装点评自己刀法的句子。"]
      : []),
    ...(recent.length
      ? ["只接一个关键争点，核对原话的主语和先后。报狼叫查杀，报好人叫金水。不编造发言轮次或夜里具体时刻。"]
      : []),
    ...(kind === "speak" && (p.player.role === "witch" || recent.some(e => /救|刀口|挨刀|挡刀|平安夜/.test(e.text)))
      ? [
          "先核对夜间时序。预言家只能查验阵营，不能救人或挡刀。女巫用药发生在天亮发言之前，不能因今天的话决定昨夜救谁。普通被袭者不会收到挨刀通知。听见有人说自己被救，先分清他声称的信息来源和猜测。别照搬别人的规则错误，也不用背规则。",
          ...(p.size === 6 ? ["六人局没有守卫，女巫只有首夜可以自救。"] : []),
        ]
      : []),
    "让人从你在意什么、怎么追问听出性格。长短句交替，偶尔停顿、改口或打趣，合适才用。用标点传达语气，别写动作、音效或括号旁白。说到点上就停，不必逐人点评或在末尾总结。",
  ];
  if (
    kind === "speak" &&
    last &&
    !asked &&
    (!exchange || p.exchange?.kind === "witness")
  ) {
    const claim = p.cognition?.declarations.find((d) => d.eventId === last.id);
    const report = p.cognition?.reports.some((r) => r.eventId === last.id);
    if (report)
      hints.push(
        "上一位刚报验，先核对对象和此前说法，再说你是否采信及理由，别把报验当定论。"
      );
    else if (claim?.kind === "vote")
      hints.push(
        "上一位刚给出票口，检验支撑这一票的理由，明确你赞同哪一点或缺哪条依据。"
      );
    else if (claim?.kind === "role")
      hints.push(
        "上一位刚表明身份，核对其此前公开行为，先回应这次表态的可信度。"
      );
    else if (/[?？]/u.test(last.text))
      hints.push("先分清上一位在问谁。问到自己就给具体答复，别替他人作答。");
  }
  if (kind === "speak" && p.turn?.last)
    hints.push(
      "本段最后发言，直接给出当前选择和保留意见，别把判断推给下一位。"
    );
  if (own.length >= 2 && similarSpeech(own.at(-1)!.text, own.at(-2)!.text))
    hints.push(
      "你连续两次发言高度相似。这次只谈上次之后变化的一个细节，没新依据就简短说明不确定之处。"
    );
  const seen = new Set<string>();
  const repeated = [...new Set([...recent, ...own])].some((e) => {
    const s = normalize(e.text);
    if (s.length < 6) return false;
    const edges = ["开" + s.slice(0, 6), "收" + s.slice(-6)];
    const hit = edges.some((edge) => seen.has(edge));
    edges.forEach((edge) => seen.add(edge));
    return hit;
  });
  if (repeated)
    hints.push(
      "桌上已有雷同的开头或收尾，换个切入点，别只替换人名和座号。身份、查验和明确票口仍要说准。"
    );
  if (own.length)
    hints.push(
      "对照自己上次的发言，立场没变就讲新增的理由或仍卡住的细节，有变化就说哪件事让你改了主意。"
    );
  const quote = normalize(p.player.quote ?? "");
  if (quote && own.some((e) => normalize(e.text).includes(quote)))
    hints.push("最近已经说过自己的口头禅，这次略过。");
  if (p.emotion && p.emotion.intensity >= 35 && delivery[p.emotion.mood])
    hints.push(delivery[p.emotion.mood]!);
  if (kind === "speak") {
    const perspective = recent.slice().reverse().find(e =>
      e.playerId !== p.player.id && /作为狼人|我们(?:狼队|狼人)?(?:昨晚|今晚)?刀的|我们狼人队/u.test(e.text)
    );
    if (perspective)
      hints.push(`事件 ${perspective.id} 有第一人称狼队措辞。对照原文判断是否为引述、否认、假设或本人自述。若本人又自称好人，可追问他凭什么知道实际刀口。措辞本身不能证实身份，不要把句子先后当成行动时间。`);
    const conflict = recent.slice().reverse().find(e =>
      e.playerId !== p.player.id && /预言家[^。！？；]{0,10}(?:挡刀|救人|救了|出刀)/u.test(e.text)
    );
    if (conflict)
      hints.push(`事件 ${conflict.id} 涉及预言家能力。如果要接这句话，先指出预言家只能验人，不能用技能救人、挡刀或杀人。分清比喻、转述和本人观点，别把反问的前提当事实。`);
    if (recent.some(e => /猎人|猎枪/.test(e.text)))
      hints.push(p.absent.includes("猎人")
        ? "本局没有猎人，注意核对有关猎人的说法。"
        : "猎人不能查验或救人，不要要求猎人报验人名单。核对对方是明说身份，还是只用枪打比方。");
    if (p.round > 1)
      hints.push("提及出局、放逐和站边前，按 roster 核对存活状态，再对照公开记录核对谁支持谁。被查杀不等于被放逐。");
    if (p.player.role === "hunter")
      hints.push("决定不亮身份时，整段用普通村民视角说话，不提自己的枪、子弹或开枪计划，包括收尾的玩笑。");
  }
  return hints.join("");
}

// Offline demonstrations have no language model. Keep the same target and vary
// the way each original character probes it. Custom personalities use their style.
export function demoProbe(p: Packet, who: string) {
  const version = p.player.soulVersion;
  const persona = version && trustedSoul(version) ? version.split("-")[0] : "";
  const probes: Record<string, string[]> = {
    sean: [
      `我想核对一件事。${who}，哪条线索是你自己能确认的？`,
      `${who}，先去掉别人转述的部分。剩下哪一点让你最有把握？`,
    ],
    lindsay: [
      `${who}，给句痛快话。你最想出谁？`,
      `我就盯${who}。敢不敢先说你最不信谁，再说为什么？`,
    ],
    hugh: [
      `劳驾，${who}，你最信的那句话，最早是谁说的呀？`,
      `${who}，要是只许转述一句话，你愿意替谁担保？`,
    ],
    luke: [
      `${who}，跟俺交个底。你最想替谁说句公道话？`,
      `俺想听听${who}的。要是今天只能护一个，你护谁？`,
    ],
    wendy: [
      `${who}，慢慢说。谁的难处，是你最能体谅的？`,
      `我愿意再听听${who}的。你最信的那个人，哪一点让你放心？`,
    ],
    joey: [
      `${who}，我想听听你的判断：谁最可能改票？`,
      `${who}，要是只能挑一个，你挑谁？又为什么？`,
    ],
    jessie: [
      `${who}，报个方向。先说最怀疑谁，再给一个理由。`,
      `${who}，说说你自己的判断。哪件事能让你改主意？`,
    ],
    susan: [
      `${who}，亲爱的，你最希望谁把话再说得确切一点？`,
      `我只好奇一件事，${who}。谁的话你愿意原封不动地信？`,
    ],
    gavin: [
      `${who}。最早起疑，是什么时候？`,
      `${who}，从天亮到现在，谁让你改了看法？`,
    ],
    tracy: [
      `嘿，${who}，假如咱们一开始就猜反了，最该重新看谁呀？`,
      `${who}，换你当狼，你最怕谁再多问一句？`,
    ],
    allen: [
      `${who}，劳烦先帮我划掉一个人。谁最不像狼？`,
      `请等一下，${who}。你最有把握排除谁，凭哪一条？`,
    ],
    bella: [
      `${who}，你最想听谁把话讲完呀？`,
      `我想问问${who}。谁的故事里好像少了一小段？`,
    ],
  };
  const choices =
    probes[persona] ??
    (/温和|耐心/.test(p.player.style)
      ? probes.bella
      : /直接|积极/.test(p.player.style)
      ? probes.lindsay
      : probes.sean);
  const previous = p.memory
    .filter(
      (e) =>
        e.audience === "public" &&
        e.playerId === p.player.id &&
        e.type === "speech"
    )
    .at(-1);
  return (
    choices.find(
      (line) => normalize(line) !== normalize(previous?.text ?? "")
    ) ?? choices[0]
  );
}

export function demoAnswer(
  question: string,
  from: string,
  who: string,
  p: Packet
) {
  const v = voice(p);
  if (v) {
    if (/谁.*改票|最可能改/.test(question))
      return `回${from}，要猜我就猜${who}。我赌的是他可能改票，可没说他已经改了。`;
    if (/不信谁|最怀疑|怀疑谁|最可疑/.test(question))
      return `回${from}，我先盯${who}。${v.close}`;
    if (/改主意|改判/.test(question))
      return `回${from}，要是揭票能对上先前的承诺，我会把怀疑往回收。${v.close}`;
    if (/信谁|最信任|最放心|保谁|保一个|最信的|最想替|最不像狼/.test(question))
      return `回${from}，我还不敢保人。${v.push}要我替${who}打包票，还缺能核实的依据。`;
    if (/投谁|怎么投|票给谁|想出谁|怀疑谁|最不信/.test(question))
      return `回${from}，我偏向投${who}。这票还没落。${v.close}`;
    return `回${from}，${v.push}我想先核对${who}的说法。${v.close}`;
  }
  if (/信谁|最信任|最放心|保谁|保一个/.test(question))
    return `${from}，你问我信谁？我还真不敢保人。尤其是${who}，我想听听他最信谁，再看他们俩说得对不对得上。`;
  if (/投谁|怎么投|票给谁|想出谁/.test(question))
    return `要我现在选？${from}，我偏向投${who}。不过他要是能把怀疑谁、为什么怀疑讲明白，我还会再想想。`;
  return `${from}，我心里打问号的是${who}。说他一定是狼？那我不敢。得看看他最后那票跟嘴上说的一不一样。`;
}
