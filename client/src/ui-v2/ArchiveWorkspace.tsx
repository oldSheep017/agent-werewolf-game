import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RecordItem } from "../Recovery";
import type { View } from "../view-types";
import { api } from "../api";
import { MoonWorkspaceHeader } from "./Shell";
import { portraitUrl } from "../portraits";
import { moonTheatreThemeStyle, theatreMaterials, type MoonTheme } from "./tokens";
import { archiveActions, archiveArtwork, archiveCounts, archiveDate, archiveModeLabel, archivePreviewPath, archiveResultLabel, archiveShortId, archiveSourceLabel, defaultArchiveFilters,
  filterArchives, projectArchiveCast, type ArchiveCast, type ArchiveFilters, type ArchiveStatus, type ArchiveMode, type ArchiveOrder } from "./archive";

export type ArchiveNavigationState = { filters:ArchiveFilters; chosen?:string; listScroll:number; pageScroll:number };
export type ArchiveLoadState = "loading" | "ready" | "error";

export type ArchiveWorkspaceNav = {
  theme: MoonTheme;
  active: boolean;
  onReturn: () => void;
  returnLabel: string;
  onCharacters?: () => void;
  onStudio?: () => void;
  onSettings: () => void;
  onToggleTheme?: () => void;
};

export function ArchiveFrame({ nav, busy, children }: { nav: ArchiveWorkspaceNav; busy: boolean; children: ReactNode }) {
  return <section className="moon-archive-workspace" data-moon-theme={nav.theme} data-material={theatreMaterials[nav.theme].material} style={moonTheatreThemeStyle(nav.theme)}>
    <MoonWorkspaceHeader theme={nav.theme} current="archive" returnLabel={nav.returnLabel} onReturn={nav.onReturn}
      onCharacters={nav.onCharacters} onStudio={nav.onStudio} onSettings={nav.onSettings} onToggleTheme={nav.onToggleTheme} busy={busy}/>
    {children}
  </section>;
}

type IconName = "play" | "film" | "resume" | "search" | "end";
function ArchiveIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    play: <path d="m9 5 12 7-12 7Z"/>,
    film: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m-4 6h4M17 9h4m-4 6h4"/></>,
    resume: <><path d="M3 12a9 9 0 1 1 3 6.7M3 6v6h6"/><path d="m11 9 5 3-5 3z"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
    end: <><path d="m5 5 12 7-12 7zM20 5v14"/></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

type PreviewState = { state: "idle" | "loading" | "error" } | { state: "ready"; data: ArchiveCast };
function ArchivePortrait({ player }: { player: ArchiveCast["cast"][number] }) {
  const url = portraitUrl(player.portrait ?? player.name, "idle-bust");
  const [failed, setFailed] = useState<string>();
  return <div className="moon-archive-seat">
    <span className="moon-archive-seat-image">{url && url !== failed ? <img src={url} alt="" draggable={false} onError={() => setFailed(url)}/> : <i aria-hidden="true">{player.name.slice(0, 1)}</i>}</span>
    <span className="moon-archive-seat-name"><small>{String(player.seat).padStart(2,"0")}</small> {player.name}</span>
  </div>;
}

export function ArchiveCastPreview({ preview, onRead }: { preview: PreviewState; onRead: () => void }) {
  return <section className="moon-archive-cast" aria-label="开局阵容">
    <div className="moon-archive-section-head">
      <h3>开局阵容</h3>
      {preview.state === "ready" && <span>{preview.data.cast.length} 人 · {preview.data.board === "wolfKing" ? "白狼王板" : "标准板"}</span>}
    </div>
    {preview.state === "ready" ? <div className="moon-archive-cast-grid">
      {preview.data.cast.map(player => <ArchivePortrait key={player.id} player={player}/>)}
    </div> : <div className="moon-archive-cast-state">
      <span role="status">{preview.state === "loading" ? "正在读取公开开局阵容…" : preview.state === "error" ? "暂时无法读取开局阵容。" : "阵容来自存档的公开开局记录。"}</span>
      {preview.state !== "loading" && <button type="button" onClick={onRead}>{preview.state === "error" ? "重试" : "读取阵容"}</button>}
    </div>}
  </section>;
}

