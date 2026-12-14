import { useState } from "react";
import { bustFor, portraitUrl, type Expression } from "./portraits";
import type { View } from "./view-types";
import type { SeatMention } from "./speech-mark";
import { BRANDS, LEGACY_BRANDS, type AgentSpec } from "../../shared/agents";

function brandFor(agent: AgentSpec | undefined, index: number) {
  return BRANDS[agent?.brand ?? LEGACY_BRANDS[index] ?? "openai"];
}
export function agentLabel(player: View["players"][number], index: number) {
  return player.agent?.label ?? brandFor(undefined, index).name;
}
export function Avatar({
  agent,
  index,
  color,
  name,
  expression = "idle",
  dead = false,
  profile = false,
}: {
  agent?: AgentSpec;
  index: number;
  color: string;
  name: string;
  expression?: Expression;
  dead?: boolean;
  profile?: boolean;
}) {
  const brand = brandFor(agent, index);
  const [failed, setFailed] = useState<string>();
  const bust = profile ? bustFor(name) : undefined;
  const avatar = portraitUrl(name, expression);
  const showBust = bust?.url && bust.url !== failed && avatar !== failed;
  const face = showBust ? bust.url : avatar;
  if (face && face !== failed) {
    return (
      <div className={"portrait cast-avatar" + (showBust ? " profile-bust" : "") + (dead ? " dead" : "")} aria-hidden="true">
        <img className="cast-face" style={showBust && bust.flip ? { transform: "scaleX(-1)" } : undefined}
          onError={() => setFailed(face)} src={face} alt="" draggable={false} />
        <img className="model-badge" src={`/icons/brands/${brand.icon}.svg`}
          style={{ background: brand.background }} alt="" draggable={false} />
      </div>
    );
  }
  return (
    <div
      className={"portrait agent-avatar" + (dead ? " dead" : "")}
      style={
        {
          background: brand.background,
          "--agent-accent": color,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <img src={`/icons/brands/${brand.icon}.svg`} alt="" draggable={false} />
    </div>
  );
}
export function seatMentions(players: View["players"]): SeatMention[] {
  return players.map((player, index) => {
    const seat = player.seat ?? index + 1;
    const brand = brandFor(player.agent, index);
    const aliases = [`${seat}号玩家`, `${seat}号`];
    if (seat < 10) aliases.push(`0${seat}号`);
    if (player.name) aliases.push(player.name);
    return { id: player.id, aliases, icon: portraitUrl(player.portrait ?? player.name) ?? `/icons/brands/${brand.icon}.svg`, background: brand.background };
  });
}
