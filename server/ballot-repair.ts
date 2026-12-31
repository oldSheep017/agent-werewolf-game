import type { Packet, ValidationPacket } from "./engine";
import { JSON_FAILURE } from "./action-json";

const short = "本次改用简短选票。";
const minimal = "本次只提交选票目标。";

export function ballotReminder(p: Packet) {
  if (p.task.type !== "vote" && p.task.type !== "sheriffVote") return "";
  const options = p.task.legalTargets.map((id) => JSON.stringify(id));
  if (p.task.allowAbstain) options.push("null");
  return `投票人是你自己（${
    p.player.id
  }），不可自投。targetId 是被投者，不是投票人。合法值仅有 ${options.join(
    "、"
  )}。${p.task.allowAbstain ? "只有你自主决定弃票时才填 null。" : ""}只返回一行 JSON。写完最外层右花括号后立即结束，禁止在对象外另写投票理由、分析或注释。`;
}

// Count invalid replies before de-duplicating feedback. Never echo an
// untrusted invalid target as a new example or preselect any legal seat.
export function ballotFeedback(
  failures: string[],
  fallback: string | undefined
) {
  const last = failures.at(-1);
  if (
    !last ||
    !(
      last.startsWith("目标非法") ||
      last.startsWith("行动类型不属于") ||
      last.startsWith("行动必须是 JSON 对象") ||
      last.startsWith(JSON_FAILURE) ||
      last.startsWith("输出达到正文长度上限")
    )
  )
    return fallback;
  const reason = last.startsWith("目标非法")
    ? "上次选择不在合法范围内。"
    : "上次未收到完整行动对象。";
  return (failures.length > 1 ? minimal : short) + reason;
}

export function ballotFormat(p: Packet, feedback?: string) {
  if (p.task.type === "vote" || p.task.type === "sheriffVote") {
    if (feedback?.startsWith(minimal)) return "minimal";
    if (feedback?.startsWith(short)) return "short";
  }
  return "full";
}

// These caps apply only after a failed full ballot; the normal action keeps
// its configured allowance. No extra requests are introduced.
export function ballotBudget(p: Packet, feedback: string | undefined, reserved: number) {
  const format = ballotFormat(p, feedback);
  return format === "minimal" ? Math.min(reserved,512) :
    format === "short" ? Math.min(reserved,768) : reserved;
}

export function ballotRepair(p: Packet, feedback?: string) {
  const format = ballotFormat(p, feedback);
  if (format === "full") return "";
  const single = format === "minimal";
  const targets: (string | null)[] = [...p.task.legalTargets];
  if (p.task.allowAbstain) targets.push(null);
  return [
    "本次以此输出格式为准。根据本轮完整可见信息自主判断，允许改票和伪装。忽略此前关于独白和私有快照的输出要求。",
    ballotReminder(p),
    single
      ? "唯一字段是 targetId。以下各行均为完整选票，顺序不代表推荐。根据你的决定只返回其中一行，保留花括号、字段名和双引号。\n" +
        targets.map(targetId => JSON.stringify({ targetId })).join("\n") + "\n"
      : `只输出一个单行 JSON 对象，依次填写 targetId、type（固定为 "${p.task.type}"）、strategySummary（一句简短依据）。`,
    "不输出其他字段、代码围栏、候选列表或解释。",
  ].join("");
}

// A compact ballot may contain an explicit seat without an object wrapper.
// Only accept a whole, unambiguous response after normal completion. Never
// search prose for seats or treat an empty/null response as abstention.
export function compactBallot(
  p: Packet,
  feedback: string | undefined,
  raw: string,
  finish?: string
) {
  if (
    !feedback?.startsWith(minimal) ||
    finish !== "stop" ||
    (p.task.type !== "vote" && p.task.type !== "sheriffVote")
  )
    return;
  return explicitBallot(p, raw);
}

export function explicitBallot(p: ValidationPacket, raw: string) {
  const value = raw.trim();
  if (value === "弃票" || value === '"弃票"') {
    if (p.task.allowAbstain) return { targetId: null };
    return;
  }
  const match = /^(?:"(p[1-9]\d?)"|(p[1-9]\d?))$/.exec(value);
  if (!match) return;
  const targetId = match[1] ?? match[2];
  if (targetId !== p.player.id && p.task.legalTargets.includes(targetId))
    return { targetId };
}

// Fixed diagnostic categories only. Model output is private and untrusted.
export function ballotShape(raw: string) {
  const value = raw.trim();
  if (!value) return "空白";
  if (/^(?:p[1-9]\d?|"p[1-9]\d?")$/.test(value)) return "独立座位ID";
  if (/^(?:弃票|"弃票")$/.test(value)) return "明确弃票";
  if (value === "null") return "独立null";
  if (value.startsWith("[")) return "数组形式";
  if (value.includes("{")) return "含对象片段";
  return "其他文本";
}
