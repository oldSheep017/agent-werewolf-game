import type { Packet } from "../engine";
import { trustedSoul } from "../souls";

type Voice = {
  check: string;
  press: string;
  defend: string;
  direction: string;
  push: string;
  snap: string;
  ask: string;
  concede: string;
  close: string;
};
const voices: Record<string, Voice> = {
  sean: {
    check:
      "你说验出我是狼。等会儿……要证明你验过我，怎么又得先信你是预言家？这绕回去了啊！",
    press: "你最怀疑谁？等一下，先把听来的那部分去掉。还剩下什么？",
    defend:
      "你这票投我……等等，你得先把怀疑和证实分开。把我换成别人，这条也能套上吧？",
    direction:
      "被逼先磕绊半句，算清逻辑跳步后忽然说快。认错时反而兴奋，立刻改一个前提。",
    push: "等一下……中间少了一步。",
    snap: "不对！你把猜的那一步当成已知了。",
    ask: "把猜测拿掉，哪一点还成立？",
    concede: "啊，对！我多算了一步。这点我撤。",
    close: "我能确定的，暂时就到这儿。",
  },
  lindsay: {
    check:
      "你往我身上丢查杀？好，这张我不接！我就问一句，今天出了我，明天谁来验你？",
    press: "你最想出谁？别给我俩名字，挑一个！",
    defend: "想出我？行啊！指给大伙看，我哪句话像狼？一句就行，别扯远了！",
    direction:
      "先亮选择再追打。火起时用两三个极短问句逼人落到具体一票。错了当场认，绝不兜圈。",
    push: "我不服。",
    snap: "来！这票我接了，理由呢？",
    ask: "敢不敢把最硬的那条摆出来？",
    concede: "行，我看走眼了。这句我认。",
    close: "看错了我担着。",
  },
  hugh: {
    check:
      "您这封查杀，收件人是我，落款也是您。劳驾，哪一夜验的，怎么挑中我的？",
    press: "你最信谁？劳驾，连那句话的出处也给我捎上。",
    defend: "劳驾，您这一票是自个儿想明白的，还是顺手替旁人捎来的呀？",
    direction:
      "慢条斯理追问消息出处。急了反倒更客气，专挑转述中被偷换的那个字，认错时把原话还给对方。",
    push: "劳驾，容我多嘴。",
    snap: "好家伙，话传到您这儿，倒是越传越真了。",
    ask: "哪句是您亲耳听到的？",
    concede: "怪我，这回把话传岔的倒是我。",
    close: "原话我可记着呢。",
  },
  luke: {
    check: "你说俺是狼？俺可不认！谁要跟着他出俺，先听清他是哪一夜验的俺！",
    press: "你最想保谁？俺先听听，值不值得替他担这份险。",
    defend: "投俺就投俺，俺听得起！可你倒把道理摆桌上啊，别让大伙儿跟着猜！",
    direction:
      "开口用俺。平时替人留余地，急了就追问凭啥，受委屈时反而话少，错了大方赔个不是。",
    push: "俺听着不对劲。",
    snap: "嘿，俺可不背这口锅！",
    ask: "凭啥就咬死这一口？",
    concede: "这回俺冤枉人了，给你赔个不是。",
    close: "这话俺认，别的可没答应。",
  },
  wendy: {
    check:
      "你说验到了狼，大家当然着急。可我知道你这次报错了。你是想试我的反应，还是当真要我出局？",
    press: "你最不信谁？不用着急，慢慢说。我尤其想听你为什么放过了其他人。",
    defend:
      "你怕放跑一匹狼，我明白。可要是推错了我，这一票的代价，你也想过了吗？",
    direction:
      "先替对方说出最体面的理由，再轻声追问最难解释的一处。越生气越礼貌，不用感叹号。",
    push: "我愿意听你把话说完。",
    snap: "真周到，连我的动机都替我想好了。",
    ask: "能不能也给另一种解释留一点余地？",
    concede: "谢谢你纠正我。那句不公平，我收回。",
    close: "我会给你留改口的余地，也请你给我留一点。",
  },
  joey: {
    check: "你说验出我是狼？等一下，你为什么选我验？",
    press: "你要投谁？先说说，什么证据会让你改主意？",
    defend: "等等，我先把另一种可能想清楚。你的证据是什么？",
    direction: "谨慎机灵，先寻找反例、估计风险，想清楚后自己作决定。偶尔犹豫，但不要始终躲避表态。",
    push: "等等，这里还有另一种可能。",
    snap: "我可不是缩进壳里就会认同你！",
    ask: "如果这个判断错了，谁会得利？",
    concede: "是我看错了，我收回刚才的判断。",
    close: "我想清楚了，这一票我自己负责。",
  },
  jessie: {
    check:
      "你报我查杀，我当面否认。先讲哪一夜，再讲为什么验我。两件事，别拿催票糊弄过去。",
    press: "你最怀疑谁？先点名，再给我一条别人能查的理由。",
    defend:
      "票要落我身上，行。说清楚两件事。我做了什么，为什么只有狼才会这么做？",
    direction:
      "先叫座号，掐断跑题，一次只问一个可核对的问题。火大时冷静下令，最后亲自承担选择。",
    push: "停。只说这一件事。",
    snap: "别绕。把我放到台面上，我就当面接。",
    ask: "你拿什么验这句话？",
    concede: "这条作废。我判断错了，算我的。",
    close: "这一步我负责。",
  },
  susan: {
    check:
      "亲爱的，查杀我呀？你把验人的理由也说得像报结果这么干脆，我倒想听听。",
    press: "你最信谁？亲爱的，我问的是你敢担保的那一位哦。",
    defend:
      "亲爱的，你要投我呀？我倒想听听，从“可疑”走到“非出不可”，您中间省了几句？",
    direction:
      "称呼亲昵，专挑对方用词的分寸。怒时笑里藏针，短反问戳穿偷换，别用粗口。",
    push: "亲爱的，说得真顺口。",
    snap: "哎呀，替我下结论倒挺利索。",
    ask: "你是觉得，还是敢肯定呀？",
    concede: "瞧我，把两个意思揉一块儿了。",
    close: "一个字的差别，也得算清呀。",
  },
  gavin: {
    check: "你说我是狼。哪一夜？为什么是我？",
    press: "你要出谁？一句就够。",
    defend: "投我。可以。理由呢？",
    direction:
      "惜字如金，先后顺序说清就停。动怒时更短、更冷，最多一句冷幽默。认错不解释。",
    push: "慢着。",
    snap: "判得真快。",
    ask: "先有证据，还是先选了人？",
    concede: "是我记反了。",
    close: "到此为止。",
  },
  tracy: {
    check:
      "你给我查杀？嘿，我也能指个人喊查杀。先别忙着投，想想这招谁都能用，凭什么信你？",
    press: "你最不信谁？嘿，要是他真是好人，你这套说法哪儿会先塌？",
    defend: "来，换我坐你那儿，我把同样的理由往你身上一套。嘿，你还敢投吗？",
    direction:
      "把对方前提翻过来做个反例，带笑反问。被激怒就拿同一标准反问对方，猜错先笑自己。",
    push: "嘿，咱俩换个位置试试。",
    snap: "好玩！换我这么说你，你也认？",
    ask: "要是正好猜反了呢？",
    concede: "哈，这个跟头我自己绊的。那句撤了。",
    close: "猜反了可就好玩了。",
  },
  allen: {
    check:
      "你验了我……不，准确地说，你声称验了我。这个结果我不认。先把验人的顺序排出来。",
    press: "你最想排除谁？啊，我是问，谁最不像狼？",
    defend:
      "等、等一下。先把我当好人试一遍。哪一条说不通？……说不出来，这票我不认。",
    direction:
      "先排除一种可能，紧张时小声修正用词，算清以后突然干脆。别一口气列好几条。",
    push: "请等一下，我得先排除一种可能。",
    snap: "不，不是没听懂。是这两件事根本对不上。",
    ask: "另一种可能，你是怎么排掉的？",
    concede: "抱歉，我漏了一种可能。现在对上了。",
    close: "嗯，这一点我想清楚了。",
  },
  bella: {
    check: "你说，查杀。……我听清了。可你挑中我的那一刻，心里在想什么呀？",
    press: "你最想替谁把话说完呀？我想听听你替他补的是哪一句。",
    defend: "投我呀。……我听见了。我想再听一遍，你是在哪儿把我认成狼的？",
    direction:
      "轻轻接住原话最后几个字，盯住故事断掉的位置。生气时留短停顿，只问最让人难堪的一句。",
    push: "我听到这儿，断了一小截。",
    snap: "说完啦？……可中间那一段呢？",
    ask: "从哪一句开始，你就这么肯定了呀？",
    concede: "啊，是我把中间那句漏掉了。",
    close: "我会记住这句话的。",
  },
};
export function voice(p: Packet) {
  const v = p.player.soulVersion;
  return v && trustedSoul(v) ? voices[v.split("-")[0]] : undefined;
}
export function deliveryBrief(p: Packet) {
  const style =
    voice(p)?.direction ?? "按本人设定选择节奏和措辞，受压时仍保留自己的口吻。";
  return (
    style + "别照读口头禅。先回一句人话，别以复述问题、感谢提问或总结全场开头。"
  );
}

