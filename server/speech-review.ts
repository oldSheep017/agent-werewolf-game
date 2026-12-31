import { wrongBallot } from "./public-record";
import type { Action, Packet } from "./engine";
import type { RuleId } from "../shared/awareness";

// Match only explicit assertions. A missing event is never evidence of a lie.
function assertions(raw: string) {
  return (
    raw
      .normalize("NFKC")
      .replace(/[\s*]/gu, "")
      .replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|'[^']*'|『[^』]*』/gu, "…")
      .match(/[^。！？!?；;]+[。！？!?；;]?/gu)
      ?.filter(
        (line) =>
          !/[?？]$|如果|假[如设使]|要是|倘若|万一|比如|换作|他说|她说|你说|有人说|号(?:玩家)?说|原话|声称|转述|复述|(?:不能|不会|不可能|并非|并不|不是|别把|不代表|不等于|没有)/u.test(
            line,
          ),
      ) ?? []
  );
}

function contradictsRecord(p: Packet, line: string) {
  if (
    /的话|之后再|可能|也许|万一|假使|听说|据说|说过|号表示|打算|打个比方/.test(
      line,
    )
  )
    return false;
  const gone = line.match(
    /^(?:昨天|昨日|上一轮|上轮)?(1[0-2]|[1-9])号(?:玩家)?(?:昨天|已经|已|刚刚|刚)?(?:被放逐|被投出局|出局了|死了|死亡)(?!的情况下|的话|怎么办|就好了)/u,
  );
  if (gone && p.roster.some((r) => r.id === "p" + gone[1] && r.alive)) {
    const spared = p.memory.some((e) => {
      const d = e.data as { exiled?: string; foolReveal?: boolean } | undefined;
      return (
        e.audience === "public" &&
        e.type === "exile" &&
        d?.foolReveal &&
        d.exiled === "p" + gone[1]
      );
    });
    return !spared;
  }
  return wrongBallot(p,line);

}

export function reviewSpeech(p: Packet, a: Action): RuleId | undefined {
  if (!a.text || !["speak", "lastWords", "wolfDiscuss"].includes(a.type))
    return;
  const privateChat = a.type === "wolfDiscuss";
  const wolf = p.player.role === "wolf" || p.player.role === "wolfKing";
  for (const line of assertions(a.text)) {
    if (
      /的话|就算|即使|假扮|换成|举例|打个比方|要我说|号表示|说过|听说|据说|假装|扮演/.test(
        line,
      )
    )
      continue;
    if (
      !privateChat &&
      wolf &&
      /(?:^|[,，:])(?:毕竟|其实|说实话)?(?:我们狼人(?:也是|也要|要|已经|今晚|昨晚|昨夜)|作为(?:一名|一个)?狼(?:人|队成员)[,，:](?!我会|我可能|我也会|你会|他会)|(?:昨晚|昨夜|今晚|首夜)?我们(?:狼队|狼人队?)?(?:昨晚|昨夜|今晚|首夜)?[,:]?(?:一刀切的|刀的|刀了|商量好刀|决定刀)|我的狼队友是|我们狼队(?:的|在夜里|商量|决定))/u.test(
        line,
      )
    )
      return "29";
    if (
      p.size !== 12 &&
      /^(?:我(?:是警长|要上警|当选了警长|有警徽|来竞选警长)|请大家把警徽投给我|警长的票算1\.5票)/u.test(
        line,
      )
    )
      return "40";
    if (
      /^(?:我(?:是|作为))?预言家[,，]?(?:我)?(?:昨晚|昨夜|首夜|可以|能|会|负责)?(?:救了|救人|用解药|用毒药|挡刀救人|出刀杀|守护了)|^(?:我(?:是|作为))?猎人[,，]?我?(?:昨晚|昨夜|首夜|可以|能|会)?(?:查验了|验了|验人|报验人名单|救了)|猎人[,，]?(?:请|你|请你)?(?:报出|交出)(?:今晚|昨晚)?(?:的)?(?:查验|验人)(?:结果|名单|的好人名单)/u.test(
        line,
      )
    )
      return "40";
    if (
      /^(?:我(?:是)?猎人[,，]?)?我现在(?:就)?开枪|(?:夜刀|刀掉|刀死|夜杀)猎人(?:就|能|可以|会|就能)(?:直接)?(?:废掉一枪|封枪|闷枪)/u.test(
        line,
      )
    )
      return "38";
    if (
      privateChat &&
      p.round === 1 &&
      !/平时|上局|上把|通常|一向|往常/.test(line) &&
      /(?:\d+号|他|她)(?:今天|刚才|一直)?(?:发言少|话少|话多|一直沉默|发过言)/u.test(
        line,
      )
    )
      return "15";
    // The turn queue survives memory compression. Twelve-seat games can
    // have earlier campaign speeches even when the day queue is empty.
    if (
      a.type === "speak" &&
      p.size < 12 &&
      p.round === 1 &&
      p.turn?.phase === "白天" &&
      p.turn.spoken.length === 0 &&
      /刚才我(?:也)?(?:没少听|听到|听见|听了)大家(?:议论|讨论|发言)|^(?:听完|听了)(?:前面|刚才)(?:几位|大家)(?:的)?发言|^前面几位都说|我注意到(?:某位玩家|[0-9]+号)在第(?:一|1)轮发言里/u.test(
        line,
      )
    )
      return "15";
    if ((privateChat || !/^佯报[:：].+/.test(a.strategySummary?.trim()??"")) && contradictsRecord(p, line)) return "15";
  }
}
