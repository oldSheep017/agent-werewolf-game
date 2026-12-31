import { oneGoodLeftToWin } from "../shared/victory";
import type { Packet } from "./engine";
import { publicDeclarations } from "./cognition";

export const duties = ["lead", "support", "hide", "distance"] as const;
export type WolfPlan = {
  duty: typeof duties[number];
  attack?: string;
  push?: string;
};
export type Proposal = Partial<WolfPlan> & {
  from: string;
  eventId: number;
  hook?: string;
};

export function validPlan(
  input: unknown,
  alive: Set<string>,
  self: string
): input is WolfPlan {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const plan = input as WolfPlan;
  return (
    Object.keys(plan).every((key) =>
      ["duty", "attack", "push"].includes(key)
    ) &&
    duties.includes(plan.duty) &&
    (plan.attack === undefined || alive.has(plan.attack)) &&
    (plan.push === undefined || (alive.has(plan.push) && plan.push !== self))
  );
}

type Context = Pick<
  Packet,
  "winRule" | "memory" | "player" | "roster" | "task" | "round" | "turn" | "cognition"
>;

// One voice per living wolf. Missing preferences never count as endorsements.
function support(
  plans: Proposal[],
  field: "attack" | "push",
  active: string[],
  legal: Set<string>
) {
  const groups = new Map<string, string[]>();
  for (const plan of plans) {
    const target = plan[field];
    if (!target || !legal.has(target)) continue;
    const group = groups.get(target) ?? [];
    group.push(plan.from);
    groups.set(target, group);
  }
  const options = [...groups]
    .map(([target, from]) => ({ target, from }))
    .sort((a, b) => b.from.length - a.from.length);
  const count = options[0]?.from.length ?? 0;
  const status = !count
    ? "open"
    : count === active.length
    ? "unanimous"
    : count * 2 > active.length
    ? "majority"
    : options.length > 1
    ? "split"
    : "proposal";
  return { status, options };
}

export function wolfStrategy(
  p: Context,
  active: string[],
  proposals: Proposal[]
) {
  const alive = p.roster.filter((x) => x.alive).map((x) => x.id);
  const legal = new Set(p.task.type === "vote" ? p.task.legalTargets : alive);
  const night = p.task.type === "wolfDiscuss" || p.task.type === "wolfVote";
  const others = alive.filter((id) => !active.includes(id));
  const plans = [
    ...new Map(
      proposals.filter((x) => active.includes(x.from)).map((x) => [x.from, x])
    ).values(),
  ];
  const declarations = publicDeclarations(p.memory, p.roster);
  const claims = new Map<string, string>();
  const promises = new Map<string, string>();
  for (const d of declarations) {
    if (!alive.includes(d.playerId)) continue;
    if (d.kind === "role") claims.set(d.playerId, d.claimedRole);
    else if (d.round === p.round) {
      promises.delete(d.playerId);
      if (
        !d.outcome &&
        alive.includes(d.targetId) &&
        !p.turn?.noVote.includes(d.playerId)
      )
        promises.set(d.playerId, d.targetId);
    }
  }
  if (p.turn?.phase === "平票PK" || p.turn?.phase === "警上") promises.clear();
  const pressure = (id: string) =>
    [...promises].filter(([from, to]) => to === id && !active.includes(from))
      .length;
  const threatened = active.filter((id) => pressure(id) >= 2);
  const publicLeads = active.filter((id) =>
    ["seer", "witch", "guard"].includes(claims.get(id) ?? "")
  );
  const volunteers = plans.filter((x) => x.duty === "lead").map((x) => x.from);
  const lostLead = proposals.some(
    (x) => x.duty === "lead" && !active.includes(x.from)
  );
  const conflict =
    volunteers.some((id) => publicLeads.some((other) => other !== id)) ||
    volunteers.length > 1;
  const close = oneGoodLeftToWin(p.winRule, active.length, others.length);
  const push = support(plans, "push", active, legal);
  const line =
    push.status === "majority" || push.status === "unanimous"
      ? push.options[0].target
      : undefined;
  const targets = others
    .filter((id) => legal.has(id) && (pressure(id) > 0 || line === id))
    .map((target) => ({
      target,
      pressure: pressure(target),
      backed: target === line,
    }))
    .sort(
      (a, b) => b.pressure - a.pressure || Number(b.backed) - Number(a.backed)
    );
  const mine = plans.find((x) => x.from === p.player.id)?.duty;
  const regroup = lostLead && !publicLeads.length && !volunteers.length;
  const mode =
    active.length <= 1
      ? "solo"
      : close
      ? "finish"
      : threatened.length
      ? "salvage"
      : "build";
  // Never infer actual roles from declarations. Surface both the opportunity and counter-risk.
  const risks = others.flatMap((target) => {
    const claim = claims.get(target);
    const reports =
      p.cognition?.reports.filter((r) => r.playerId === target) ?? [];
    const accuses = reports.some(
      (r) => r.claimed === "wolf" && active.includes(r.targetId)
    );
    const contested = p.cognition?.reports.some(
      (r) => r.targetId === target && r.claimed === "wolf"
    );
    return claim || reports.length || contested
      ? [{ target, claim, accuses, contested }]
      : [];
  });
  if (
    mode === "build" &&
    !plans.length &&
    !publicLeads.length &&
    !targets.length &&
    (!night || !risks.length)
  )
    return;
  return {
    mode,
    publicLeads,
    volunteers,
    threatened,
    duty: mine,
    ...(regroup && { regroup }),
    ...(conflict && { conflict }),
    ...(night
      ? { attack: support(plans, "attack", active, new Set(alive)), risks }
      : {}),
    ...(p.task.type === "speak" || p.task.type === "vote" || night
      ? { push, targets }
      : {}),
  };
}

