import type { Packet } from "./engine";

// Only use the acting seat's view. This also runs on compressed packets.
// Keep player-authored text out of the system message.
export function tacticalSignals(p: Packet) {
  const alive = new Set(p.roster.filter((x) => x.alive).map((x) => x.id));
  const team = new Set(
    [p.player.id, ...(p.teammates ?? []).map((x) => x.id)].filter((id) =>
      alive.has(id)
    )
  );
  const wolf = p.player.role === "wolf" || p.player.role === "wolfKing";
  const margin = wolf ? alive.size - 2 * team.size : undefined;
  const claims = new Map<string, string>();
  const pressure = new Map<string, Set<string>>();
  const latest = new Map<string, string>();
  for (const d of p.cognition?.declarations ?? []) {
    if (!alive.has(d.playerId)) continue;
    if (d.kind === "role") claims.set(d.playerId, d.claimedRole);
    if (d.kind === "vote" && d.round === p.round) {
      latest.delete(d.playerId);
      if (
        !d.outcome &&
        alive.has(d.targetId) &&
        !p.turn?.noVote.includes(d.playerId)
      )
        latest.set(d.playerId, d.targetId);
    }
  }
  for (const [voter, target] of latest) {
    const voters = pressure.get(target) ?? new Set<string>();
    voters.add(voter);
    pressure.set(target, voters);
  }
  const reports = p.cognition?.reports ?? [];
  const disputed = new Set(
    reports
      .filter(
        (r) =>
          alive.has(r.targetId) &&
          reports.some(
            (o) => o.targetId === r.targetId && o.claimed !== r.claimed
          )
      )
      .map((r) => r.targetId)
  );
  const seers = [...claims]
    .filter(([, role]) => role === "seer")
    .map(([id]) => id);
  const legal = p.task.legalTargets;
  const unchecked = legal.filter(
    (id) => !p.cognition?.ownResults?.some((r) => r.targetId === id)
  );
  const pivot =
    unchecked.find((id) => disputed.has(id)) ??
    unchecked.find((id) => seers.includes(id)) ??
    unchecked.find((id) => pressure.has(id));
  const teammateClaim = seers.some((id) => team.has(id) && id !== p.player.id);
  const exposed = [...team].some((id) => (pressure.get(id)?.size ?? 0) >= 2);
  const push = legal
    .filter((id) => !team.has(id) && pressure.has(id))
    .sort((a, b) => pressure.get(b)!.size - pressure.get(a)!.size)[0];
  return {
    margin,
    team,
    seers,
    claims,
    pressure,
    disputed,
    pivot,
    exposed,
    teammateClaim,
    push,
  };
}

