import type { ReactNode } from "react";

export type EmphasisPart = { kind: "text" | "em"; text: string };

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

export function Emphasized({ text }: { text: string }): ReactNode {
  return emphasizeParts(text).map((part, index) =>
    part.kind === "em" ? (
      <strong key={index} className="speech-em">
        {part.text}
      </strong>
    ) : (
      <span key={index}>{part.text}</span>
    ),
  );
}
