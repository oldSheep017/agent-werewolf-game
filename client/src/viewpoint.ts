// 公开观点提取：只从公开发言文本推导立场标签，不读取任何私有情报。
// 规则覆盖常见狼人杀行话（金水/查杀/票挂/票压/出X/盯X/保X/打X/狼面/存疑等），
// 否定、条件句、疑问句、转述他人发言、过去时投票、已出局玩家一律不标注；
// 真正含糊的发言保留「观点未明确」。宁可漏标，不可把别人的观点错标到发言者头上。
// 多条立场并存时按信息量取最强：放逐倾向 > 查杀 > 怀疑/质疑 > 信任/金水/保 > 站边 > 关注。
export function naturalSeats(text: string) {
  return text.replace(/\bp(\d+)\b/gi, (_, n) => `${Number(n)}号玩家`);
}

const SEAT = "(1[0-2]|[1-9])号(?:玩家)?";
const NUM = "(?:1[0-2]|[1-9])";
// 动词前置规则：动词/介词 + 座位号。匹配前检查否定词与过去时标记。
const VERB_RULES: { re: RegExp; label: string; priority: number; vote?: boolean }[] = [
  { re: new RegExp(`(?:今天|今日|本轮|这轮|白天|先|建议|打算|准备|倾向于|倾向|想|要|喊|请|请求|呼吁|必须|票|我|暂时|目前|现在|决定|选择|跟票|跟着|跟)(?:放逐倾向|放逐|投出|票出|先出|出|投给|投|挂|抽|压|走)(?:的是)?${SEAT}`), label: "倾向投", priority: 0, vote: true },
  { re: new RegExp(`(?:票|这一票|我的票|放逐票|全票)(?:先|会|暂时|今天)?(?:挂|给|投|归|压|集中)(?:在|到|于)?${SEAT}`), label: "倾向投", priority: 0, vote: true },
  { re: new RegExp(`(?:放逐|投出|票出|抗推)(?:的是)?${SEAT}`), label: "倾向投", priority: 0, vote: true },
  { re: new RegExp(`(?:把|将)${SEAT}(?:放逐|投出|票出|投出去|票出去|出局|打飞|放出去|推出去)`), label: "倾向投", priority: 0, vote: true },
  { re: new RegExp(`(?:倾向|倾向于|偏向)(?:的是)?${SEAT}`), label: "倾向投", priority: 0, vote: true },
  { re: /(?:倾向|倾向于|偏向|建议|打算|准备|想|要|先|今天|今日|本轮|这轮|白天|必须|请|呼吁)(?:放逐|投出|票出|先出|出|投给|投|挂|抽|压|走)(1[0-2]|[1-9])(?![\d人票号])/, label: "倾向投", priority: 0, vote: true },
  { re: new RegExp(`查杀(?:的是)?${SEAT}`), label: "查杀", priority: 1 },
  { re: new RegExp(`(?:验|查验)(?:过|了)?${SEAT}(?:结果)?(?:查杀|是狼|为狼|狼人)`), label: "查杀", priority: 1 },
  { re: new RegExp(`怀疑(?:的是|对象是|的对象是)?${SEAT}`), label: "怀疑", priority: 2 },
  { re: new RegExp(`质疑(?:的是|对象是|的对象是)?${SEAT}`), label: "质疑", priority: 2 },
  { re: new RegExp(`(?:踩|打|锤|点|推|怼|攻击|针对|盘)(?:的是)?${SEAT}`), label: "质疑", priority: 2 },
  { re: new RegExp(`(?:信任|相信|认下|暂认|支持)(?:的是)?${SEAT}`), label: "信任", priority: 3 },
  { re: new RegExp(`(?:保|力保|死保|维护|背书|挺|(?<!保)留)(?:的是)?${SEAT}`), label: "保", priority: 3 },
  { re: new RegExp(`(?:给|发)${SEAT}金水`), label: "金水", priority: 3 },
  { re: new RegExp(`(?:验|查验)(?:过|了)?${SEAT}(?:金水|是好人|好人)`), label: "金水", priority: 3 },
  { re: new RegExp(`(?:站边|站队|站)(?:的是)?${SEAT}`), label: "站边", priority: 4 },
  { re: new RegExp(`(?:盯|盯着|死盯|留意|关注|重点看|审视|专注|聚焦|观察)(?:的是)?${SEAT}`), label: "关注", priority: 5 },
];
// 座位前置规则：座位号 + 间隔 + 立场词。间隔里出现否定/转述/数字则不标注。
const SEAT_RULES: { re: RegExp; label: string; priority: number }[] = [
  { re: new RegExp(`${SEAT}([^，。；]{0,6}?)(?:是查杀|查杀)(?!理由|逻辑|链|发言|报告|位|顺序|对象|信息|结果)`), label: "查杀", priority: 1 },
  { re: new RegExp(`${SEAT}([^，。；]{0,10}?)(?:可疑|有问题|有矛盾|像狼|是狼|偏狼|狼面|不做好|很脏|太脏|进狼坑|悍跳|假跳|存疑|爆狼|自曝|自爆|出圈|反复横跳|前后矛盾|掉线|硬伤|深水|不成立|牵强|心虚|挑事|找茬|转移视线|转火|跳脸|怀疑对象|怀疑目标)`), label: "怀疑", priority: 2 },
  { re: new RegExp(`${SEAT}[^，。；]{0,10}?嫌疑(?:反而更大|反而大|更大|最大|极大|反升|上升|很大)`), label: "怀疑", priority: 2 },
  { re: new RegExp(`${SEAT}([^，。；]{0,6}?)(?:金水|是好人|坐实好人|好人面|做好|是真预言家|真预言家)`), label: "信任", priority: 3 },
];
// 否定：多字否定词在 6 字窗口内任意位置生效；单字否定必须紧贴动词。
const NEG_MULTI = /不太|不是|并不|没有|并非|不要|未必|未明确|未表态|不表态|没表态|不敢|不愿|不想|不支持|不信任|不保|不站|并未|绝不|决不/;
const NEG_SINGLE = /[不没别未无]$/;
// 过去时/既成事实（仅投票规则）：6 字窗口内出现即视为历史票型描述。
const PAST = /昨天|首日|昨晚|昨夜|昨日|前天|当时|已被|曾被|两天|已经|曾|全场/;
// 座位前置规则的间隔黑名单：否定、数字、转述动词、其他立场词。
const NEG_GAP = /[不没别非未假悍]|\d|怀疑|质疑|遗言|声称|认为|觉得|打|踩|保|金水|查杀|跳|转述|引述/;
// 座位前置规则：间隔或前文带过去时标记，说明是历史描述而非当前判断。
const GAP_PAST = /当时|已经|曾/;
const PAST_SEAT = /昨天|昨日|昨晚|昨夜|前天|当时|已经|曾|首日弃票|首日放逐/;
// 「X号查杀」前若是 信/认/接/站 等字，表示采信他人查杀结论，而非 X 被查杀。
const BELIEVE_BEFORE = /[信认接跟站挺保听盘看观]/;
const PREFIX = "(?:但|而|可|却|结果|现在|目前|刚才|当时|昨天|今天|首先|其次|另外|还有|至于|反观|再看|虽然|尽管|不过|按|结合|此外|昨晚|昨夜|首日|回看|警上|警下)*";
// 转述小句：另一个座位（或你/他）是说话/行动主体时，其中的立场不属于发言者本人。
const ATTRIBUTION = new RegExp(
  `^${PREFIX}(?:${NUM}(?:号(?:玩家)?)?|你|你们|他|他们|她)(?:[、和与跟到至]${NUM}(?:号(?:玩家)?)?)*(?:警长|预言家|猎人|女巫|守卫|玩家|警上|警下|刚才|当时|昨天|今天|随后|立刻|马上|突然|齐刷刷|同步|都|又|在|反而|直接|当场|先|后|却|只|强调|反复|铁口|末轮|连续|跟|与|和|的|是|被|首日|次日|昨夜|昨晚|昨日|前天|两天|首夜|平安|夜|局|起|就|当|了|也|自己|们|你|这|一|手|无视|公告|硬|作为|当选|前后|态度|这种|急于|此前|重点|普遍|一致|试图|互相|必须|已|全场|把|不|太|像|发言|逻辑|时间线|复盘|梳理|首置位|置位|倾向|跟进|紧跟着|紧跟|唯一|这种)*(?:说|认为|觉得|表示|指出|提到|喊|质疑|怀疑|跳|起跳|给|发(?!言)|打|踩|保|攻击|针对|报(?!告)|查验|查杀|验|站边|站|支持|转移|聚焦|压|定性|定成|定为|定|扣|建议|要|需|点(?!击)|反打|维护|背书|齐打|喊票|改口|投|推|挂|刀|毒|救|互投|互踩|拿|骂|提议|断言|分析|转变|点名|解释|观望|防守|绑定|利用|当成|当|固定|重复|暂信|信|让|盯|弃票|弃|拉|带|冲|归票|号召|呼吁|转|跟|出(?!圈)|放逐|票出|投出|附和|复述)`,
);
// 匹配点之前（含匹配首字）若出现「X号…发言/声称/说/报/质疑/打/想/要…」，
// 说明立场出自他人之口或他人之行。
const REPORTED = new RegExp(
  `${SEAT}[^，。；]{0,16}(?:发言|说法|声称|说|认为|觉得|报|查验|查杀|验|喊|质疑|怀疑|指出|提到|强调|遗言|票型|逻辑|打|踩|攻击|保|同步|齐刷刷|跟风|想|要|维护|投|票|出|挂|压|提议|号召|归票|断言|定|点名|分析|跳|起跳|转|带|冲|跟|互投|拉|站|支持|信任|相信|盯|关注)`,
);
// 已出局/倒牌玩家的客观叙述小句（座位开头 + 死亡动词），不标注立场。
const DEAD_HEAD = new RegExp(
  `^${PREFIX}${SEAT}(?:、${SEAT})*(?:玩家|警长|预言家|猎人|女巫|守卫|真预|真预言家|自曝(?:狼)?|自爆(?:女巫)?|悍跳(?:预言家)?|当时|发言|已经|已被|曾被|后|被|已|首夜|昨夜|昨晚|双|在|的)*(?:放逐|被刀|被毒|带走|出局|离席|倒牌|死亡|死|被杀|离世|倒在)`,
);
// 描述/评价既成事实而非表达当前立场的小句。
const DESCRIBED = /更多是|其实是|本身|当时是|属于|试探性投票|那次|已成|既成|合理|没毛病/;
// 「X号…行为描述…嫌疑更大」是对 X 号的当前判断，而非转述 X 的发言；
// 间隔里出现 说/认为/声称 等转述动词时仍属转述，不豁免。
const OWN_SUSPICION = new RegExp(
  `^${PREFIX}${SEAT}(?![^，。；]{0,12}?(?:说|认为|觉得|声称|表示|指出|提到|喊|报|发言|质疑|怀疑))[^，。；]{0,12}?嫌疑(?:反而更大|反而大|更大|最大|极大|反升|上升|很大)`,
);
const QUESTION_WORD = /为何|为什么|凭什么|怎么|是不是|是否|难道|吗/;
const CONDITIONAL = /如果|假如|若|倘若|万一|除非/;
const DELIBERATION = /是[^，。；]{0,12}还是/;
// 跨小句转述延续：前一小句是转述时，省略主语的后续动作小句仍属他人。
const CONT_LEAD = /^(?:次日|今天|今日|昨天|昨日|首日|昨夜|昨晚|前天|当时|随后|立刻|马上|突然|又|再|反而|却|先|后|直接|当场|还|也|都|紧跟着|跟着|接着|然后|像|更像|好像|像是|在|警上|警下|可|但|而|现在|目前|暂时|结果|其次|另外|还有|至于|反观|再看|拿到|配合)+/;
const CONT_VERB = /^(?:验|查验|查杀|怀疑|质疑|踩|打|锤|点|推|怼|攻击|针对|盘|信任|相信|认下|暂认|支持|保|力保|死保|维护|背书|挺|给|发|站边|站队|站|投|出|挂|压|放逐|票出|投出|喊|建议|想|要|说|认为|觉得|表示|指出|提到|跳|报|归票|号召|呼吁|带|冲|跟|转|定性|扣|反打|齐打|喊票|改口)/;
// 「今天/今日 + 投票/倡议动词」是发言者本人的当前意图，不算转述延续。
const CONT_EXEMPT = /^(?:今日|今天|本轮|这轮|白天)(?:我|先|全票|票|必须|建议|请|放逐|投|出|挂|压|走|倾向)/;
// 「目前/现在/暂时 + 立场动词」是发言者当前的自身立场，不算转述延续。
const CONT_OWN = /^(?:目前|现在|暂时)(?:怀疑|质疑|信任|相信|支持|保|盯|关注|站边|站|投|出|挂|压|倾向|更怀疑|最怀疑|重点怀疑|重点质疑|先)/;
const SELF = /我|本人|俺|在下/;
const SEAT_HEAD = new RegExp(`^${PREFIX}${SEAT}`);
const NO_STANCE = /^(?:我|暂时|目前|现在|还|先|还是|仍然|个人)*(?:不站边|不站队|暂不站边|暂不站队|不表态|不急于站边|不急着站边|不急站边|不急于站队|不急着站队|先不站边|先不站队)/;