type FeatureProps = {
  record: RecordItem; results: Record<string, string>; busy: boolean; running: boolean;
  onReplay: (id: string, cursor?: number) => void; onVideo: (id: string) => void; onResume: (id: string) => void;
};
export function ArchiveFeature({ record, results, busy, running, onReplay, onVideo, onResume, preview, onRead }: FeatureProps & { preview: PreviewState; onRead: () => void }) {
  const actions = archiveActions(record, busy, running);
  const date = archiveDate(record.createdAt);
  return <article className="moon-archive-feature">
    <div className="moon-archive-cover" data-result={record.result ?? "unfinished"}>
      <img src={archiveArtwork(record)} alt="" draggable={false}/>
      <div className="moon-archive-cover-caption">
        <span>{archiveModeLabel(record.mode)}</span>
        <h2>{archiveResultLabel(record, results)}</h2>
      </div>
      <span className="moon-archive-art-credit">主题封面</span>
    </div>
    <div className="moon-archive-feature-paper">
      <div className="moon-archive-facts">
        <div><span>开局时间</span><strong><time dateTime={record.createdAt}>{date.day}</time> <small>{date.time}</small></strong></div>
        <div><span>已记录轮次</span><strong>{record.round} <small>轮</small></strong></div>
        <div><span>回放帧数</span><strong>{record.frameCount.toLocaleString("zh-CN")} <small>帧</small></strong></div>
      </div>
      <div className="moon-archive-source"><span>{archiveSourceLabel(record)}</span><span title={record.id}>局号 {archiveShortId(record.id)}</span></div>
      <div className="moon-archive-actions">
        <button type="button" className="moon-archive-primary" disabled={!actions.replay} onClick={() => onReplay(record.id)}><ArchiveIcon name="play"/>回放对局</button>
        {!record.result && <button type="button" disabled={!actions.resume} onClick={() => onResume(record.id)}><ArchiveIcon name="resume"/>断点续局</button>}
        {!!record.result && record.frameCount > 1 && <button type="button" disabled={!actions.ending} onClick={() => onReplay(record.id, record.frameCount - 1)}><ArchiveIcon name="end"/>回看结局</button>}
        <button type="button" disabled={!actions.video} title={actions.videoReason} onClick={() => onVideo(record.id)}><ArchiveIcon name="film"/>制作视频</button>
      </div>
      <p className="moon-archive-action-note">{running ? "暂停现场后即可制作视频。回放只读。" : !record.result ? "续局从最后保存的位置恢复，确认后仍保持暂停。" : record.frameCount < 2 ? "开始对局后即可制作视频。回放只读。" : "回放只读，可在结局进入赛后复盘。"}</p>
      <ArchiveCastPreview preview={preview} onRead={onRead}/>
    </div>
  </article>;
}

function SelectedArchive(props: FeatureProps & { active: boolean }) {
  const { record, active } = props;
  // The local catalogue can preview its own stored frame automatically.
  // Reading a cloud-only archive is an explicit action rather than fetching
  // potentially large objects while the user browses the catalogue.
  const [requested, setRequested] = useState(record.source === "local");
  const [attempt, retry] = useState(0);
  const [preview, setPreview] = useState<PreviewState>({ state: requested ? "loading" : "idle" });
  useEffect(() => {
    if (!active || !requested) return;
    let current = true;
    setPreview({ state: "loading" });
    api<View>(archivePreviewPath(record.id)).then(view => {
      if (current) setPreview({ state: "ready", data: projectArchiveCast(view, record.id) });
    }).catch(() => { if (current) setPreview({ state: "error" }); });
    return () => { current = false; };
  }, [record.id, requested, attempt, active]);
  return <ArchiveFeature {...props} preview={preview} onRead={() => { setRequested(true); retry(n => n + 1); }}/>;
}

/** A network failure must not look like an empty catalogue. */
export function ArchiveLoadMessage({ state, onRetry }: { state: Exclude<ArchiveLoadState, "ready">; onRetry?: () => void }) {
  return <div className="moon-archive-load-message" role={state === "error" ? "alert" : "status"}>
    <h2>{state === "loading" ? "正在打开档案馆…" : "暂时无法读取对局档案"}</h2>
    <p>{state === "loading" ? "正在读取已保存的对局记录。" : "请确认本机服务可用，或稍后重新读取。"}</p>
    {state === "error" && onRetry && <button type="button" onClick={onRetry}>重新读取</button>}
  </div>;
}