export function strategyBrief(p: Packet) {
  const council = p.coordination?.council;
  if (!council?.strategy) return "";
  const s = council.strategy;
  const hints = [
    "strategy 只供狼队私下判断，禁止在公开发言照读。分工只代表本人意愿。publicLeads 是在场同伴公开自称的神职席位，volunteers 是本夜自荐主导者。",
  ];
  const night = !!s.attack;
  if (night || s.push)
    hints.push(
      "attack 是刀口，push 是白天放逐意向。options.from 是提议者，非实际选票。open 未提、proposal 少数提议、split 分歧、majority 过半、unanimous 全员同意。"
    );
  if (s.attack) {
    hints.push(
      "risks 只取公开说法。claim 是自称，accuses 指报同伴为狼，contested 指自身被报狼。权衡清除威胁与留下争议位供白天放逐，考虑守救。"
    );
    if (s.attack.status === "split")
      hints.push(
        "刀口有分歧，比较各方案会坐实谁、明天还能推谁。实际刀票平票会随机抽取，尽量给出能说服同伴的取舍。"
      );
    if (s.attack.options.some((o) => council.active.includes(o.target)))
      hints.push(
        "涉及自刀或刀同伴，核算没人救时的人数损失，不默认女巫一定救。"
      );
  }
  if (s.mode === "finish")
    hints.push(
      "临近胜线，先算能否集中出一名好人，暂停高风险卖队友计划，考虑技能反杀。"
    );
  if (s.mode === "salvage")
    hints.push(
      "threatened 中的同伴收到至少两名外部玩家的公开票口。能转移焦点就指出替代目标的具体矛盾，救不动就独立切割并保留另一狼。"
    );
  if (s.targets?.length && !night)
    hints.push(
      "targets 是可争取的非同伴目标，pressure 只计外部玩家当前公开票口，backed 表示狼队过半提议。先核对公开证据和自己先前承诺，必要时改票。"
    );
  if (s.regroup)
    hints.push(
      "本夜主跳者已出局。取消依赖他起跳的接应和切割，重看公开发言再决定是否接手，别替他编造未公布的报验。"
    );
  if (s.conflict)
    hints.push(
      "有多人主跳风险，核对谁先公开过身份，再查夜聊中各自打算跳什么。"
    );
  if (s.publicLeads.length || s.volunteers.length)
    hints.push(
      "起跳冲突时优先延续已公开身份，后来者可退为接应，别抢同一身份。"
    );
  if (s.duty && !night && !s.regroup)
    hints.push(
      {
        lead: "主导者要核对历次报验、时间线和自己的公开承诺，预备被对跳时的解释。",
        support: "接应者等同伴公开说完，从独立公开细节补证，避免无理由跟票。",
        hide: "潜伏者保留独立判断，别替未公开的计划铺路，队友出局后重新评估。",
        distance:
          "切割者只用已公开的分歧质疑同伴，避免预知报验，临近胜线重新算票。",
      }[s.duty]
    );
  return hints.join("");
}
