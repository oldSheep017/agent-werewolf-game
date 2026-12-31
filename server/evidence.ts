import type { Packet } from "./engine";
import { isWolf } from "../shared/victory";

// Links are prompts to compare two public events, never a verdict on a speaker.
// Compute before compression. Keep all player-authored wording in user memory.
type Check = {
  kind: "timing" | "inference" | "certainty" | "quote";
  eventId: number;
  relatedId: number;
};
export type Claim = {
  from: string;
  target: string;
  side: "good" | "wolf";
  eventId: number;
};

export function sourceChecks(
  log: Packet["memory"],
  reports: Claim[],
  round: number
) {
  const checks: Check[] = [];
  let caution: Packet["memory"][number] | undefined;
  // Use the most recent report *at the time of the reply*. A repeated
  // accusation in last words must not move the original past its rebuttal.
  const spoken = new Map<string, { id: number; text: string }[]>();
  const normalize = (s: string) =>
    s.normalize("NFKC").replace(/[\s\p{P}*]/gu, "");
  let next = 0;
  const prior = new Map<string, Claim>();
  for (const e of log) {
    if (
      e.audience !== "public" ||
      !e.playerId ||
      !["speech", "lastWords"].includes(e.type) ||
      e.round < round - 1
    )
      continue;
    const text = e.text.replace(/[\s*]/gu, "");
    // A mismatch may be a paraphrase. Link back for inspection without
    // treating the quoted statement as fact or requiring a correction.
    for (const m of text.matchAll(
      /(?<!\d)(1[0-2]|[1-9])号(?:玩家)?[，,]?(?:你)?(?:刚才|刚刚)?(?:说|提到|讲过)[：:]?[“「"]([^”」"]{4,60})[”」"]/gu
    )) {
      const rows = spoken.get("p" + m[1]);
      if (
        rows?.length &&
        e.playerId !== "p" + m[1] &&
        !rows.some((x) => x.text.includes(normalize(m[2])))
      )
        checks.push({
          kind: "quote",
          eventId: e.id,
          relatedId: rows.at(-1)!.id,
        });
    }
    const own = spoken.get(e.playerId) ?? [];
    own.push({ id: e.id, text: normalize(text) });
    spoken.set(e.playerId, own);
    const bare = text.replace(
      /“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|'[^']*'/gu,
      "…"
    );
    if (
      caution?.round === e.round &&
      caution.playerId !== e.playerId &&
      /被救|银水|救人|铁定不做好/.test(bare) &&
      /(?:都|全).{0,6}(?:可疑|怀疑)|铁定不做好|都是狼/.test(bare)
    )
      checks.push({ kind: "certainty", eventId: e.id, relatedId: caution.id });
    if (
      /(?:被救|银水|救过).{0,12}(?:不做铁好|不代表好人|未必是好人)/.test(bare)
    )
      caution = e;
    while (next < reports.length && reports[next].eventId < e.id) {
      const r = reports[next++];
      prior.set(r.from + ":" + r.target, r);
    }
    for (const r of prior.values()) {
      if (r.side !== "wolf" || e.playerId === r.from) continue;
      const number = r.from.slice(1);
      const addresses = [...bare.matchAll(/(?<!\d)(1[0-2]|[1-9])号/gu)].some(
        (m) => m[1] === number
      );
      if (!addresses) continue;
      if (
        r.target === e.playerId &&
        /(?:今天|白天).{0,5}(?:查验|验)我/.test(bare)
      )
        checks.push({ kind: "timing", eventId: e.id, relatedId: r.eventId });
      else if (/洗白|狼坑推演|打包|推论链|护.{1,3}号|帮.{1,3}号说话/.test(text))
        checks.push({ kind: "inference", eventId: e.id, relatedId: r.eventId });
    }
  }
  return checks.slice(-3);
}

export function evidenceBrief(p: Packet) {
  if (
    isWolf(p.player.role) ||
    !["speak", "vote", "lastWords", "potion"].includes(p.task.type)
  )
    return "";
  const hints = [
    "先核对规则、裁判记录和本人亲历，再看有出处的报验、已揭投票和独立反证，最后才看语气、急迫感和措辞。反驳要对照原话，重复转述不增加证据。",
  ];
  if (p.player.role === "seer" && p.cognition?.ownResults?.length)
    hints.push(
      "私下区分夜里验出的阵营与白天猜的同伴关系。公开可藏验或佯报，猜错同伴关系不改变夜验。"
    );
  const reports = p.cognition?.reports ?? [];
  if (reports.length)
    hints.push(
      "报验只代表该席说法。金水报好，查杀报狼。首夜先查验再发言，不能用白天表现倒推选验动机；查验不含队友关系。"
    );
  const checks = p.goodRead?.sourceChecks ?? [];
  for (const c of checks) {
    if (
      ![c.relatedId, c.eventId].every((id) => p.memory.some((e) => e.id === id))
    )
      continue;
    const question =
      c.kind === "quote"
        ? "引语与近期原文未逐字匹配，可能是概括，先查上下文"
        : c.kind === "timing"
        ? "核对原话说的是哪一夜查验，白天公布不等于白天查验"
        : c.kind === "certainty"
        ? "核对是否把「未必是好人」曲解成「一定可疑」"
        : "分清质疑的是验人记录还是附带的站队推测";
    hints.push(
      "对照原话#" + c.relatedId + "和后文#" + c.eventId + "，" + question + "。"
    );
  }
  if (
    p.cognition?.reports?.some(
      (r) =>
        r.claimed === "wolf" &&
        p.roster.some((x) => x.alive && x.id === r.targetId)
    )
  ) {
    hints.push(
      "首夜可以验到狼。报验本身仍可能是诈术，但附带的狼坑猜错、说话急都不能单独推翻报验。"
    );
    if (p.goodRead?.unopposed.length) {
      hints.push(
        "对照两种风险：真预出局后谁获利、假预带走好人后谁获利。也可反投报验者，区分能动摇查验的证据与态度分歧。"
      );
    }
  }
  return hints.join("");
}
