import { useLayoutEffect, useRef, useState } from "react";
import { curvedArrow, openBallot, type BallotEvent, type Point } from "./vote-flow";

export type VoteSeat = {
  id: string;
  name: string;
  color: string;
  seat: number;
  x: number;
  y: number;
};

// 席位色偏淡。箭头保留色相，把饱和度抬到能从桌面毡布上分开。
function arrowColor(hex: string) {
  const raw = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return hex;
  const value = Number.parseInt(raw, 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  if (!delta) return hex;
  let hue = max === red ? ((green - blue) / delta) % 6 : max === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  const light = (max + min) / 2 / 255;
  const saturation = delta / (1 - Math.abs(2 * light - 1)) / 255;
  const nextSaturation = Math.min(0.92, Math.max(0.78, saturation * 2.15));
  const nextLight = Math.min(0.5, Math.max(0.4, light * 0.78));
  const q = nextLight < 0.5 ? nextLight * (1 + nextSaturation) : nextLight + nextSaturation - nextLight * nextSaturation;
  const p = 2 * nextLight - q;
  const channel = (t: number) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    const mixed = x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p;
    return Math.round(mixed * 255).toString(16).padStart(2, "0");
  };
  const turn = hue / 360;
  return `#${channel(turn + 1 / 3)}${channel(turn)}${channel(turn - 1 / 3)}`;
}

// 尾细头粗的弧形票箭头。坐标跟席位百分比同一套，画在圆桌上层、聚光对话之下。
export function VoteFlow({
  events,
  god,
  seats,
}: {
  events: BallotEvent[];
  god: boolean;
  seats: VoteSeat[];
}) {
  const ballot = openBallot(events, god);
  const host = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, radius: 0 });
  const visible = !!ballot?.cast.length;
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const portrait = el.parentElement?.querySelector(".player-portrait");
    const read = () => setSize({
      w: el.clientWidth, h: el.clientHeight,
      radius: (portrait?.getBoundingClientRect().width ?? 56) / 2,
    });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    if (portrait) observer.observe(portrait);
    return () => observer.disconnect();
  }, [visible]);
  if (!ballot?.cast.length) return null;
  const byId = new Map(seats.map((seat) => [seat.id, seat]));
  const groups = new Map<string, typeof ballot.cast>();
  for (const vote of ballot.cast) {
    const list = groups.get(vote.targetId) ?? [];
    list.push(vote);
    groups.set(vote.targetId, list);
  }
  const center = { x: size.w / 2, y: size.h * 0.46 };
  const arrows = size.w
    ? ballot.cast.flatMap((vote) => {
        const voter = byId.get(vote.voterId);
        const target = byId.get(vote.targetId);
        if (!voter || !target) return [];
        const lane = groups.get(vote.targetId)?.indexOf(vote) ?? 0;
        const lanes = groups.get(vote.targetId)?.length ?? 1;
        const mutual = ballot.cast.some(
          (other) => other.voterId === vote.targetId && other.targetId === vote.voterId,
        );
        const from: Point = { x: (voter.x / 100) * size.w, y: (voter.y / 100) * size.h };
        const to: Point = { x: (target.x / 100) * size.w, y: (target.y / 100) * size.h };
        const shape = curvedArrow(from, to, center, lane, lanes, mutual, size.radius);
        if (!shape) return [];
        const seatNo = String(voter.seat).padStart(2, "0");
        const targetNo = String(target.seat).padStart(2, "0");
        return [{ ...shape, color: arrowColor(voter.color), label: `${seatNo} ${voter.name} 投给 ${targetNo} ${target.name}` }];
      })
    : [];
  const caption = arrows.length
    ? `${ballot.runoff ? "第二轮" : "本轮"}票型：${arrows.map((arrow) => arrow.label).join("，")}`
    : "";
  return (
    <svg
      ref={host}
      className="vote-flow"
      viewBox={size.w ? `0 0 ${size.w} ${size.h}` : undefined}
      role="img"
      aria-label={caption || "票型箭头"}
    >
      <title>{caption || "票型箭头"}</title>
      <defs>
        {arrows.map((arrow, index) => (
          <linearGradient
            key={arrow.label}
            id={`vote-arrow-${index}`}
            gradientUnits="userSpaceOnUse"
            x1={arrow.from.x}
            y1={arrow.from.y}
            x2={arrow.tip.x}
            y2={arrow.tip.y}
          >
            <stop offset="0" stopColor={arrow.color} stopOpacity="0.94" />
            <stop offset="0.45" stopColor={arrow.color} stopOpacity="1" />
            <stop offset="1" stopColor={arrow.color} stopOpacity="1" />
          </linearGradient>
        ))}
      </defs>
      {arrows.map((arrow, index) => (
        <path
          key={arrow.label}
          d={arrow.d}
          fill={`url(#vote-arrow-${index})`}
          stroke="#fffaf0"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
