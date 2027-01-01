import { useState, type ReactNode } from "react";
import type { Character } from "../../../shared/characters";
import type { History } from "../../../shared/character-history";
import { galleryPortrait, portraitUrl } from "../portraits";
import { type MoonTheme } from "./tokens";
import { MoonWorkspaceHeader } from "./Shell";

export type CharacterWorkspaceNav = {
  theme: MoonTheme;
  onReturn: () => void;
  onArchive: () => void;
  onSettings: () => void;
  onStudio?: () => void;
  onToggleTheme?: () => void;
  disabled?: boolean;
};

export function CharacterWorkspaceHeader({ nav }: { nav: CharacterWorkspaceNav }) {
  return <MoonWorkspaceHeader theme={nav.theme} current="characters" returnLabel="剧场大厅" returnAriaLabel="返回剧场大厅"
    onReturn={nav.onReturn} onArchive={nav.onArchive} onStudio={nav.onStudio} onSettings={nav.onSettings}
    onToggleTheme={nav.onToggleTheme} busy={nav.disabled}/>;
}

export function CharacterFace({ person, name }: { person?: Character; name: string }) {
  const url = person && (portraitUrl(person.portrait, "idle-bust") || galleryPortrait(person.portrait));
  const [failed, setFailed] = useState<string>();
  return url && url !== failed
    ? <img src={url} alt="" draggable={false} onError={() => setFailed(url)}/>
    : <i aria-hidden="true">{name.slice(0, 1) || "?"}</i>;
}

export function CharacterRail({ people, selected, editing, onSelect, onAdd }: {
  people: Character[]; selected: string; editing: boolean; onSelect: (id: string) => void; onAdd: () => void;
}) {
  return <aside className="moon-character-rail">
    <div className="moon-character-rail-head">
      <h2>人物志</h2>
      <small>{people.length} 位常驻角色</small>
    </div>
    <nav className="moon-character-roster" aria-label="选择人物">
      {people.map(p => <button type="button" key={p.id} aria-pressed={p.id === selected} disabled={editing} onClick={() => onSelect(p.id)}>
        <span className="moon-character-tile-art"><CharacterFace person={p} name={p.name}/></span>
        <span className="moon-character-tile-name">{p.name}</span>
      </button>)}
    </nav>
    <button className="cast-new" type="button" disabled={editing} onClick={onAdd}>＋ 新增人物</button>
  </aside>;
}

export function CharacterHero({ person, portrait, onError, editing, meter }: {
  person: Character; portrait?: string; onError: () => void; editing: boolean; meter?: ReactNode;
}) {
  return <div className="moon-character-hero" data-portrait={!!portrait}>
    {portrait ? <>
      <div className="moon-character-hero-light" aria-hidden="true"><img src={portrait} alt=""/></div>
      <img className="moon-character-portrait" key={portrait} src={portrait} alt={(person.name || "新人物") + "立绘"} onError={onError} draggable={false}/>
    </> : <div className="moon-character-fallback" aria-hidden="true">{person.name.slice(0, 1) || "✦"}</div>}
    <div className="moon-character-hero-caption">
      {person.tag && <p className="moon-character-tag">{person.tag}</p>}
      <h2>{person.name || "新人物"}</h2>
      {!editing && person.quote && <blockquote>{meter}「{person.quote}」</blockquote>}
    </div>
  </div>;
}

/** Preview the existing public-history relationship data, not story-inferred
 * friendships. The same complete observations remain available in 人际关系. */
export function CharacterRelationshipPreview({ history, people, onSelect, onRead }: {
  history: History; people: Character[]; onSelect: (id: string) => void; onRead: () => void;
}) {
  const byId = new Map(people.map(p => [p.id, p]));
  const name = (id: string) => byId.get(id)?.name ?? history.peerNames?.[id] ?? "旧识";
  const related = history.relationships.slice(0, 3);
  return <div className="moon-character-relations">
    {related.length ? <>
      <div className="moon-character-relation-diagram">
        <div className="moon-character-self">
          <span><CharacterFace person={byId.get(history.characterId)} name={name(history.characterId)}/></span>
          <strong>{name(history.characterId)}</strong>
        </div>
        <div className="moon-character-peers">
          {related.map(r => {
            const detail = <><span className="moon-character-peer-face"><CharacterFace person={byId.get(r.peer)} name={name(r.peer)}/></span>
              <span className="moon-character-peer-copy"><strong>{name(r.peer)}</strong><small>同场 {r.shared} 次 · 信任 {r.trust}</small></span></>;
            return byId.has(r.peer) ? <button className="moon-character-peer" type="button" key={r.peer} onClick={() => onSelect(r.peer)}>{detail}</button>
              : <div className="moon-character-peer" key={r.peer}>{detail}</div>;
          })}
        </div>
      </div>
      <div className="moon-character-relation-foot"><small>基于公开互动估算</small><button className="moon-character-read-relations" type="button" onClick={onRead}>查看全部关系（{history.relationships.length}） →</button></div>
    </> : <p className="moon-character-empty">{history.encounters ? "已经同场，暂无关系记录。" : "故事还没开始。完成真实模型对局后，将在这里记录共同经历。"}</p>}
  </div>;
}
