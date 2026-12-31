import { validPlan, wolfStrategy, strategyBrief, type Proposal } from "./wolf-plan";
import type { Packet } from "./engine";

// 只从席位已有的事件重建。续局无须另存计划，也不给好人额外的私聊频道。
type Context = Pick<Packet, "winRule" | "player" | "task" | "memory" | "teammates" | "roster" | "round" | "cognition" | "turn">;
type Question = { from: string; to: string; eventId: number; nextSpeech?: number };

function publicExchange(p: Context) {
  const questions: Question[] = [];
  const seats = new Set(p.roster.map(x => x.id));
  let recent: {eventId: number; votes: Record<string, string | null>} | undefined;
  for (const e of p.memory) {
    if (e.audience !== "public" || e.round < p.round - 1) continue;
    if (e.type === "votes" && e.stage !== "tie") {
      const data = e.data as { votes?: Record<string, string | null>; runoff?: boolean } | undefined;
      if (!data?.runoff && data?.votes) recent = {eventId:e.id, votes:data.votes};
    }
    if (e.type !== "speech" || !e.playerId) continue;
    // 后续发言可能回避了问题，不能自动当成已回答。
    for (const q of questions) if (q.to === e.playerId) q.nextSpeech ??= e.id;
    const text = e.text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu, "").replace(/\*\*/gu, "");
    for (const sentence of text.split(/(?<=[。！？!?])/u)) {
      const m = sentence.trim().match(/^(?:我(?:想|再|先)?(?:追问|问)(?:一下|一句)?|请问)?(1[0-2]|[1-9])号(?:玩家)?[，,：: ]*你[^。！？!?]*[?？]$/u);
      if (!m) continue;
      const to = "p" + m[1];
      if (to !== e.playerId && seats.has(to) && !questions.some(q => q.eventId === e.id && q.to === to))
        questions.push({from:e.playerId, to, eventId:e.id});
    }
  }
  const pressure = new Map<string, string[]>();
  if (recent) for (const [voter, target] of Object.entries(recent.votes)) {
    if (!target || !seats.has(target) || !seats.has(voter)) continue;
    const group = pressure.get(target) ?? [];
    group.push(voter);
    pressure.set(target, group);
  }
  const blocs = [...pressure].filter(([, voters]) => voters.length > 1)
    .map(([target, voters]) => ({target, voters, eventId:recent!.eventId}));
  const direct = questions.filter(q => q.to === p.player.id || q.from === p.player.id);
  const others = questions.filter(q => q.to !== p.player.id && q.from !== p.player.id);
  return {questions:[...direct.slice(-3), ...others.slice(-2)], blocs};
}

// 只索引明确的单一提议。提到一个座位不等于提议袭击，提议更不等于全队同意。
function singleTarget(parts: string[], pattern: RegExp, allowed: Set<string>) {
  const ids = new Set(parts.flatMap(part => {
    const match = part.match(pattern);
    return match ? ["p" + match[1]] : [];
  }));
  const [id] = ids;
  return ids.size === 1 && allowed.has(id) ? id : undefined;
}

