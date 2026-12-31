import type { ReactNode } from "react";

export type EmphasisPart = { kind: "text" | "em"; text: string };
export type SeatMention = { id: string; aliases: string[]; icon?: string; background?: string };

type MentionSlice = { kind: "text" | "mention"; text: string; id?: string };

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// 座位号和人名按字面匹配。长的称呼优先，避免「4号」吃掉「4号玩家」，也避免「14号」误中「4号」。
export function splitMentions(text: string, seats: SeatMention[]): MentionSlice[] {
  const aliases = seats
    .flatMap((seat) => seat.aliases.filter(Boolean).map((alias) => ({ id: seat.id, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);
  if (!aliases.length || !text) return [{ kind: "text", text }];
  const pattern = new RegExp(`(?<!\\d)[@＠]?(${aliases.map((item) => escapeRegExp(item.alias)).join("|")})`, "g");
  const byAlias = new Map(aliases.map((item) => [item.alias, item.id]));
  const parts: MentionSlice[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ kind: "text", text: text.slice(last, index) });
    parts.push({ kind: "mention", text: match[1], id: byAlias.get(match[1]) });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return mergeSamePerson(parts.length ? parts : [{ kind: "text", text }]);
}

// 「2号休伊」会先命中座号再命中名字。同一人紧挨着，或中间只有空白，合成一处。
function mergeSamePerson(parts: MentionSlice[]) {
  const merged: MentionSlice[] = [];
  for (const part of parts) {
    const previous = merged.at(-1);
    if (part.kind === "mention" && previous?.kind === "mention" && previous.id && previous.id === part.id) {
      previous.text += part.text;
      continue;
    }
    const gap = merged.at(-1);
    const mention = merged.at(-2);
    if (
      part.kind === "mention" &&
      gap?.kind === "text" &&
      /^\s+$/.test(gap.text) &&
      mention?.kind === "mention" &&
      mention.id &&
      mention.id === part.id
    ) {
      mention.text += gap.text + part.text;
      merged.pop();
      continue;
    }
    merged.push(part);
  }
  return merged;
}

export function mentionedIds(text: string, seats: SeatMention[]) {
  return [...new Set(splitMentions(text, seats).flatMap((part) => (part.kind === "mention" && part.id ? [part.id] : [])))];
}

// 半角 * 与全角 ＊ 等成对星号都当作强调。未闭合的标记保持原文；行首 # 标题记号去掉。
const EMPHASIS_STAR = /[\u002A\uFF0A\u2217\uFE61\u204E]/g;

export function emphasizeParts(raw: string): EmphasisPart[] {
  const text = raw.replace(/^#{1,6}\s+/gm, "").replace(EMPHASIS_STAR, "*");
  const parts: EmphasisPart[] = [];
  const pattern = /\*\*([^*\n]+)\*\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ kind: "text", text: text.slice(last, index) });
    parts.push({ kind: "em", text: match[1] });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

export type MentionProps = { seats: SeatMention[]; onSelect: (id: string) => void };
type SpeechProps = { text: string; mentions?: MentionProps };

function Mentioned({ text, mentions }: SpeechProps) {
  if (!mentions?.seats.length) return text;
  const { seats, onSelect } = mentions;
  const faces = new Map(seats.map((seat) => [seat.id, seat]));
  return splitMentions(text, seats).map((part, index) => {
    if (part.kind !== "mention" || !part.id) return <span key={index}>{part.text}</span>;
    const id = part.id;
    const face = faces.get(id);
    return (
      <button key={index} type="button" className="seat-mention"
        aria-label={`查看${part.text}的身份卡与记录`} onClick={() => onSelect(id)}>
        <span className="seat-mention-face" style={{ background: face?.background ?? "#efe6d4" }}>
          {face?.icon && <img src={face.icon} alt="" draggable={false} />}
        </span>
        <span className="seat-mention-text">@{part.text}</span>
      </button>
    );
  });
}

export function Emphasized({ text, mentions }: SpeechProps): ReactNode {
  return emphasizeParts(text).map((part, index) =>
    part.kind === "em" ? (
      <strong key={index} className="speech-em">
        <Mentioned text={part.text} mentions={mentions} />
      </strong>
    ) : (
      <Mentioned key={index} text={part.text} mentions={mentions} />
    ),
  );
}