export function ArchiveWorkspace({ records, results, busy, running = false, active, onReplay, onVideo, onResume, onReturn, loadState = "ready", onRetry, memory, onRemember }: {
  records: RecordItem[]; results: Record<string, string>; busy: boolean; running?: boolean; active: boolean;
  loadState?: ArchiveLoadState; onRetry?: () => void;
  memory?:ArchiveNavigationState; onRemember?:(state:ArchiveNavigationState)=>void;
  onReplay: FeatureProps["onReplay"]; onVideo: FeatureProps["onVideo"]; onResume: FeatureProps["onResume"]; onReturn: () => void;
}) {
  const [filters, setFilters] = useState<ArchiveFilters>(()=>memory?.filters??defaultArchiveFilters);
  const [chosen, setChosen] = useState<string|undefined>(memory?.chosen);
  const filtered = useMemo(() => filterArchives(records, filters, results), [records, filters, results]);
  const counts = useMemo(() => archiveCounts(records), [records]);
  const tabCounts = useMemo(() => archiveCounts(filterArchives(records, { ...filters, status: "all" }, results)), [records, filters, results]);
  const selected = filtered.find(r => r.id === chosen) ?? filtered[0];
  const feature = useRef<HTMLDivElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const restored=useRef(false);
  useLayoutEffect(()=>{
    if (!active||loadState!=="ready"||restored.current||!memory||!list.current) return;
    restored.current=true;
    list.current.scrollTop=memory.listScroll;
    const page=list.current.closest<HTMLElement>(".moon-archive-library");
    if(page) page.scrollTop=memory.pageScroll;
  },[active,loadState,memory]);
  function replay(id:string,frame?:number){
    onRemember?.({filters:{...filters},chosen:id,listScroll:list.current?.scrollTop??0,
      pageScroll:list.current?.closest<HTMLElement>(".moon-archive-library")?.scrollTop??0});
    onReplay(id,frame);
  }
  const statuses: [ArchiveStatus, string][] = [["all","全部"],["finished","已完结"],["unfinished","待续局"]];
  function update<K extends keyof ArchiveFilters>(key: K, value: ArchiveFilters[K]) {
    setFilters(old => ({ ...old, [key]: value }));
  }
  function select(id: string) {
    setChosen(id);
    if (document.documentElement.dataset.moonViewport?.split(" ").includes("w-max-900")) feature.current?.scrollIntoView({ block: "start" });
  }
  if (loadState !== "ready") return <div className="moon-archive-library" aria-busy={loadState === "loading"}>
    <div className="moon-archive-heading"><h1>对局档案</h1></div>
    <article className="moon-archive-load"><img src="/stage/auditorium.webp" alt=""/><ArchiveLoadMessage state={loadState} onRetry={onRetry}/></article>
  </div>;
  return <div className="moon-archive-library">
    <div className="moon-archive-heading"><h1>对局档案</h1><span>{counts.all} 场对局 · {counts.finished} 场已完结 · {counts.unfinished} 场待续</span></div>
    <div className="moon-archive-layout">
      <div className="moon-archive-feature-wrap" ref={feature}>
        {selected ? <SelectedArchive key={selected.id} record={selected} results={results} busy={busy} running={running}
          active={active} onReplay={replay} onVideo={onVideo} onResume={onResume}/> :
          <div className="moon-archive-empty-feature">
            <img src="/stage/auditorium.webp" alt=""/>
            <div><h2>{records.length ? "未找到符合条件的档案" : "剧场尚未留下档案"}</h2>
              <p>{records.length ? "调整检索或筛选条件，重新选择一场对局。" : "开启第一场对局后，回放与制作入口会出现在这里。"}</p>
              <button type="button" disabled={busy} onClick={records.length ? () => setFilters(defaultArchiveFilters) : onReturn}>{records.length ? "清除筛选" : "返回剧场"}</button>
            </div>
          </div>}
      </div>
      <section className="moon-archive-directory" aria-label="档案目录">
        <div className="moon-archive-directory-head">
          <h2>馆藏目录</h2>
          <div className="moon-archive-filter-tabs" role="group" aria-label="对局状态">
            {statuses.map(([key,label]) => <button type="button" key={key} aria-pressed={filters.status === key} onClick={() => update("status",key)}>{label}<small>{tabCounts[key]}</small></button>)}
          </div>
          <div className="moon-archive-filters">
            <label className="moon-archive-search"><ArchiveIcon name="search"/><input aria-label="搜索档案" placeholder="搜索局号、日期或结果" value={filters.query} onChange={e => update("query", e.target.value)}/></label>
            <select aria-label="对局类型" value={filters.mode} onChange={e => update("mode", e.target.value as ArchiveMode)}><option value="all">全部类型</option><option value="model">模型局</option><option value="demo">演示局</option></select>
            <select aria-label="排序方式" value={filters.order} onChange={e => update("order",e.target.value as ArchiveOrder)}><option value="newest">最新开局</option><option value="oldest">最早开局</option></select>
          </div>
          <p className="moon-archive-count" role="status">显示 {filtered.length} / {records.length} 场</p>
        </div>
        <div className="moon-archive-list" ref={list} tabIndex={0} aria-label="对局记录">
          {filtered.length ? filtered.map(record => {
            const date = archiveDate(record.createdAt);
            return <div className="moon-archive-row" key={record.id} data-selected={selected?.id === record.id}>
              <button className="moon-archive-row-select" type="button" aria-pressed={selected?.id === record.id} title="选中并查看档案详情" onClick={() => select(record.id)}>
                <span className="moon-archive-row-cover"><img src={archiveArtwork(record)} alt="" loading="lazy"/></span>
                <span className="moon-archive-row-copy"><strong>{archiveModeLabel(record.mode)} · 第 {record.round} 轮</strong>
                  <small><time dateTime={record.createdAt}>{date.day} {date.time}</time> · {archiveShortId(record.id)}</small>
                  <small>{record.frameCount.toLocaleString("zh-CN")} 帧 · {archiveSourceLabel(record)}</small></span>
                <span className="moon-archive-row-result" data-result={record.result ?? "unfinished"}><i aria-hidden="true"/>{archiveResultLabel(record, results)}</span>
              </button>
              <button className="moon-archive-row-play" type="button" aria-label={"回放 " + archiveShortId(record.id)} title="回放对局" disabled={busy} onClick={() => replay(record.id)}><ArchiveIcon name="play"/></button>
            </div>;
          }) : <p className="moon-archive-list-empty">{records.length ? "没有符合筛选条件的档案。" : "暂无对局记录。"}</p>}
        </div>
        <div className="moon-archive-directory-foot">选择一场对局查看档案详情 · 回放不会调用模型行动</div>
      </section>
    </div>
  </div>;
}
