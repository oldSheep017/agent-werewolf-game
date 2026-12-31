import type { Action, Packet } from "./engine";
import type { RuleId } from "../shared/awareness";
import { ROLE_NAMES, type Role } from "../shared/boards";
import { isWolf } from "../shared/victory";
import { antidoteSpentInPublic } from "./night-outlook";
import { publicDeclarations } from "./cognition";

const seat = (id: string) => id.slice(1) + "号";
const ordinary = (p: Packet) =>
  p.task.type === "speak" || p.task.type === "vote";
const hasGuard = (p: Packet) => p.size === 12 && p.board === "wolfKing";

function claims(p: Packet) {
  const roles = new Map<string, Role>();
  // Use the pre-compression records when available. Later claims supersede earlier ones.
  const declarations = [
    ...(p.history?.claims ?? []),
    ...(p.cognition?.declarations ?? []),
    ...(!p.history ? publicDeclarations(p.memory, p.roster) : []),
  ].sort((a, b) => a.eventId - b.eventId);
  for (const d of declarations)
    if (d.kind === "role") roles.set(d.playerId, d.claimedRole);
  return roles;
}

// Round of departure is public. Do not infer role, attacker or cause of a night death.
function departures(p: Packet) {
  const gone = new Map<string, number>();
  for (const e of p.memory) {
    if (e.audience !== "public") continue;
    const data = e.data as
      | {
          dead?: string[];
          exiled?: string;
          foolReveal?: boolean;
          targetId?: string;
        }
      | undefined;
    if (e.type === "dawn" && Array.isArray(data?.dead))
      for (const id of data.dead) gone.set(id, e.round);
    if (e.type === "exile" && data?.exiled && !data.foolReveal)
      gone.set(data.exiled, e.round);
    if (e.type === "hunterShoot" || e.type === "wolfBomb") {
      if (data?.targetId) gone.set(data.targetId, e.round);
      if (e.type === "wolfBomb" && e.playerId) gone.set(e.playerId, e.round);
    }
  }
  return gone;
}

function peaceful(p: Packet) {
  const dawn = p.memory.find(
    (e) => e.audience === "public" && e.type === "dawn" && e.round === p.round
  );
  const dead = (dawn?.data as { dead?: unknown })?.dead;
  return Array.isArray(dead) && dead.length === 0;
}

function livingAllies(p: Packet) {
  return p.teammates?.filter((t) =>
    p.roster.some((r) => r.id === t.id && r.alive)
  );
}

export function seatBrief(p: Packet) {
  const wolf = isWolf(p.player.role);
  const parts: string[] = [];
  if (wolf && p.teammates) {
    const live = livingAllies(p)!;
    const out = p.teammates.filter((t) => !live.includes(t));
    parts.push(
      "私有狼队名单：你是" +
        seat(p.player.id) +
        "，存活同伴" +
        (live.map((t) => seat(t.id)).join("、") || "无") +
        (out.length
          ? "，已离场同伴" + out.map((t) => seat(t.id)).join("、")
          : "") +
        "。可倒钩或伪装，私下别把票友当同伴。"
    );
    if (p.task.type === "lastWords" || p.task.type === "speak")
      parts.push(
        "倒钩或给同伴施压时只用公开事实，别用反问复述夜间分工或私下指令。"
      );
    if (p.task.type === "wolfDiscuss" && !live.length)
      parts.push("本夜独自决策，已离场者不会回应，不向其征询意见。");
  }
  if (!ordinary(p)) return parts.join("");
  const gone = departures(p);
  if (gone.size)
    parts.push(
      "离场轮次：" +
        [...gone].map(([id, r]) => seat(id) + "第" + r + "轮").join("、") +
        "。"
    );
  if (peaceful(p))
    parts.push(
      hasGuard(p)
        ? "昨夜平安，守中或解药单独生效，不能由此认定用药者或刀口。"
        : "昨夜平安，本局无守卫，必有解药生效。人人都能推知用了药，单说女巫出手不暴露身份或内部消息。自刀也要获救才能存活，单凭平安夜不能确定刀口或阵营。"
    );
  const roles = claims(p);
  if (roles.size)
    parts.push(
      "公开自称（可能有诈）：" +
        [...roles].map(([id, r]) => seat(id) + ROLE_NAMES[r]).join("、") +
        "。"
    );
  if (!wolf) {
    if (p.player.role === "witch") {
      const save = p.memory.find(
        (e) =>
          e.type === "potion" &&
          e.playerId === p.player.id &&
          Array.isArray(e.audience) &&
          e.audience.includes(p.player.id) &&
          (e.data as { potion?: string })?.potion === "antidote"
      );
      const id = (save?.data as { targetId?: string })?.targetId;
      if (save && id && id !== p.player.id)
        parts.push(
          "第" +
            save.round +
            "夜你救过" +
            seat(id) +
            "。只知遇袭，不知阵营。比较正常遇袭与自刀两种解释，获救与被报查杀可以同时成立。"
        );
    }
    const live = (id: string) => p.roster.some((r) => r.id === id && r.alive);
    const check = p.cognition?.ownResults?.some(
      (r) => r.alignment === "wolf" && live(r.targetId)
    );
    const accusation = p.cognition?.reports?.some(
      (r) => r.claimed === "wolf" && live(r.targetId)
    );
    if (p.goodRead?.pressure?.length)
      parts.push(
        "pressure 是同一目标的公开质疑记录。核对 sources 原话有无新增依据。reply 只表示最后一次质疑后发过言，未获发言机会不能算回避。"
      );
    if (accusation && !check)
      parts.push(
        "公开查杀仍是他人的说法。对照真查杀与悍跳带票两种解释，查谁先给出独立依据。"
      );
    if (!check && !accusation) {
      parts.push(
        "没有可靠查杀时，先比较两名可疑者的原话、受益者和反证，再看他人票口。多人重复同一理由只算一条线索，信息少可保留意见。"
      );
      if (p.task.type === "vote")
        parts.push(
          "比较票落在两人身上各会保护谁。有争议时考虑自己判断失误的可能，保留改票、弃票选择。"
        );
    }
  }
  return parts.join("");
}

