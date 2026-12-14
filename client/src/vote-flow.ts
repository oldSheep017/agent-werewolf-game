// 桌面票型：只使用当前帧已经可见的选票。
// 普通观战要等「votes」揭晓；上帝视角在封存过程中可以逐票看到。
// 进入下一夜或新一轮投票后，上一轮箭头收起。

export type BallotEvent = {
  type: string;
  round?: number;
  playerId?: string;
  data?: unknown;
};

export type OpenBallot = {
  round: number;
  runoff: boolean;
  cast: { voterId: string; targetId: string }[];
  abstain: string[];
};

type VoteMap = Map<string, string | null>;

function pack(round: number, runoff: boolean, votes: VoteMap): OpenBallot {
  const cast: OpenBallot["cast"] = [];
  const abstain: string[] = [];
  for (const [voterId, targetId] of votes) {
    if (targetId) cast.push({ voterId, targetId });
    else abstain.push(voterId);
  }
  return { round, runoff, cast, abstain };
}

export function openBallot(events: BallotEvent[], god: boolean): OpenBallot | null {
  let published: OpenBallot | null = null;
  const draft: VoteMap = new Map();
  let drafting = false;
  for (const event of events) {
    if (event.type === "night" || event.type === "dawn") {
      published = null;
      draft.clear();
      drafting = false;
      continue;
    }
    if (event.type === "voting") {
      published = null;
      draft.clear();
      drafting = true;
      continue;
    }
    if (event.type === "sealedVote" && god && drafting && event.playerId) {
      const target = (event.data as { targetId?: string | null } | undefined)?.targetId ?? null;
      draft.set(event.playerId, target);
      continue;
    }
    if (event.type === "votes") {
      const data = event.data as { votes?: Record<string, string | null>; runoff?: boolean } | undefined;
      published = pack(event.round ?? 0, !!data?.runoff, new Map(Object.entries(data?.votes ?? {})));
      draft.clear();
      drafting = false;
    }
  }
  if (published && (published.cast.length || published.abstain.length)) return published;
  if (god && drafting && draft.size) return pack(0, false, draft);
  return null;
}

export type Point = { x: number; y: number };

const TAIL_WIDTH = 2.6;
const NECK_WIDTH = 14;
const HEAD_WIDTH = 24;
const HEAD_LENGTH = 22;

function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}
function sub(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}
function mul(a: Point, s: number): Point {
  return { x: a.x * s, y: a.y * s };
}
function length(a: Point) {
  return Math.hypot(a.x, a.y);
}
function norm(a: Point): Point {
  const span = length(a) || 1;
  return mul(a, 1 / span);
}
function perp(a: Point): Point {
  return { x: -a.y, y: a.x };
}
function quad(a: Point, b: Point, c: Point, t: number): Point {
  const u = 1 - t;
  return add(add(mul(a, u * u), mul(b, 2 * u * t)), mul(c, t * t));
}
function quadTangent(a: Point, b: Point, c: Point, t: number): Point {
  return add(mul(sub(b, a), 2 * (1 - t)), mul(sub(c, b), 2 * t));
}

// 单向票弯向远离桌心的一侧。互投时各自沿行进方向的左侧弯出，两条弧落到弦线两侧。
function controlFor(
  from: Point,
  to: Point,
  center: Point,
  lane: number,
  lanes: number,
  mutual: boolean,
): Point {
  const chord = sub(to, from);
  const mid = mul(add(from, to), 0.5);
  const side = perp(norm(chord));
  const dist = length(chord);
  const laneShift = (lane - (lanes - 1) / 2) * 22;
  if (mutual) {
    const bow = Math.max(78, Math.min(136, dist * 0.36));
    return add(mid, mul(side, bow + laneShift));
  }
  const bow = Math.max(46, Math.min(108, dist * 0.22));
  const toward = sub(center, mid);
  const away = side.x * toward.x + side.y * toward.y > 0 ? -1 : 1;
  return add(mid, mul(side, away * bow + laneShift));
}

export function curvedArrow(
  from: Point,
  to: Point,
  center: Point,
  lane = 0,
  lanes = 1,
  mutual = false,
  radius = 28,
) {
  const dist = length(sub(to, from));
  if (dist < 24) return null;
  const aimSide = perp(norm(sub(to, from)));
  const spread = mutual ? 18 : (lane - (lanes - 1) / 2) * 11;
  const aim = add(to, mul(aimSide, spread));
  const control = controlFor(from, aim, center, lane, lanes, mutual);
  const steps = 36;
  const samples: { p: Point; t: number; along: number }[] = [];
  let along = 0;
  let prev = quad(from, control, aim, 0);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = quad(from, control, aim, t);
    if (i) along += length(sub(p, prev));
    samples.push({ p, t, along });
    prev = p;
  }
  // The first and last visible points must clear the actual portraits, even
  // on short, strongly curved routes between two adjacent seats.
  const headLength = Math.min(HEAD_LENGTH, Math.max(7, (dist - 2 * radius) * .4));
  const kept = samples.filter(({ p }) =>
    length(sub(p, from)) >= radius + 3 && length(sub(p, to)) >= radius + 2 + headLength
  );
  if (kept.length < 2) return null;
  const span = kept[kept.length - 1].along - kept[0].along || 1;
  const headWidth = HEAD_WIDTH * headLength / HEAD_LENGTH;
  const neckWidth = Math.min(NECK_WIDTH, headWidth * .6);
  const left: Point[] = [];
  const right: Point[] = [];
  for (const sample of kept) {
    const tangent = norm(quadTangent(from, control, aim, sample.t));
    const side = perp(tangent);
    const local = (sample.along - kept[0].along) / span;
    const width = TAIL_WIDTH + (neckWidth - TAIL_WIDTH) * Math.pow(local, 0.72);
    left.push(add(sample.p, mul(side, width / 2)));
    right.push(add(sample.p, mul(side, -width / 2)));
  }
  const crest = kept[Math.floor(kept.length / 2)].p;
  const last = kept[kept.length - 1];
  const dir = norm(quadTangent(from, control, aim, last.t));
  const side = perp(dir);
  const neck = last.p;
  const tip = add(neck, mul(dir, headLength));
  const baseLeft = add(neck, mul(side, headWidth / 2));
  const baseRight = add(neck, mul(side, -headWidth / 2));
  const nums = (point: Point) => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
  const d = [
    `M ${nums(left[0])}`,
    ...left.slice(1).map((point) => `L ${nums(point)}`),
    `L ${nums(baseLeft)}`,
    `L ${nums(tip)}`,
    `L ${nums(baseRight)}`,
    ...right.reverse().map((point) => `L ${nums(point)}`),
    "Z",
  ].join(" ");
  return {
    d,
    from: kept[0].p,
    crest,
    tip,
    tailWidth: TAIL_WIDTH,
    headWidth,
  };
}
