// Row-major order of the 4 × 3 cast sheets. Seats and model assignments change each game.
export const portraits = new Map([
  ["温蒂", "wendy"], ["乔伊", "joey"], ["崔西", "tracy"], ["肖恩", "sean"],
  ["卢克", "luke"], ["贝拉", "bella"], ["艾伦", "allen"], ["休伊", "hugh"],
  ["杰西", "jessie"], ["苏珊", "susan"], ["琳赛", "lindsay"], ["盖文", "gavin"],
]);

export type Expression = "idle" | "speaking" | "night";

export function portraitUrl(name: string, expression: Expression | "bust" | "idle-bust" = "idle") {
  if (/^[a-f0-9]{64}$/.test(name)) return `/api/portraits/${name}`;
  const slug = portraits.get(name);
  return slug ? `/cast/${slug}-${expression}.webp` : undefined;
}

export function bustFor(name: string, expression: Expression = "idle") {
  return {
    url: portraitUrl(name, expression === "speaking" ? "bust" : "idle-bust"),
    flip: name === "肖恩",
  };
}

export function expressionFor(stage: string, speaking: boolean, previous = false): Expression {
  if (stage === "night") return "night";
  return speaking ? speechExpression(previous) : "idle";
}

export function speechExpression(previous: boolean): Expression {
  return previous ? "idle" : "speaking";
}