const seatId = (n: string) => "p" + n;
function seatMismatch(p: Packet, line: string) {
  for (const m of line.matchAll(/(?<!\d)(1[0-2]|[1-9])号(?:玩家)?/gu)) {
    const rest = line.slice(m.index! + m[0].length);
    const found = p.roster.filter(
      (x) =>
        x.name && rest.startsWith(x.name.normalize("NFKC").replace(/\s/g, ""))
    );
    if (found.length === 1 && found[0].id !== seatId(m[1])) return true;
  }
  return false;
}

function wrongAlly(p: Packet, line: string) {
  if (!p.teammates || !isWolf(p.player.role)) return false;
  const team = new Set(p.teammates.map((t) => t.id));
  const uncertain = line.match(
    /(?:^|[,：:])(?:我觉得|我看)?(\d+)号(?:有可能|可能|也许)是(?:我的|我们的|我方的?)(?:同伴|狼队友|队友)(?:$|[,：:])/u
  );
  if (uncertain && !team.has(seatId(uncertain[1]))) return true;
  for (const re of [
    /(?:同伴|狼队友|狼同伴|狼队搭档|队友)(?:是|为|就是)?(?:玩家)?(\d+)号/gu,
    /(?<!\d)(\d+)号(?:是|为|这个|作为|就是)(?:我的|我方|我们(?:的)?)?(?:同伴|狼队友|狼同伴|队友)/gu,
  ])
    for (const m of line.matchAll(re)) {
      const before = line.slice(0, m.index);
      if (
        /(?:不是|并非|装成|假扮|假称|假装|冒充|伪造|假报|谎称|佯称|声称|诈称|佯报|引导|伪称|冒认|让人觉得|伪装|诬陷|怀疑|误以为|以为|他认为|她认为|别人认为|假意|我想让|当成|打成|好人|他的|她的|你的|对面|对方|像是|可能|不把).{0,8}$/u.test(
          before
        )
      )
        continue;
      if (!team.has(seatId(m[1]))) return true;
    }
  return false;
}