export function publicViewpoint(text: string) {
  return viewpointTrace(text).label;
}

// 追踪版：返回标签及命中小句，供回归调试与测试使用。
export function viewpointTrace(text: string): { label: string; clause: string | null } {
  const speech = naturalSeats(text)
    .replace(/“[^”]*”|"[^"]*"/g, "")
    .replace(/\s+/g, "");
  const clauses = speech.split(/(?<=[。！？!?；;，,])/).filter(Boolean);
  // 「验X号，金水/查杀」被逗号拆开时先合并，保证查验结论完整。
  const joined: string[] = [];
  for (const c of clauses) {
    const prev = joined[joined.length - 1];
    if (prev && new RegExp(`验(?:过|了)?${SEAT}[，,]$`).test(prev) && /^(?:金水|查杀|是狼|是好人|好人|结果)/.test(c))
      joined[joined.length - 1] = prev.slice(0, -1) + c;
    else joined.push(c);
  }
  let best: { priority: number; at: number; label: string; clause: string } | null = null;
  const consider = (priority: number, at: number, label: string, clause: string) => {
    if (!best || priority < best.priority || (priority === best.priority && at < best.at))
      best = { priority, at, label, clause };
  };
  let reported = false; // 上一小句是否为转述（座位/他人作主语）
  let cond = false; // 上一小句是否为条件句（其结论小句同样不标注）
  for (const [at, clause] of joined.entries()) {
    if (/[？?]/.test(clause)) continue;
    if (CONDITIONAL.test(clause)) { cond = true; continue; }
    if (DELIBERATION.test(clause)) continue;
    if (DESCRIBED.test(clause)) continue;
    if (DEAD_HEAD.test(clause)) continue;
    if (ATTRIBUTION.test(clause) && !OWN_SUSPICION.test(clause)) { reported = true; cond = false; continue; }
    if (cond && /^(?:今日|今天|则|就|再|否则|不然|先|我|没|投|出|走|挂|压)/.test(clause)) { cond = false; continue; }
    cond = false;
    if (SELF.test(clause)) reported = false;
    else if (SEAT_HEAD.test(clause)) reported = false;
    else if (reported && !CONT_EXEMPT.test(clause) && !CONT_OWN.test(clause) && CONT_VERB.test(clause.replace(CONT_LEAD, ""))) continue;
    if (NO_STANCE.test(clause)) {
      consider(6, at, "暂不站边", clause);
      continue;
    }
    for (const { re, label, priority, vote } of VERB_RULES) {
      const m = re.exec(clause);
      if (!m) continue;
      const before4 = clause.slice(Math.max(0, m.index - 4), m.index);
      const before6 = clause.slice(Math.max(0, m.index - 6), m.index);
      const head = clause.slice(0, m.index);
      if (NEG_SINGLE.test(before4) || NEG_MULTI.test(before6)) continue;
      if (vote && PAST.test(before6)) continue;
      if (QUESTION_WORD.test(head)) continue;
      if (REPORTED.test(clause.slice(0, m.index + 1))) continue;
      consider(priority, at, label + Number(m[1]) + "号", clause);
      break;
    }
    for (const { re, label, priority } of SEAT_RULES) {
      const m = re.exec(clause);
      if (!m) continue;
      const head = clause.slice(0, m.index);
      if (m[2] !== undefined && (NEG_GAP.test(m[2]) || GAP_PAST.test(m[2]))) continue;
      if (PAST_SEAT.test(head) || QUESTION_WORD.test(head)) continue;
      if (label === "查杀" && m.index > 0 && BELIEVE_BEFORE.test(clause[m.index - 1])) continue;
      if (REPORTED.test(clause.slice(0, m.index + 1))) continue;
      consider(priority, at, label + Number(m[1]) + "号", clause);
      break;
    }
  }
  const found: { label: string; clause: string } | null = best;
  return found ?? { label: "观点未明确", clause: null };
}