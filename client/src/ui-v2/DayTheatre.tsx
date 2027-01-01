import { useState } from "react";
import { Avatar, agentLabel } from "../Avatar";
import { cardImage } from "../IdentityCards";
import { portraitUrl } from "../portraits";
import { publicViewpoint } from "../viewpoint";
import type { View } from "../view-types";
import { ROLE_NAMES } from "../../../shared/boards";

export type TheatrePlayer = View["players"][number];
export type TheatreEvent = View["events"][number];

export function dayTheatreEnabled(uiV2: boolean, stage: View["stage"], scene: string, immersive: boolean) {
  // Voting and settlement retain their proven stage layouts. Night has its own
  // viewer-aware theatre; ready shares the daytime seating layout.
  return uiV2 && !immersive && scene === "day" && (stage === "day" || stage === "ready");
}

export function seatColumns(size: number) {
  return size === 6 ? 6 : size === 9 ? 5 : 6;
}

export function visibleDayTab(tab: string, enabled: boolean) {
  if (enabled) return tab;
  return tab === "speech" || tab === "round" ? "record" : tab;
}

/** Completed public lines only, in the selected frame/round; no private fallback. */
export function latestPublicSpeech(v: Pick<View, "events" | "round" | "stage">) {
  if (v.stage !== "day") return undefined;
  for(let i=v.events.length-1;i>=0;i--){
    const e=v.events[i];
    if(e.round===v.round&&e.audience==="public"&&e.playerId&&(e.type==="speech"||e.type==="lastWords"))return e;
  }
  return undefined;
}

type RailProps = {
  v: Pick<View, "players" | "events" | "sheriff" | "activeId" | "stage">;
  god: boolean;
  night?: boolean;
  art: boolean;
  showNames: boolean;
  showViews: boolean;
  speakerId?: string;
  speakerStatus?: string;
  namedIds: ReadonlySet<string>;
  onSelect: (id: string) => void;
};

function CastFigure({player, index, art}: {player: TheatrePlayer; index: number; art: boolean}) {
  const [failed, setFailed] = useState<string>();
  const name = player.portrait ?? player.name;
  const src = art ? portraitUrl(name, "idle-bust") : undefined;
  return src && src !== failed
    ? <img className="moon-cast-bust" src={src} alt="" draggable={false} onError={() => setFailed(src)} />
    : <Avatar name={name} agent={player.agent} index={index} color={player.color} dead={!player.alive} />;
}

export function DayCastRail({v, god, night = false, art, showNames, showViews, speakerId, speakerStatus, namedIds, onSelect}: RailProps) {
  const publicLines = new Map<string, TheatreEvent>();
  if (showViews) for (const e of v.events) {
    if(e.audience==="public"&&e.playerId&&(e.type==="speech"||e.type==="lastWords"))publicLines.set(e.playerId,e);
  }
  return <section className="moon-cast-rail" aria-label={v.players.length + " 人席位名册"} data-count={v.players.length}
    style={{"--rail-columns": seatColumns(v.players.length)} as React.CSSProperties}>
    {v.players.map((p,i) => {
      const seat = p.seat ?? i + 1;
      const speaking = p.id === speakerId && (!night || god);
      const named = !speaking && (!night || god) && namedIds.has(p.id);
      const active = p.id === v.activeId && (!night || god) && p.alive;
      const role = god ? p.role : undefined;
      const badge = v.sheriff === p.id;
      const action = speaking ? speakerStatus || "发言" : active ? "当前行动" : named && p.alive ? "被点名" : "";
      const latest = publicLines.get(p.id);
      const stance = latest ? publicViewpoint(latest.text) : "";
      const label = `${String(seat).padStart(2,"0")} ${p.name}`;
      const status = [!p.alive ? "出局" : "在场", badge ? "警长" : "", role ? ROLE_NAMES[role] : "", action].filter(Boolean).join(" · ");
      return <button type="button" key={p.id} className="moon-cast-seat" data-alive={p.alive} data-speaker={speaking}
        data-named={named} data-active={active} title={[label,status,showNames?agentLabel(p,i):"",stance].filter(Boolean).join(" · ")}
        aria-label={label+"，"+status+"，查看身份卡与记录"} onClick={()=>onSelect(p.id)}>
        <span className="moon-cast-figure">
          <CastFigure player={p} index={i} art={art}/>
          {role && (night ? <span className="moon-night-role-card" data-role={role}><img src={cardImage(role)} alt=""/><strong>{ROLE_NAMES[role]}</strong></span> : <img className="moon-cast-role" src={cardImage(role)} alt={ROLE_NAMES[role]}/>)}
          {badge && !night && <span className="moon-cast-badge">警长</span>}
          {!p.alive && <span className="moon-cast-out">出局</span>}
        </span>
        <span className="moon-cast-name"><b>{String(seat).padStart(2,"0")}</b> {p.name}</span>
        {night && <span className="moon-night-seat-status">{badge && <span className="moon-night-badge">◆ 警长</span>}</span>}
        {action && p.alive && <span className="moon-cast-action">{action}</span>}
      </button>;
    })}
  </section>;
}