function wrongSkill(line: string, roles: Map<string, Role>, subject?: string) {
  if (
    /别让|别叫|别要求|谁规定|为什么让|为何让|不因|别因|不该|不用|无需|没义务|没必要|不能|不必|不要求|凭什么|为何要|怎么能|没法|无法|不代表|反驳|诈一诈|试探|假装|(?:要求|报验).{0,8}(?:不合理|没道理|没问题|正常|合理|不对|错的)/.test(
      line
    )
  )
    return false;
  if (
    /(?:女巫|猎人|村民|守卫|白痴)(?:玩家)?[,：:]?(?:请|你|我|就|应该|必须|能|可以|昨晚|昨夜|今晚|给我){0,8}(?:验人|查验了|验了\d+号|报验|报出查验|报一下验人|报昨晚验的谁)/u.test(
      line
    )
  )
    return true;
  // Attribute a complaint to its own subject, not another role mentioned earlier.
  const seerComplaint = line.match(
    /(\d+)号(?:玩家)?(?:这个|这位|自称|跳了?)?(预言家|真预)?(?:却|还|仍然|一直|始终)?(?:没报验|不报验|未报验|藏验)/
  );
  if (
    seerComplaint &&
    (seerComplaint[2] || roles.get(seatId(seerComplaint[1])) === "seer")
  )
    return false;
  const target = line.match(/^(?:我(?:投|怀疑|质疑)|请|要求|等)?(\d+)号/);
  const id = target ? seatId(target[1]) : subject;
  const role = id && roles.get(id);
  const unqualified = role && role !== "seer";
  // Merely stating what was (not) said is not an accusation.
  if (
    /^(?:\d+号)?(?:自称|认|是)?(?:女巫|村民|猎人|守卫|白痴)?,?(?:昨晚|刚才)?(?:没报验|未报验|没有报验)$/.test(
      line
    )
  )
    return false;
  const explicit =
    /(?:^|自称|认了?|跳了?|作为)(?:女巫|村民|猎人|守卫|白痴)/.test(line);
  if (
    /(?:你|他|她|自称|跳|作为)(?:是|认|跳)?(?:真预|预言家)|对跳预|退水|不报验.{0,8}(?:合理|正常|没问题)/.test(
      line
    )
  )
    return false;
  if (
    (unqualified || explicit) &&
    /(?:不报验|未报验|没(?:有)?报验|报验.{0,5}未报|回避查验|不交验人|藏验|报不出查验|要求.{0,6}报验|报昨晚验的谁|你.{0,6}验了谁|必须.{0,5}报验)/.test(
      line
    )
  )
    return true;
  // A player who hasn't claimed seer needn't have an inspection to give.
  return (
    !!id &&
    role !== "seer" &&
    /(?:马上|必须|立刻|赶紧|给我).{0,6}(?:报昨晚验的谁|报验人结果|报查验|交出查验)/.test(
      line
    )
  );
}

const conditional =
  /如果|假如|假设|倘若|要是|万一|比如|举例|转述|原话|有人说|你说|他说|她说|\d号(?:玩家)?(?:刚才)?(?:说|表示|提到)|下次发言|下一轮再|明天再/;
