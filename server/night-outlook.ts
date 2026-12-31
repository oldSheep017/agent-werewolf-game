import type { Packet } from "./engine";
import { rosterFor } from "../shared/boards";
import { isWolf } from "../shared/victory";

const seat = (id: string) => id.slice(1) + "号";

// Only public setup and headcount, while play is still in progress.
export function publicWolfRange(
  p: Pick<Packet, "board" | "size" | "winRule">,
  alive: number
) {
  const total = rosterFor(p.size, p.board).reduce(
    (n, r) => n + (isWolf(r.role) ? r.count : 0),
    0
  );
  const cap =
    p.winRule === "edge"
      ? alive - 2
      : p.winRule === "city"
      ? alive - 1
      : Math.floor((alive - 1) / 2);
  return {
    total,
    min: Math.max(1, total - (p.size - alive)),
    max: Math.min(total, cap),
  };
}

// Only the acting good player's confirmed evidence can narrow this range.
export function wolfBounds(p: Packet) {
  const alive = p.roster.filter((r) => r.alive);
  const { total, min: floor, max: cap } = publicWolfRange(p, alive.length);
  const facts = new Map(p.goodRead?.facts.map((f) => [f.id, f.side]));
  facts.set(p.player.id, "good");
  const confirmed = (side: "wolf" | "good", living: boolean) =>
    p.roster.filter((r) => r.alive === living && facts.get(r.id) === side)
      .length;
  const max = Math.min(
    total - confirmed("wolf", false),
    alive.length - confirmed("good", true),
    cap
  );
  const min = Math.max(
    floor,
    confirmed("wolf", true),
    total - (p.size - alive.length - confirmed("good", false))
  );
  return { min, max };
}

export function antidoteSpentInPublic(p: Packet) {
  return (
    p.board !== "wolfKing" &&
    p.memory.some((e) => {
      const dead = (e.data as { dead?: unknown })?.dead;
      return (
        e.type === "dawn" &&
        e.audience === "public" &&
        Array.isArray(dead) &&
        dead.length === 0
      );
    })
  );
}

function parity(wolves: number, good: number) {
  const result =
    wolves === 0
      ? good === 0
        ? "平局"
        : "好人胜"
      : wolves >= good
      ? "狼胜"
      : "未达胜线";
  return wolves + "狼" + good + "好（" + result + "）";
}

export function potionOutlook(p: Packet) {
  const pot = p.task.potions;
  if (p.player.role !== "witch" || p.task.type !== "potion" || !pot?.poison)
    return "";
  const n = p.roster.filter((r) => r.alive).length;
  const { min, max } = wolfBounds(p);
  if (max < min) return "";
  const parts = ["留毒、毒中狼、误毒好人都要比较，别默认还有下一次用药机会。"];
  if (p.winRule === "edge") {
    parts.push(
      "屠边看神职或村民能否清零。你是神职，考虑自己遇袭和误毒最后一名村民的风险。"
    );
  } else if (p.winRule === "city") {
    parts.push("屠城人数相等仍继续。估算你若遇袭或误毒，是否还剩好人。");
  } else {
    // Isolate the danger case. No inference about the actual victim or the
    // departed player's role. Deaths are simultaneous and identical IDs count once.
    parts.push("假设今夜刀死一名好人，先看天亮结算，狼数仅为推演。");
    for (const w of new Set([max, min])) {
      const g = n - w;
      parts.push(
        "若" +
          w +
          "狼" +
          g +
          "好：不用药→" +
          parity(w, g - 1) +
          "，毒狼→" +
          parity(w - 1, g - 1) +
          "，误毒另一好人→" +
          parity(w, g - 2) +
          "。"
      );
    }
    if (n === 2 * max + 1)
      parts.push(
        "狼数若到上限，留毒等白天可能直接输。" +
          (min < max ? "若已出狼，冒险也可能送掉优势。" : "")
      );
    if (pot.canSave) {
      parts.push("单独救中则人数不变，当夜不能再毒。");
      if (p.round === 1 && p.size === 6 && n === 6) {
        parts.push(
          "若刀中好人，救下后2狼4好，白天误放仍有2狼3好；不救则2狼3好，误放即狼胜。若是狼人自刀，不救则1狼4好，救下反而保狼。结合留药价值自行取舍。"
        );
      }
    }
  }
  if (antidoteSpentInPublic(p))
    parts.push(
      "此前平安夜人人能推知用了解药，不能据此推断谁知道刀口。被救者也可能是自刀狼。"
    );
  parts.push("刀毒重合只减一人，狼自刀需另算。");
  if (p.board === "wolfKing") parts.push("守中可改变刀杀结果，同守同救仍死。");
  if (p.size > 6) parts.push("若未终局，还须考虑猎人开枪。");
  parts.push(
    "比较旧嫌疑、报验和已揭票的独立依据。策略摘要简述你愿承担的风险，可用药也可不用。"
  );
  return parts.join("");
}

export function wolfOutlook(p: Packet) {
  if (
    !isWolf(p.player.role) ||
    !p.teammates ||
    !["wolfDiscuss", "wolfVote"].includes(p.task.type)
  )
    return "";
  const live = p.roster.filter((r) => r.alive).map((r) => r.id);
  const team = new Set([p.player.id, ...p.teammates.map((t) => t.id)]);
  const wolves = live.filter((id) => team.has(id)).length;
  const good = live.length - wolves;
  const parts = [
    "今晚袭击与明天放逐分开。刀死者不能再发言或被投，若获救或改刀再考虑推他。",
  ];
  if ((p.winRule ?? "parity") === "parity") {
    parts.push(
      "假设只有刀口死亡：刀好人→" +
        parity(wolves, good - 1) +
        "，刀狼→" +
        parity(wolves - 1, good) +
        "。若已分胜负就没有白天，另估救、毒等变数。"
    );
  }
  const proposals = p.coordination?.council?.proposals ?? [];
  const options = new Set(
    proposals.flatMap((r) =>
      r.attack && live.includes(r.attack) ? [r.attack] : []
    )
  );
  for (const target of [...options].slice(-2)) {
    parts.push(
      "若仅" +
        seat(target) +
        "被刀死，余席：" +
        live
          .filter((id) => id !== target)
          .map(seat)
          .join("、") +
        "。"
    );
  }
  if (antidoteSpentInPublic(p))
    parts.push("本局无守卫，已有平安夜，解药已耗，毒药状态未知。");
  return parts.join("");
}
