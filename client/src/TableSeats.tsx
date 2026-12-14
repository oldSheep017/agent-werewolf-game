import type { View } from "./view-types";
import { ROLE_NAMES as roles } from "../../shared/boards";
import { cardImage } from "./IdentityCards";
import { expressionFor } from "./portraits";
import { Avatar, agentLabel } from "./Avatar";
import { publicViewpoint } from "./viewpoint";

export const SEAT_POSITIONS: Record<number, [number, number][]> = {
  6: [[50, 17], [85, 34], [85, 66], [50, 80], [15, 66], [15, 34]],
  9: [
    [39, 18], [61, 18], [84, 31], [86, 57], [71, 77],
    [50, 81], [29, 77], [14, 57], [16, 31],
  ],
  12: [
    [42, 17], [58, 17], [75, 21], [88, 37], [88, 61], [75, 77],
    [58, 80], [42, 80], [25, 77], [12, 61], [12, 37], [25, 21],
  ],
};
function seatSide([x, y]: [number, number]): "n" | "s" | "e" | "w" {
  if (y < 32) return "n";
  if (y > 68) return "s";
  return x >= 50 ? "e" : "w";
}

type Props = {
  v: Pick<View, "players" | "events" | "stage" | "activeId" | "taskKind" | "sheriff">;
  balloting: boolean;
  showViews?: boolean;
  showNames?: boolean;
  speakerId?: string;
  previous: boolean;
  namedIds: ReadonlySet<string>;
  runoffIds: ReadonlySet<string>;
  bombFx: { from: string; to: string } | null;
  onSelect: (id: string) => void;
};

export function TableSeats({ v, showNames = true, showViews = true, balloting, speakerId, previous, namedIds, runoffIds, bombFx, onSelect }: Props) {
  return v.players.map((p, i) => {
    const positions =
      SEAT_POSITIONS[v.players.length] ?? SEAT_POSITIONS[6];
    const isActive = p.alive && v.activeId === p.id && !previous && (!speakerId || speakerId === p.id);
    const acting = isActive && balloting;
    const seat = p.seat ?? i + 1;
    const position = positions[seat - 1];
    const side = seatSide(position);
    const speeches = v.events.filter(e => (e.type === "speech" || e.type === "lastWords") && e.playerId === p.id && e.audience === "public");
    const byRound = [...new Set(speeches.map(e => e.round))].sort((a, b) => b - a);
    const stance = speeches.length ? publicViewpoint(speeches[speeches.length - 1].text) : "";
    const stanceVisible = showViews && stance !== "" && stance !== "观点未明确";
    return (
      <button
        key={p.id}
        onClick={() => onSelect(p.id)}
        style={
          {
            left: position[0] + "%",
            top: position[1] + "%",
            "--person": p.color,
          } as React.CSSProperties
        }
        className={
          "player player-" +
          i +
          " label-" +
          side +
          (p.role
            ? ` identity-known role-${p.role}`
            : " identity-hidden") +
          (isActive ? " active" : "") +
          (acting ? " is-acting" : "") +
          (speakerId === p.id ? " is-speaking" : "") +
          (namedIds.has(p.id) ? " is-named" : "") +
          (runoffIds.has(p.id) ? " is-voted" : "") +
          (bombFx && (p.id === bombFx.from || p.id === bombFx.to) ? " is-bombed" : "") +
          (!p.alive ? " eliminated" : "")
        }
        data-role={p.role ?? "hidden"}
        data-side={side}
        data-half={position[1] < 50 ? "top" : "bottom"}
        aria-label={`${p.name}，${p.role ? roles[p.role] : "身份未公开"}，${p.alive ? "存活" : "已淘汰"}${stanceVisible ? `，公开观点${stance}` : ""}，查看身份卡与记录`}
      >
        <div className="player-portrait">
          <Avatar
            name={p.portrait ?? p.name}
            expression={expressionFor(v.stage, speakerId === p.id, previous)}
            agent={p.agent}
            index={i}
            color={p.color}
            dead={!p.alive}
          />
          {p.role && (
            <span className="player-role-card" aria-hidden="true">
              <img src={cardImage(p.role)} alt="" />
            </span>
          )}
          {v.sheriff === p.id && (
            <span className="sheriff-badge" title="警长 · 选票计 1.5 票">
              警
            </span>
          )}
        </div>
        <div className="cast-label">
          {acting && (
            <span className="seat-action">
              {v.taskKind === "sheriffVote" ? "正在投警长" : "正在封存选票"}
            </span>
          )}
          <span className="seat-plaque">
            <b>{String(seat).padStart(2, "0")}</b>{p.name}
          </span>
          {v.stage === "finished" && p.role && <span className="player-role-name">{roles[p.role]}</span>}
        </div>
        {(showNames || showViews) && <span className="viewpoint-history" role="tooltip">
          {showNames && <strong className="viewpoint-model">{agentLabel(p, i)}</strong>}
          {showViews && <><strong>公开观点时间轴</strong>
          {byRound.length ? byRound.map(round => {
            const item = speeches.filter(e => e.round === round).at(-1)!;
            return <span className="viewpoint-history-item" key={round}><b>第 {round} 天</b><span>{publicViewpoint(item.text)}</span></span>;
          }) : <span>暂无公开发言</span>}
          <small>根据公开发言提取，不代表真实想法</small></>}
        </span>}
      </button>
    );
  });
}