export function seatIssue(p: Packet, a: Action): RuleId | undefined {
  const wolfChat = a.type === "wolfDiscuss";
  const spoken = a.type === "speak" || a.type === "lastWords";
  const fields: { text?: string; publicLine?: boolean; subject?: string }[] = [
    { text: spoken || wolfChat ? a.text : undefined, publicLine: spoken },
    { text: a.strategySummary },
    { text: a.assessment?.intent },
    { text: a.monologue },
  ];
  for (const group of [a.assessment?.trusted, a.assessment?.suspects])
    if (Array.isArray(group))
      for (const item of group)
        fields.push({ text: item?.reason, subject: item?.playerId });
  const roles = claims(p);
  const gone = departures(p);
  const live = wolfChat ? livingAllies(p) : undefined;
  const out = wolfChat
    ? p.teammates?.filter((t) =>
        p.roster.some((r) => r.id === t.id && !r.alive)
      )
    : undefined;
  const noGuardPeace = !hasGuard(p) && peaceful(p);
  const bluff =
    typeof a.strategySummary === "string" &&
    /^佯报[:：].+/.test(a.strategySummary.trim());
  for (const { text, publicLine, subject } of fields) {
    if (typeof text !== "string") continue;
    const lines = text
      .normalize("NFKC")
      .replace(/[\s*＊]/gu, "")
      .replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|'[^']*'|『[^』]*』/gu, "…")
      .split(/[。!;?\n]/u);
    let addressed: string | undefined;
    for (const line of lines) {
      if (!line || conditional.test(line)) continue;
      if (seatMismatch(p, line)) return "96";
      if (publicLine) {
        const direct = line.match(/^(?:亲爱的)?(\d+)号(?:玩家)?,你/);
        if (direct) addressed = direct[1];
        const alias = line.match(/(?<!\d)(\d+)号(?:就是|是)你自己(?:,|$)/);
        if (
          addressed &&
          alias &&
          alias[1] !== addressed &&
          !/不是|假装|扮演/.test(line)
        )
          return "96";
        if (
          !bluff &&
          isWolf(p.player.role) &&
          /(?:按|照)我(?:夜里|昨天|昨晚|之前)?(?:说|安排|交代|约好)的(?:深水|倒钩|悍跳|潜伏|切割)/.test(
            line
          ) &&
          !/没|不是|并非|假装|别按/.test(line)
        )
          return "29";
      }
      if (
        wolfChat &&
        antidoteSpentInPublic(p) &&
        !/只要|若|可能|能活|保住|没死|不死|获救|被救|救下|守中|改刀|备选|别刀|不刀|不推|刀不死|假装|骗/.test(
          line
        ) &&
        /(?:今晚|今夜)(?:我们|咱们)?(?:就|一起)?刀(?:掉)?(\d+)号[^。]{0,12}(?:明天|白天)(?:我们|咱们)?(?:一起|再|继续)?(?:推|投|放逐)(?:\1号|他|她)(?:[,。]|出局|$)/.test(
          line
        )
      )
        return "101";
      if (!publicLine && wrongAlly(p, line)) return "100";
      const addressedOut = out?.some(
        (t) =>
          line.startsWith(seat(t.id) + ",") ||
          (t.name && line.startsWith(t.name + ","))
      );
      if (
        (live?.length === 0 || addressedOut) &&
        !/之前|昨天|生前|曾经|当时|回忆|怀念|问自己|自言自语/.test(line) &&
        /你(?:们)?(?:觉得|怎么看|认为|有(?:什么|啥)(?:建议|意见|想法)|还有什么|有何|要不要|最后还想)|回我一句|等你(?:们)?(?:答|回|说)|你(?:们)?来定/.test(
          line
        )
      )
        return "41";
      if (
        a.type === "speak" &&
        p.turn?.last &&
        /(?:还要|还会|我要|会|先|想|等|再|重点|倾向于先)(?:再|重点|继续|先)?听(?:听|完)?(?:其他人|大家|后面|别人|\d+号)(?:的|对|怎么|说|发言|回应|回答)|等(?:大家|所有人|他们|别人|后面的人)(?:说完|讲完|发完言)|等.{1,8}(?:回应|回答|解释)再(?:决定|说|投)|(?:我需要|得等|要等)\d+号先(?:回答|解释|回应)/.test(
          line
        ) &&
        !/不等|不能|不用|没法|不再|不想|之前|刚才|上一轮|下轮|下次|明天|没机会/.test(
          line
        )
      )
        return "07";
      const age = line.match(
        /(?<!\d)(\d+)号(?:已经|都|已)?(?:死了|走了|出局了|被放逐)([一二两三四五六七八九十\d]+)(?:天|轮)/
      );
      if (age && !/可能|假装|不是|记错/.test(line)) {
        const round = gone.get(seatId(age[1]));
        const days =
          Number(age[2]) ||
          "零一二三四五六七八九十".indexOf(age[2].replace("两", "二"));
        if (round !== undefined && days > 0 && p.round - round !== days)
          return "15";
      }
      if (publicLine && bluff) continue;
      if (wrongSkill(line, roles, subject)) return "40";
      if (
        p.board !== "wolfKing" &&
        /(?:白狼王|狼王)(?:自刀|自爆|带人|昨夜|昨晚|在场|开枪)/.test(line) &&
        !/没有|不存在|不可能|并非|不能|别谈|别提|不合法|不允许|别的局|上局|其他板|以前|上把/.test(
          line
        )
      )
        return "31";
      if (
        noGuardPeace &&
        !/不成立|不可能|并非|不是|不能|别说|没理由|哪来|怎么可能|错了|不等于|不对|反驳|不认同|说不通|骗药/.test(
          line
        ) &&
        /(?:要么|或者|可能|也许|就是|因为)(?:是)?(?:狼刀偏了|刀偏了|刀空了|狼(?:人|队)?没出刀|女巫没用药|她没用药)|(?:平安夜|昨夜平安).{0,12}(?:狼刀偏了|没用解药也能平安)|(?:女巫救|用解药|用药).{0,6}(?:要么|或者|或是)(?:是)?狼(?:人|队)?自刀(?:了)?$|自刀.{0,4}(?:就能平安|不用救|不需要解药)/.test(
          line
        )
      )
        return "23";
    }
  }
}
