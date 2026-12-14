import type { Monologue } from "../../server/engine";
import type { View } from "./view-types";
import { Avatar } from "./Avatar";
import { naturalSeats } from "./viewpoint";

export function Monologues({view, god, seeking, tasks, playerId}: {
  view: View; god: boolean; seeking: boolean; tasks: Record<string,string>; playerId?: string;
}) {
  if (!god) return null;
  if (seeking) return <p className="profile-empty">正在定位回放…</p>;
  const lines = (view.privateState?.monologues ?? []).filter(m => !playerId || m.playerId === playerId);
  const byId = new Map(view.events.map(e => [e.id, e]));
  return <section className="inner-lines" aria-label="内心独白">
    <small>仅上帝可见 · {view.mode === "demo" ? "演示台词" : "人物自述"} · 情绪根据行动前的经历估算</small>
    {!lines.length && <p className="profile-empty">{view.stage === "finished" ? "这局没有收录独白。" : "当前进度暂无独白，行动完成后会在这里显示。"}</p>}
    {lines.map((m,i) => {
      const index = view.players.findIndex(x => x.id === m.playerId);
      const player = view.players[index];
      const e = byId.get(m.eventId);
      if (!player || !e || e.playerId !== m.playerId) return null;
      const mood = m.emotion;
      const previous = playerId && i > 0 ? lines[i-1].emotion : undefined;
      return <article key={m.eventId}>
        <header>
          {!playerId && <Avatar name={player.portrait ?? player.name} index={index} agent={player.agent} color={player.color} />}
          <div><strong>{player.seat ?? index+1} 号 · {player.name}</strong>
            <small>第 {m.round} {m.stage === "night" ? "夜" : "日"} · {tasks[m.kind]}</small>
          </div>
          {mood && <span className="mood-tag" data-mood={mood.mood} aria-label={`${mood.mood}，强度 ${mood.intensity}/100`}>
            {mood.mood}{mood.intensity > 0 && <b>{mood.intensity}</b>}
          </span>}
        </header>
        {m.text && <AsideLine line={m} />}
        {mood && (mood.cause || previous && previous.mood !== mood.mood) && <div className="mood-cause">
          {previous && previous.mood !== mood.mood && <span>{previous.mood} → {mood.mood}</span>}
          {mood.since && mood.since < m.round ? `第 ${mood.since} 轮 · ` : ""}{mood.cause ?? "情绪已平复"}
        </div>}
        {["speech","lastWords","wolfDiscuss"].includes(e.type) && <details>
          <summary>对照{e.type === "wolfDiscuss" ? "狼队私聊" : "公开发言"}</summary>
          <p>{naturalSeats(e.text)}</p>
        </details>}
      </article>;
    })}
  </section>;
}

export function AsideLine({line}: {line: Monologue}) {
  return <div className="inner-quote"><span aria-hidden="true">☾</span>
    <span>{line.emotion && line.emotion.intensity > 0 && <b className="mood-inline">{line.emotion.mood}</b>}
      {line.text && <>「{naturalSeats(line.text)}」</>}</span></div>;
}