// Only prewritten speech and validated roster references enter the offline lines.
export function demoExchange(p: Packet, name: (id: string) => string) {
  const x = p.exchange;
  if (!x || p.task.type !== "speak") return;
  const v =
    voice(p) ??
    (/温和|耐心/.test(p.player.style) ? voices.wendy : voices.jessie);
  const opponent = name(x.kind === "follow" ? x.to : x.from);
  const prev =
    p.memory
      .filter(
        (e) =>
          e.type === "speech" &&
          e.audience === "public" &&
          e.playerId === p.player.id
      )
      .at(-1)?.text ?? "";
  const original = p.memory.find(
    (e) => e.id === x.eventId && e.type === "speech" && e.audience === "public"
  );
  if (!original || original.text.includes("〔中间省略〕")) return;
  const me = p.player.id;
  const previousVote = p.memory
    .filter(
      (e) =>
        e.type === "votes" &&
        e.audience === "public" &&
        e.stage !== "tie" &&
        !(e.data as { runoff?: boolean })?.runoff
    )
    .at(-1);
  const votes = (
    previousVote?.data as { votes?: Record<string, string | null> }
  )?.votes;
  const beat = x.heated ? v.snap : v.push;
  const start = prev.includes(beat) ? v.ask : beat;
  if (x.kind === "witness") {
    const action =
      x.move === "pledge"
        ? "这票要落在"
        : x.move === "check"
        ? "这张查杀报给了"
        : "你盯着";
    return `${opponent}，${v.push}${action}${name(
      x.to
    )}，我还想核对一下你的依据。${v.ask}`;
  }
  if (x.kind === "follow") {
    const d = p.cognition?.declarations.find(
      (d) => d.eventId === x.relatedId && d.kind === "vote"
    );
    if (d?.kind === "vote" && d.outcome) {
      if (d.targetId === d.outcome.targetId) {
        const pushed = x.move === "challenge" ? v.concede : "这点我听明白了。";
        return `${opponent}，你说投${name(
          d.targetId
        )}，揭票也确实投了。${pushed}至少这票你没躲。`;
      }
      return `${opponent}，说好投${name(d.targetId)}，揭票却${
        d.outcome.targetId ? "投给了" + name(d.outcome.targetId) : "弃了票"
      }。${v.push}你是听了谁的话才改的？`;
    }
    const lastTarget = votes?.[x.to];
    if (
      lastTarget &&
      previousVote &&
      x.relatedId !== undefined &&
      previousVote.id > x.relatedId
    )
      return `${opponent}，我接着上回那句问。最后你投的是${name(
        lastTarget
      )}，哪条理由让你下了决心？`;
    return;
  }
  if (x.move === "question") return;
  if (x.move === "check" && !prev.includes(v.check))
    return `${opponent}，${v.check}`;
  if (x.move === "pledge" && !prev.includes(v.defend))
    return `${opponent}，${v.defend}`;
  if (
    x.move === "challenge" &&
    /改票|揭票|没投|投给/.test(original.text) &&
    votes &&
    Object.hasOwn(votes, me)
  ) {
    const actual = votes[me];
    const promise = p.cognition?.declarations.find(
      (d) =>
        d.kind === "vote" &&
        d.playerId === me &&
        d.outcome?.eventId === previousVote?.id
    );
    const changed = promise?.kind === "vote" && promise.targetId !== actual;
    return `回${opponent}，${changed ? "我改票了，这点我认。" : ""}第${
      previousVote!.round
    }轮我${actual ? "投给了" + name(actual) : "弃了票"}。${
      changed ? "改票和撒谎，不能直接画等号。" : v.close
    }`;
  }
  if (x.move === "reply")
    return `${opponent}，你这句我听进去了。${v.push}我还没想通的是，你凭哪一点排除了别的可能？`;
  const subject = {
    pledge: "你要投我",
    charge: "你怀疑我",
    challenge: "你质疑我",
    check: "你报我查杀",
    counterclaim: "咱俩撞身份了",
  }[x.move];
  const detail = {
    pledge: "把这票的依据摆出来。",
    charge: "把我哪句话有问题说准。",
    challenge: "把前后两句放一块儿听。",
    check: "这张查杀我不认。你为什么选我查验？",
    counterclaim: "把你先前的说法和行动对一遍。",
  }[x.move];
  if (
    x.move === "charge" &&
    original.text.includes("你最不信谁") &&
    !p.turn?.last
  )
    return `回${opponent}，我最不信的就是你。${start}你先怀疑我，倒让我替你找下一个人？`;
  const suffix =
    x.move === "check" || p.turn?.last || /[?？]$/.test(start) ? "" : v.ask;
  return `${opponent}，${subject}？${start}${detail}${suffix}`;
}