function wolfCouncil(p: Context) {
  const team = new Set([p.player.id, ...(p.teammates ?? []).map(x => x.id)]);
  const alive = new Set(p.roster.filter(x => x.alive).map(x => x.id));
  const active = [...alive].filter(id => team.has(id));
  const proposals: Proposal[] = [];
  for (const e of p.memory) {
    if (e.round !== p.round || e.type !== "wolfDiscuss" || !e.playerId || !team.has(e.playerId) ||
        !Array.isArray(e.audience) || !e.audience.includes(p.player.id)) continue;
    const parts = e.text.replace(/[ \t]|\*\*/g, "").split(/[。！!；;\n]/u)
      .filter(s => !/[？?“”「」"]|如果|要是|假如|除非|建议别|或者|改刀|他说|你说/u.test(s))
      .flatMap(s => s.split(/[，,]/u));
    const attack = singleTarget(parts, /^(?:我建议|我们|咱们)?(?:今晚|今夜)?(?:就|一起|统一)?刀(1[0-2]|[1-9])号(?:玩家)?$/u, alive);
    const hook = singleTarget(parts, /^(?:我|明天我)?倒钩查杀(1[0-2]|[1-9])号(?:玩家)?$/u, team);
    const input=(e.data as {wolfPlan?:unknown} | undefined)?.wolfPlan;
    // A death at dawn invalidates that target, not the speaker's entire plan.
    const plan=validPlan(input,new Set(p.roster.map(x=>x.id)),e.playerId) ? input : undefined;
    const knife=plan?.attack ?? attack;
    proposals.push({from:e.playerId, eventId:e.id,
      ...(plan && {duty:plan.duty}),
      ...(knife && alive.has(knife) && {attack:knife}),
      ...(plan?.push && alive.has(plan.push) && {push:plan.push}),
      ...(hook && hook !== e.playerId && alive.has(hook) && alive.has(e.playerId) && {hook})});
  }
  // 只标记实际公开过的同一条报验，不把另一个人或上一轮的说法算作计划落地。
  const airedHooks = proposals.flatMap(plan => {
    if (!plan.hook) return [];
    const report = p.cognition?.reports.find(r => r.round === p.round && r.eventId > plan.eventId &&
      r.playerId === plan.from && r.targetId === plan.hook && r.claimed === "wolf");
    return report ? [{from: plan.from, target: plan.hook, eventId: report.eventId}] : [];
  });
  const strategy=active.length>1 && active.includes(p.player.id) &&
    ["wolfDiscuss","wolfVote","speak","vote","wolfBomb"].includes(p.task.type)
    ? wolfStrategy(p,active,proposals) : undefined;
  return {active, proposals, ...(strategy && {strategy}), ...(airedHooks.length ? {airedHooks} : {})};
}

export function coordination(p: Context) {
  const wolf = p.player.role === "wolf" || p.player.role === "wolfKing";
  const publicTask = ["speak", "lastWords", "vote", "sheriffVote"].includes(p.task.type);
  const privateTask = wolf && ["wolfDiscuss", "wolfVote", "wolfBomb"].includes(p.task.type);
  if (!publicTask && !privateTask) return;
  const {questions, blocs} = publicExchange(p);
  if (!wolf && !questions.length && !blocs.length) return;
  return {
    ...(questions.length && publicTask ? {questions} : {}),
    ...(blocs.length ? {blocs} : {}),
    ...(wolf ? {council:wolfCouncil(p)} : {}),
  };
}

export function coordinationBrief(p: Packet) {
  const {task, coordination: c} = p;
  const hints: string[] = [];
  if (c?.questions)
    hints.push("coordination.questions 是公开点名提问，按 eventId 回看原话。nextSpeech 只指被问者随后第一次发言，核对有没有正面回答，没轮到发言不算回避。");
  if (c?.blocs)
    hints.push("blocs 是最近一次已揭晓的首轮放逐同票组，核对各人给出的独立理由，不能由同票推定同阵营。");
  const council = c?.council;
  if (council) {
    hints.push(strategyBrief(p));
    hints.push("council 仅供自己参考。active 为仍在场的狼队席位，proposals 按 eventId 索引本夜私聊，attack 是提议的夜间目标，hook 是提议倒钩查杀的同伴。提取可能遗漏，回看原话，区分提议、异议和已谈妥的分工。");
    if (council.airedHooks) hints.push("airedHooks 标记本轮提议者已公开报出的同伴查杀，仍需核对其后续发言。");
    if (task.type === "wolfBomb")
      hints.push("衡量自爆打断发言和取消放逐的收益，考虑带走目标后队友能否接住局面，以及牺牲自己是否会立即落败。");
    if (council.active.length === 1 && council.active[0] === p.player.id)
      hints.push("仅剩一狼在场，独立判断，不能再指望同伴接应。");
    else if (task.type === "wolfDiscuss")
      hints.push(council.proposals.length
        ? "接上前面的提议，明确同意或指出一个风险并给替代方案。交代自己的分工，检查有没有重复起跳或同伴出局后无人接应。"
        : "先看谁受票型压力。商量谁主导、谁潜伏、谁可以切割，约好什么情况放弃计划。牺牲同伴要有明确收益，也可全员保留。");
    else if (task.type === "wolfVote")
      hints.push("按完整讨论区分今晚目标、明天的报验对象与备选。分歧未解时独立权衡，别只照最后一句投。");
    else if (task.type === "speak" || task.type === "lastWords")
      hints.push("公开只回应已经说出口的内容。队友尚未起跳时别提前接话；分工落空时从公开事实重新找立场。用可核实的小判断建立可信度，不要齐声附和。");
    else if (task.type === "vote")
      hints.push("比较保队友、倒钩切割与集中争取胜局的收益。即使投同伴，也不要把他写进私有怀疑。");
  } else if (task.type === "speak" || task.type === "lastWords") {
    hints.push("好人只能靠公开交流协作。挑出他人可独立验证的一点，说明什么回答会让你改判。可点名追问一个具体问题，别逼所有人亮身份。");
  } else if (task.type === "vote" || task.type === "sheriffVote") {
    hints.push("对照提问前后的说法，区分独立证据与同一消息的重复传播。警惕互相背书，也考虑狼人主动切割同伴。");
  }
  return hints.join("");
}