export function tacticsBrief(p: Packet) {
  const { type, potions } = p.task;
  if (
    ![
      "wolfDiscuss",
      "wolfVote",
      "wolfBomb",
      "speak",
      "vote",
      "inspect",
      "guard",
      "potion",
      "hunterShoot",
    ].includes(type)
  )
    return "";
  const role = p.player.role;
  const s = tacticalSignals(p);
  const hints: string[] = [];
  if (
    s.margin !== undefined &&
    ["wolfDiscuss", "wolfVote", "speak", "vote", "wolfBomb"].includes(type)
  ) {
    if (p.winRule === "edge") hints.push("按公开发言和出局记录推测哪一边更容易清空，不能把自称的身份当成事实。");
    if (p.winRule === "city") hints.push("必须清除全部好人，注意仍能反杀或救人的神职。");
    if (s.margin === 1 && (!p.winRule || p.winRule === "parity")) {
      hints.push(
        "再少一名好人且狼数不变即达胜线。优先评估集中冲锋，别轻易牺牲同伴；同归于尽不会缩小人数差。"
      );
    } else if (s.team.size > 1) {
      if (s.teammateClaim)
        hints.push(
          "在场同伴已有公开预言家说法，核对轮次与报验，避免重复悍跳。"
        );
      else if (type === "wolfDiscuss")
        hints.push(
          "评估单人悍跳：谁能持续交代每夜验人、谁会反驳、第一人失信后谁接续。"
        );
      if (s.exposed)
        hints.push(
          "狼队有人面对多个公开票口。比较倒钩切割换取信任与救队友的代价，承诺仍可能改变。"
        );
      else if (type === "vote" || type === "speak")
        hints.push(
          "冲锋前核对各自独立理由，难以自圆其说时可潜伏。倒钩要有公开分歧支撑。"
        );
    }
    if (type === "vote" && s.push)
      hints.push(
        "有合法非同伴目标收到公开投票承诺。估计能否形成多数，别当成已投票。"
      );
    if (type === "wolfVote")
      hints.push(
        "比较清除信息来源和保留争议焦点的收益，预判次日谁会因死讯改票。"
      );
  }
  if ((type === "vote" || type === "speak") && p.cognition) {
    const changed = p.cognition.declarations
      .filter(
        (d) =>
          d.kind === "vote" &&
          d.outcome &&
          d.targetId !== d.outcome.targetId &&
          d.playerId !== p.player.id &&
          (type !== "vote" || p.task.legalTargets.includes(d.playerId))
      )
      .at(-1);
    if (
      changed?.kind === "vote" &&
      changed.outcome &&
      p.memory.some((e) => e.id === changed.eventId) &&
      p.memory.some((e) => e.id === changed.outcome!.eventId)
    )
      hints.push(
        `可复核 #${changed.eventId} 的承诺与 #${changed.outcome.eventId} 的揭票差异，先找期间的新证据或解释，改票本身不定狼。公开不要报编号。`
      );
  }
  if (type === "vote" && s.margin === undefined) {
    const check = p.cognition?.ownResults?.find(
      (r) => r.alignment === "wolf" && p.task.legalTargets.includes(r.targetId)
    );
    if (check)
      hints.push(
        "合法候选中有本人已查验为狼的席位，优先核对，别被后来重复的口头担保覆盖。"
      );
    else if (s.disputed.size)
      hints.push(
        "相反报验不能简单抵消或按人数取信，分别推演报验者说谎时谁得利。"
      );
    else if (s.pressure.size)
      hints.push("回看明确票口各自依据，排除重复转述同一来源造成的假共识。");
  }
  if (type === "speak") {
    const pressed =
      s.pressure.has(p.player.id) ||
      p.cognition?.reports.some(
        (r) => r.claimed === "wolf" && r.targetId === p.player.id
      );
    if (
      role === "seer" ||
      role === "witch" ||
      role === "guard" ||
      role === "hunter" ||
      role === "fool"
    ) {
      const decisive =
        role === "seer" &&
        p.cognition?.ownResults?.some(
          (r) =>
            r.alignment === "wolf" &&
            p.roster.some((x) => x.id === r.targetId && x.alive)
        );
      if (s.claims.get(p.player.id) === role)
        hints.push("已公开自称本职，核对之前交代的时间线，补充新增信息。");
      else if (pressed || decisive || [...s.claims.values()].includes(role))
        hints.push(
          "比较亮明身份纠正误放逐与继续隐藏的收益。决定亮牌时只交代必要依据，分清本人结果和推断。"
        );
      else
        hints.push(
          "当前可先隐藏神职，以公开线索发言，若选择隐藏，去掉暗示本职的道具、玩笑和技能细节，别一边说不跳身份一边亮底牌。"
        );
    }
    if (s.disputed.size)
      hints.push(
        "同一对象有相反报验，比较两方最早说法和可验证后果，别把声量当证据。"
      );
  }
  if (type === "inspect" && s.pivot)
    hints.push(
      "未验席中有争议对象、预言家自称者或公开票口目标，比较两种验人结果能否改变明日票型。"
    );
  if (type === "guard")
    hints.push(
      "预判狼队是否绕开显眼目标，只从本夜合法名单选择，勿假定自称属实。"
    );
  if (type === "potion") {
    if (potions?.canSave)
      hints.push("比较救下刀口能否争取额外一轮及自刀风险，获救不代表好人。");
    if (potions?.poison)
      hints.push(
        "用毒前对照交叉证据，比较误毒代价和不用药立即败局的风险。"
      );
  }
  if (type === "hunterShoot")
    hints.push(
      "必须开枪。优先复核公开报验冲突与已揭晓的票型，别只凭最后一个质疑你的人选目标。"
    );
  return hints.join("");
}
