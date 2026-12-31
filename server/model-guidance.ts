import type { Focus } from "../shared/model-level";
import { isPack } from "../shared/competition";
import type { Packet } from "./engine";

// Only fixed instructions cross the prompt boundary. An imported archive cannot supply text.
export function modelGuidance(p: Packet) {
  const enabled = p.focus;
  if (!Array.isArray(enabled) || !enabled.length) return "";
  const wolf = isPack(p.player.role);
  const type = p.task.type;
  const speech = type === "speak" || type === "lastWords";
  const vote = type === "vote";
  const tips: string[] = [];
  const tip = (key: Focus, when: boolean, text: string) => {
    if (when && enabled.includes(key)) tips.push(text);
  };
  tip(
    "cover",
    wolf && speech,
    "只以你对外声称的身份开口。逐句检查‘我们’指谁，勿把队友、实际刀口和夜聊分工带进台词。",
  );
  tip(
    "facts",
    speech || type === "wolfDiscuss",
    "先核实发言机会、存活名单和本板技能。转述票型时只查已揭票，找不到原记录就保留疑问。",
  );
  tip(
    "format",
    true,
    "只交完整行动 JSON。assessment 必含 suspects、trusted 两个数组及 intent 短句。数组每项只填 playerId 和 reason，不能直接放座位字符串，不确定就填空数组。",
  );
  tip(
    "vote",
    !wolf && vote && p.task.legalTargets.length >= 2,
    "投票前对比两个合法候选，排除只因被多人质疑而显得可疑的人，优先本人查验和可验证矛盾。",
  );
  tip(
    "read",
    !wolf && (speech || vote || type === "inspect"),
    "对最怀疑的人找一条能解释其行为的好人理由，再用独立证据检验，不把同源转述算成多条证据。",
  );
  tip(
    "pack",
    wolf && ["wolfDiscuss", "wolfVote", "vote", "speak"].includes(type),
    "对照同伴的提案与实际在场人数，检查分票风险。首夜座次不代表发言顺序。白天只用公开证据表达自己的立场。",
  );
  tip("reply", speech, "略去上一轮已说过的判断，只回应最新的一处质疑或变化。");
  tip(
    "basics",
    speech || vote,
    "先区分裁判事实与玩家自述，围绕一件能核对的事做决定。",
  );
  tip(
    "counter",
    type === "speak" || vote || type === "wolfDiscuss",
    "预想对手最能推翻你计划的一步，结合剩余票数或技能准备备选方案。",
  );
  return tips.slice(0, 2).join("");
}
