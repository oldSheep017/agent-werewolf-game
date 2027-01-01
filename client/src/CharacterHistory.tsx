import { useEffect, useState } from "react";
import type { History, Memory } from "../../shared/character-history";
import type { Character } from "../../shared/characters";
import { api } from "./api";
import { galleryPortrait } from "./portraits";
import { CharacterRelationshipPreview } from "./ui-v2/CharacterWorkspace";

export function CharacterHistory({ id, people, journal, preview }: { id: string; people: Character[]; journal: boolean; preview?: { onSelect: (id: string) => void; onRead: () => void } }) {
  const [history, setHistory] = useState<History>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<History>("character-history?id=" + encodeURIComponent(id))
      .then(data => { if (active) setHistory(data); })
      .catch(() => { if (active) setError("暂时无法读取人物经历。"); });
    return () => { active = false; };
  }, [id]);
  if (!history) return <p role="status">{error || "正在翻阅手札…"}</p>;
  return preview ? <CharacterRelationshipPreview history={history} people={people} {...preview}/>
    : <HistoryPage history={history} people={people} journal={journal} />;
}

export function HistoryPage({ history, people, journal }: { history: History; people: Character[]; journal: boolean }) {
  const byId = new Map(people.map(p => [p.id, p]));
  const name = (id: string) => byId.get(id)?.name ?? history.peerNames?.[id] ?? "旧识";
  if (!history.encounters) return <div className="cast-quiet">
    <strong>故事还没开始</strong>
    <p>和其他人物完成一场真实模型对局后，这里会留下共同经历。演示局和中止局不计入。</p>
  </div>;
  if (journal) {
    const entries = new Map<string, Memory[]>();
    for (const m of history.memories) {
      const key = JSON.stringify([m.source, m.reference, m.event, m.kind, m.description]);
      if (!entries.has(key)) entries.set(key, []);
      entries.get(key)!.push(m);
    }
    return <>
      <p className="cast-explainer">最近 {history.memories.length} 条公开互动 · 同一事件合并展示</p>
      <div className="cast-history" tabIndex={0} aria-label="记忆手札">
        {!history.memories.length && <p>已经同场，还没有留下互动记录。</p>}
        {[...entries].map(([key, group]) => {
          const m = group[0];
          const names = group.map(item => name(item.peer)).join("、");
          const text = m.source === "werewolf" && m.kind === "opposed" && group.length > 1
            ? "在一次公开放逐投票中，他们都投了我。" : m.description;
          return <div className="cast-entry" key={key}>
            <time dateTime={m.date}>{new Date(m.date).toLocaleDateString("zh-CN")}</time>
            <strong>与{names}</strong>
            <p>{text}</p>
            <span title={m.reference}>{m.source === "werewolf" ? "月下疑局" : m.source} · {m.reference.slice(0,8)} · 事件 #{m.event}</span>
          </div>;
        })}
      </div>
    </>;
  }
  return <>
    <p className="cast-explainer">从{name(history.characterId)}的视角看 · 已参与 {history.encounters} 场。分数根据公开互动估算，不代表本局立场。</p>
    <div className="cast-history" tabIndex={0} aria-label="人际关系">
      {history.relationships.map(r => {
        const portrait = byId.get(r.peer)?.portrait;
        const url = portrait && galleryPortrait(portrait);
        return <details className="cast-tie" key={r.peer}>
          <summary>
            {url ? <img src={url} alt="" /> : <i>{name(r.peer)[0]}</i>}
            <div><strong>{name(r.peer)}</strong><span>同场 {r.shared} 次</span></div>
            <div className="cast-scores">
              <span>亲近 <b>{r.affinity}</b></span><span>信任 <b>{r.trust}</b></span><span>戒备 <b>{r.vigilance}</b></span>
            </div>
          </summary>
          <p>判断一致 {r.aligned} 场 · 对方反对我 {r.opposed} 场 · 支持我 {r.supported} 场</p>
          <p>同场增加亲近，同票略增信任，被投增加戒备。同场同类互动只计一次。</p>
        </details>;
      })}
    </div>
  </>;
}
