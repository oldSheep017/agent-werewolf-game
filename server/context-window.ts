import type { Packet } from "./engine";
import { memorySource, publicDeclarations } from "./cognition";
import { DEFAULT_WINDOW } from "../shared/agents";

export type ContextStats = {
  window: number; original: number; estimated: number; reserved: number;
  compressed: boolean; omitted: number; retrieved: number[]; retry: boolean;
  blocked?: boolean; excerpts?: number;
};

export class ContextOverflow extends Error {
  constructor() { super("模型上下文超限，请核对模型窗口配置"); }
}

export function isOverflow(message: string) {
  return /context.length.exceeded|maximum context|context (?:window|length|limit)|too many (?:input )?tokens|input (?:is )?too long|上下文.{0,12}(?:超|限制)/i.test(message);
}

// Portable approximation for mixed Chinese, JSON and ASCII. Provider usage wins in reports.
export function estimateTokens(messages: { content: string }[]) {
  let total = 4;
  for (const { content } of messages) {
    const ascii = content.match(/[\x00-\x7f]/g)?.length ?? 0;
    total += 6 + Math.ceil(ascii * 0.36 + (content.length - ascii) * 1.1);
  }
  return total;
}

export function prepareContext(raw: Packet, windowSize: number | undefined,
  measure: (p: Packet) => number, retryLimit?: number) {
  const window = windowSize !== undefined && Number.isSafeInteger(windowSize) && windowSize >= 8192
    ? windowSize : DEFAULT_WINDOW;
  const retry = retryLimit !== undefined;
  const reserved = retry ? 1024 : window <= 8192 ? 1200 : 2400;
  const original = measure(raw);
  const budget = Math.floor(window * 0.93) - reserved;
  const context: ContextStats = { window, original, estimated: original, reserved,
    retry, compressed: false, omitted: 0, retrieved: [] };
  if (original <= budget && !retry) return { packet: raw, context };

  // Only the engine's seat-visible packet is available here. Never query global state.
  const keep = new Set<number>();
  const refs = new Set<number>();
  for (const match of JSON.stringify([raw.cognition, raw.coordination, raw.goodRead, raw.exchange]).matchAll(/(?:#|"eventId":|"relatedId":)(\d+)/g))
    refs.add(Number(match[1]));
  const focus = new Set([...(raw.mind?.suspects ?? []), ...(raw.mind?.trusted ?? [])].map(x => x.playerId));
  // Cognition already contains the newest declarations, including vote outcomes.
  const declarations = publicDeclarations(raw.memory, raw.roster);
  const claims = declarations.slice(0, declarations.length - (raw.cognition?.declarations.length ?? 0));
  const packet: Packet = { ...raw, memory: [], history: {
    claims: claims.map(({quote, ...d}) => d),
  }};
  const mentions = [...focus].map(id => new RegExp("(^|[^0-9])" + Number(id.slice(1)) + "号"));
  // Always preserve the entire preceding public speech, including late reversals.
  const lastSpeech = raw.task.type === "speak"
    ? [...raw.memory].reverse().find(e => e.type === "speech" && e.audience === "public")
    : undefined;
  const candidates = [];
  for (const e of raw.memory) {
    const source = e.source ?? memorySource(e);
    if (e === lastSpeech || source === "publicFact" || source === "privateFact") {
      keep.add(e.id);
      packet.memory.push(e);
      continue;
    }
    const related = refs.has(e.id) || focus.has(e.playerId ?? "") ||
      mentions.some(pattern => pattern.test(e.text));
    const recent = e.round === raw.round;
    const direct = e.id===raw.exchange?.eventId || e.id===raw.exchange?.relatedId;
    const priority = direct ? 5 : source === "inference" ? 0 : recent ? 4 : refs.has(e.id) ? 3 : related ? 2 : 1;
    candidates.push({ e, priority, retrieve: related && !recent && source === "statement" });
  }
  // Give each current speaker space before expanding individual speeches.
  const excerpts = new Map<number, Packet["memory"][number]>();
  for (const {e, priority} of candidates) {
    if (priority < 4) continue;
    const chars = [...e.text];
    excerpts.set(e.id, chars.length <= 80 ? e : {...e,
      text: chars.slice(0,40).join("") + "〔中间省略〕" + chars.slice(-32).join("")});
  }
  const factsOnly = packet.memory;
  packet.memory = [...factsOnly, ...excerpts.values()];
  if (measure(packet) > budget) {
    // Try shorter excerpts before reverting to the highest ranked complete records.
    for (const [id,e] of excerpts) {
      const chars = [...e.text];
      if (chars.length > 36) excerpts.set(id, {...e, text: chars.slice(0,16).join("") + "〔中间省略〕" + chars.slice(-12).join("")});
    }
    packet.memory = [...factsOnly, ...excerpts.values()];
    if (measure(packet) > budget) {
      excerpts.clear();
      packet.memory = factsOnly;
    }
  }
  const minimum = measure(packet);
  // On server rejection also reduce output allowance, even if no history can be removed.
  const target = Math.min(budget, Math.max(minimum, Math.floor((retryLimit ?? Infinity) * 0.65)));
  if (minimum > target && original <= budget) return {packet: raw, context};
  let remaining = target - minimum;
  const chosen = [];
  for (const item of candidates.sort((a,b) => b.priority - a.priority || b.e.id - a.e.id)) {
    const excerpt = excerpts.get(item.e.id);
    const cost = excerpt
      ? estimateTokens([{content: item.e.text}]) - estimateTokens([{content: excerpt.text}])
      : estimateTokens([{content: JSON.stringify(item.e)}]) - 9;
    if (cost > remaining) continue;
    remaining -= cost;
    keep.add(item.e.id);
    chosen.push(item);
  }
  do {
    packet.memory = raw.memory.flatMap(e => keep.has(e.id) ? [e] : excerpts.has(e.id) ? [excerpts.get(e.id)!] : []);
    context.estimated = measure(packet);
    if (context.estimated <= target || !chosen.length) break;
    keep.delete(chosen.pop()!.e.id);
  } while (true);
  if (context.estimated >= original && original <= budget) {
    context.estimated = original;
    return {packet: raw, context};
  }
  context.excerpts = [...excerpts.keys()].filter(id => !keep.has(id)).length;
  context.compressed = true;
  context.omitted = raw.memory.length - packet.memory.length;
  context.retrieved = chosen.filter(item => item.retrieve).map(item => item.e.id);
  const missedCurrent = candidates.some(c => c.priority === 4) &&
    !packet.memory.some(e => e.round === raw.round && (e.source ?? memorySource(e)) === "statement");
  if (context.estimated > budget || missedCurrent) context.blocked = true;
  return { packet, context };
}
