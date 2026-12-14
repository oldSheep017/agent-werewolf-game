import { feel, type Stimulus } from "./character-engine/emotion";
import type { Packet, Assessment } from "./engine";

// 只消费已按席位过滤过的资料。信任以揭票前的判断为准，之后改口不能改写当时的感受。
export function seatEmotion(p: Packet) {
  const me = p.player.id;
  const allies = new Set(p.teammates?.map(x => x.id));
  const trusted = new Set<string>();
  const signals: Stimulus[] = [];
  const seat = (id:string) => id.slice(1) + "号";
  const reports = p.cognition?.reports ?? [];
  for (const e of p.memory) {
    const push = (type: Stimulus["type"], strength:number, cause:string) =>
      signals.push({type, strength, cause, round:e.round, eventId:e.id});
    if (e.audience !== "public") {
      if (e.playerId !== me || !Array.isArray(e.audience) || !e.audience.includes(me)) continue;
      if (e.type === "assessment") {
        const a = (e.data as {assessment?:Assessment})?.assessment;
        for (const x of a?.trusted ?? []) trusted.add(x.playerId);
        for (const x of a?.suspects ?? []) trusted.delete(x.playerId);
      }
      if (e.type === "inspect") {
        const result = (e.data as {alignment?:string})?.alignment;
        if (result === "wolf") push("focus",72,"自己的查验发现了狼人");
        if (result === "good") push("relief",38,"自己的查验确认了一名好人");
      }
      continue;
    }
    if (e.type === "speech" || e.type === "lastWords") {
      const report = reports.find(r => r.eventId === e.id && r.targetId === me);
      if (report?.claimed === "wolf")
        push(allies.has(report.playerId) ? "danger" : "pressure",72,seat(report.playerId)+"公开对我报查杀");
      else if (report?.claimed === "good") push("relief",36,seat(report.playerId)+"公开称验我是好人");
      else if (p.cognition?.declarations.some(d => d.kind === "vote" && d.eventId === e.id && d.targetId === me))
        push("pressure",44,seat(e.playerId!)+"公开说要投我");
      else if (p.coordination?.questions?.some(q => q.eventId === e.id && q.to === me))
        push("pressure",26,seat(e.playerId!)+"点名问我");
    }
    if (e.type === "votes") {
      const votes = (e.data as {votes?:Record<string,string|null>})?.votes ?? {};
      const against = Object.keys(votes).filter(id => votes[id] === me);
      const peer = against.find(id => allies.has(id) || trusted.has(id));
      if (peer) push("betrayal",85,(allies.has(peer) ? "同伴" : "我曾信任的")+seat(peer)+"投了我");
      else if (against.length) push("pressure",Math.min(85,34+16*against.length),`揭票时有${against.length}人投我`);
    }
    if (e.type === "dawn") {
      const dead = (e.data as {dead?:string[]})?.dead;
      const lost = dead?.find(id => allies.has(id) || trusted.has(id));
      if (lost) push("loss",58,seat(lost)+"昨夜离席");
      else if (dead?.length === 0) push(p.teammates ? "danger" : "relief",28,"天亮时无人离席");
      else if (dead?.includes(me)) push("danger",80,"天亮时我已离席");
    }
    if (e.type === "exile") {
      const target = (e.data as {exiled?:string;foolReveal?:boolean})?.exiled;
      if (!target) continue;
      if ((e.data as {foolReveal?:boolean}).foolReveal) {
        if (target === me) push("relief",90,"翻牌后免于放逐");
      } else if (target === me) push("pressure",75,"我被放逐了");
      else if (allies.has(target) || trusted.has(target)) push("loss",62,seat(target)+"被放逐了");
      else if (p.teammates && reports.some(r => r.playerId === me && r.eventId < e.id &&
          r.targetId === target && r.claimed === "wolf"))
        push("success",65,"我报过查杀的"+seat(target)+"被放逐了");
    }
  }
  return feel(p.player.style,p.round,signals);
}
