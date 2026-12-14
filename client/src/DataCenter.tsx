import { useEffect, useRef, useState } from "react";
import type { Change, LocalGame, Package, Section, Summary } from "../../shared/data-center";
import type { History } from "../../shared/character-history";
import { api, type Config } from "./api";
import { StageSelect } from "./StageSelect";
import { portraitUrl, bustFor } from "./portraits";
import type { SettingProps } from "./SettingsCenter";
import { lastGameKey, prefKey } from "./preferences";
import { loadPresets, makeBackup, presetKey, previewBackup, restoreBackup } from "./settings-backup";
import "./data-center.css";

const pages = ["数据概览","对局管理","人物迁移","记忆管理","人际关系","模型配置","备份与恢复","数据维护","危险操作"];
const labels = { people:"人物与立绘",history:"记忆与关系",models:"模型配置",games:"对局与复盘",browser:"偏好与预设" };
const sections = Object.keys(labels) as Section[];
const size = (n: number) => n < 1024 ** 2 ? (n/1024).toFixed(1)+" KB" : (n/1024**2).toFixed(1)+" MB";
const date = (s: string) => s ? new Date(s).toLocaleString("zh-CN",{hour12:false}) : "日期未知";
const status = (g: LocalGame) => g.damaged ? "损坏" : !g.result ? "未完成" :
  g.result === "good" ? "好人胜" : g.result === "wolves" ? "狼人胜" : g.result === "draw" ? "平局" : "中止";
export function filterGames(games: LocalGame[], query: string, filter: string) {
  return games.filter(g => (filter === "全部" || (filter === "损坏" ? g.damaged : !g.damaged && (
    filter === "已完成" ? !!g.result : filter === "未完成" ? !g.result : g.mode === filter))) &&
    [g.id,g.date,date(g.date),status(g),g.size+"人"].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
}
type Preview = { message:string; token:string; op: Change; local?: ReturnType<typeof previewBackup>; existing?: ReturnType<typeof loadPresets> };

export function DataCenter({ prefs, update, onConfig, onModels }: SettingProps & {
  onConfig: (c: Config) => void; onModels: () => void;
}) {
  const [data, setData] = useState<Summary>();
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [plan,setPlan] = useState<Preview>();
  const [phrase,setPhrase] = useState("");
  const [id,setId] = useState("");
  const [history,setHistory] = useState<History>();
  const [query,setQuery] = useState("");
  const [filter,setFilter] = useState("全部");
  const [checked,setChecked] = useState<string[]>([]);
  const [bundle,setBundle] = useState<Package>();
  const [parts,setParts] = useState<Section[]>(sections);
  const [sensitive,setSensitive] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const current = data?.people.find(p => p.id === id) ?? data?.people[0];
  const who = current?.id;
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setMessage("");
    try { await fn(); }
    catch (e) { main.current?.scrollTo(0,0); setMessage((e as Error).message || "操作未完成，请刷新重试"); }
    finally { setBusy(false); }
  }
  async function refresh(force = false) {
    const next = await api<Summary>("data",{kind:"summary",force});
    setData(next); setChecked([]); setPlan(undefined);
    if (force) setMessage("已重新检查并建立本机索引，发现 " + next.damaged + " 份异常档案。");
  }
  useEffect(() => { void run(() => refresh()); }, []);
  useEffect(() => {
    let active = true;
    setHistory(undefined);
    if (who && (page === 3 || page === 4))
      api<History>("character-history?all=true&id="+encodeURIComponent(who))
        .then(h => { if (active) setHistory(h); }).catch(() => { if (active) setMessage("暂时无法读取人物记录"); });
    return () => { active = false; };
  }, [who,page,data]);
  function go(i: number) {
    setPage(i); setChecked([]); setMessage(""); setPlan(undefined); setBundle(undefined); setParts(sections); setSensitive(false);
    main.current?.scrollTo(0,0);
  }
  function download(selected: Section[], ids?: string[], person?: string) {
    void run(async () => {
      const result = await api<Package>("data",{kind:"export",sections:selected,ids,person});
      if (selected.includes("browser")) result.browser = makeBackup(prefs,loadPresets(localStorage));
      const file = new Blob([JSON.stringify(result)],{type:"application/json"});
      if (file.size > 192*1024**2) throw new Error("备份较大，请拆分导出");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = "月下疑局-"+(person ? current?.name : ids ? "对局" : selected.length===1 ? labels[selected[0]] : "数据备份")+"-"+new Date().toISOString().slice(0,10)+".json";
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href),1500);
      setMessage("已发起下载 · "+size(file.size)+"。请妥善保管备份文件。");
    });
  }
  function chooseFile(file: File) {
    void run(async () => {
      if (file.size > 192*1024**2) throw new Error("请选择 192 MB 以内的备份");
      let b: Package;
      try { b = JSON.parse(await file.text()); } catch { throw new Error("无法解析 JSON 文件"); }
      if (b?.format !== "moon-theatre.data" || b.version !== 1) throw new Error("数据包版本不匹配。旧版设置备份请在全局设置中导入。");
      const choices = sections.filter(s => b[s] !== undefined);
      if (!choices.length) throw new Error("备份中没有可恢复的数据");
      setPage(6); setBundle(b); setParts(choices); setSensitive(false);
    });
  }
  function preview(op: Change) {
    void run(async () => {
      const existing = op.sections?.includes("browser") ? loadPresets(localStorage) : undefined;
      const local = existing && previewBackup(JSON.stringify(op.bundle?.browser),prefs,existing);
      const result = await api<Preview>("data",{kind:"preview",revision:data?.revision,op});
      setPhrase(""); setPlan({ ...result,op,local,existing });
      main.current?.scrollTo(0,0);
    });
  }
  async function apply(p: Preview) {
    const { op, local, existing } = p;
    const old = new Map<string,string|null>();
    setPlan(undefined);
    try {
      if (local || op.action === "factory") {
        for (const k of [prefKey,presetKey,lastGameKey,"theater-rules-v1"]) old.set(k,localStorage.getItem(k));
        if (local && existing) restoreBackup(localStorage,local,existing);
        else for (const k of old.keys()) localStorage.removeItem(k);
      }
      await api("data",{kind:"apply",revision:data?.revision,op,token:p.token});
    } catch (e) {
      for (const [k,v] of old) if (v===null) localStorage.removeItem(k); else localStorage.setItem(k,v);
      throw e;
    }
    if (op.action === "factory") { location.reload(); return; }
    if (local) update(local.prefs);
    if (op.action === "delete") {
      try { if (op.ids?.includes(localStorage.getItem(lastGameKey) ?? "")) localStorage.removeItem(lastGameKey); } catch { /* optional storage */ }
    }
    setBundle(undefined); setParts(sections);
    if (op.action === "clearModels" || op.sections?.includes("models")) onConfig(await api<Config>("config"));
    await refresh(); setMessage("操作完成，数据已更新。");
  }
  const upload = <button onClick={() => input.current?.click()}>选择备份文件</button>;
  const available = bundle ? sections.filter(s => bundle[s] !== undefined) : sections;
  const warning = <label className="dc-warning"><input type="checkbox" checked={sensitive} onChange={e => setSensitive(e.target.checked)} />
    导出的完整档案含隐藏身份、私聊和请求记录，仅供本人迁移。</label>;
  const rows = filterGames(data?.games ?? [],query,filter);
  const safe = rows.filter(g => g.id !== data?.active).map(g => g.id);
  const done = data?.games.filter(g => !g.damaged && !g.result && g.id !== data.active) ?? [];
  const name = (peer: string) => data?.people.find(p => p.id === peer)?.name ?? history?.peerNames?.[peer] ?? "旧识";
  const count = data?.counts.find(c => c.id === who);
  const danger = [
    ["clearHistory","清空全部经历","所有人物的记忆和关系"],
    ["clearPeople","恢复初始人物","重置内置人物，移除自建人物"],
    ["clearModels","重置模型池","移除自定义连接及其密钥"],
    ["factory","恢复出厂设置","清空本机游戏数据并重置当前浏览器"],
  ] as const;
  return <section className="dc">
    <aside><h2>数据管理</h2><nav aria-label="数据管理栏目">{pages.map((label,i) =>
      <button key={label} aria-pressed={page===i} disabled={busy} onClick={() => go(i)}><i>0{i+1}</i>{label}</button>)}</nav></aside>
    <main ref={main}>
      <header><h3>{pages[page]}</h3><button disabled={busy} onClick={() => void run(() => refresh())}>刷新</button></header>
      <input hidden type="file" accept=".json,application/json" ref={input} onChange={e => {
        const f=e.target.files?.[0]; e.target.value=""; if (f) chooseFile(f);
      }}/>
      {(busy || message) && <p className="dc-alert" role="status">{busy ? "正在处理本机数据…" : message}</p>}
      {data?.blocked && <p className="dc-alert">对局正在推进。更改数据前请先暂停并刷新。</p>}
      {plan ? <div className="dc-confirm" role="alert">
        <h4>请确认本次操作</h4><p>{plan.message}。</p>
        {plan.local && <p>偏好变更 {plan.local.changes} 项，新增预设 {plan.local.added} 套，同名覆盖 {plan.local.duplicates.length} 套。</p>}
        <p>此操作会写入本机，建议先备份。取消不会改动数据。</p>
        {plan.op.action === "factory" && <label>请输入「恢复出厂设置」<input value={phrase} onChange={e => setPhrase(e.target.value)} /></label>}
        <div className="dc-actions"><button autoFocus onClick={() => setPlan(undefined)}>取消</button>
        <button className="dc-risk" disabled={busy || (plan.op.action==="factory" && phrase!=="恢复出厂设置")}
          onClick={() => void run(() => apply(plan))}>确认执行</button></div>
      </div> : data && <fieldset disabled={busy}>
      {page===0 && <>
        <div className="dc-banner"><small>本机数据占用</small><strong>{size(data.bytes)}</strong><span>仅统计本机游戏文件，不含云端副本。</span></div>
        <div className="dc-metrics">{[
          ["对局档案",data.games.length,1],["常驻人物",data.people.length,2],["个人记忆",data.counts.reduce((s,c)=>s+c.memories,0),3],
          ["单向关系",data.counts.reduce((s,c)=>s+c.relations,0),4],["模型连接",data.models.length,5],["异常档案",data.damaged,7],
        ].map(([title,n,i]) => <button key={title} onClick={() => go(Number(i))}><span>{title}</span><b>{n}</b></button>)}</div>
        <div className="dc-actions"><button className="dc-main" onClick={() => go(6)}>备份与恢复</button><button onClick={() => go(2)}>带走一位人物</button></div>
      </>}
      {page===1 && <>
        <div className="dc-actions"><input placeholder="搜索局号、日期、人数或结果" aria-label="搜索档案" value={query} onChange={e=>{setQuery(e.target.value);setChecked([])}} />
          <StageSelect label="档案筛选" value={filter} onChange={value=>{setFilter(value);setChecked([])}} options={["全部","已完成","未完成","model","demo","损坏"].map(value=>({value,label:value==="demo"?"演示局":value==="model"?"模型局":value}))}/></div>
        {warning}
        <div className="dc-actions"><button onClick={()=>setChecked(safe)}>选中筛选结果</button><button onClick={()=>setChecked([])}>取消选择</button>
          <button disabled={!checked.length || !sensitive || data.games.some(g=>g.damaged && checked.includes(g.id))} onClick={()=>download(["games"],checked)}>导出所选</button>
          <button className="dc-risk" disabled={!checked.length} onClick={()=>preview({action:"delete",ids:checked})}>删除所选 ({checked.length})</button>
          <button className="dc-risk" disabled={!done.length} onClick={()=>preview({action:"delete",ids:done.map(g=>g.id)})}>清理全部未完成 ({done.length})</button></div>
        <p>共 {rows.length} 局 · 现场对局受保护。删除仅影响本机副本。</p>
        {rows.map(g=><label className="dc-row" key={g.id}><input type="checkbox" disabled={data.active===g.id} checked={checked.includes(g.id)}
          onChange={e=>setChecked(e.target.checked?[...checked,g.id]:checked.filter(k=>k!==g.id))}/>
          <div><b>{date(g.date)}　{status(g)} {data.active===g.id && "· 现场"}</b><small title={g.id}>{g.id.slice(0,8)} · {g.mode==="model"?"模型":"演示"} · {g.size} 人 · 第 {g.round} 轮</small></div><span>{size(g.bytes)}</span></label>)}
      </>}
      {page>=2 && page<=4 && current && <>
        <div className="dc-actions"><StageSelect label="选择人物" value={current.id} onChange={setId} options={data.people.map(p=>({value:p.id,label:p.name,icon:portraitUrl(p.portrait)}))}/>
          <span>同场 {count?.encounters} 次 · {count?.memories} 条记忆 · {count?.relations} 段关系</span></div>
        {page===2 && <>
          <div className="dc-person">
            {bustFor(current.portrait).url && <img alt={current.name+"立绘"} src={bustFor(current.portrait).url}/>}
            <div><h4>{current.name}</h4><strong>{current.tag}</strong><p>{current.style}</p>
            <small>永久编号　{current.id}</small></div>
          </div>
          <p>独立人物包包含档案、固定人格、立绘、本人手札与关系依据。只记录旧识的编号和姓名，不带走他人的私人资料。</p>
          <div className="dc-actions"><button className="dc-main" onClick={()=>download(["people","history"],undefined,who)}>导出{current.name}</button>
            <button onClick={()=>download(["people"],undefined,who)}>仅导出档案和立绘</button>{upload}</div>
        </>}
        {page===3 && <>
          <div className="dc-actions"><button className="dc-risk" disabled={!count?.memories} onClick={()=>preview({action:"resetMemory",id:who})}>清空{current.name}的记忆</button></div>
          <p>删除互动后重新计算本人关系，保留同场次数和其他人物的记录。</p>
          {history && history.characterId===who && history.memories.map(m=><div className="dc-row" key={JSON.stringify([m.source,m.reference,m.event,m.kind,m.peer])}>
            <div><b>与{name(m.peer)}</b>　{m.description}<small>{date(m.date)} · {m.reference.slice(0,8)} · 事件 #{m.event}</small></div>
            <button className="dc-risk" onClick={()=>preview({action:"forget",id:who,peer:m.peer,kind:m.kind,event:m.event,source:m.source,reference:m.reference})}>删除</button>
          </div>)}
          {!count?.memories && <p>还没有互动记忆。</p>}
        </>}
        {page===4 && <>
          <div className="dc-actions"><button onClick={()=>preview({action:"recalculate",id:who})}>从经历重算</button>
            <button className="dc-risk" disabled={!count?.relations} onClick={()=>preview({action:"resetRelations",id:who})}>重置本人关系</button></div>
          <p>只影响{current.name}的视角。重置保留手札，重算会重新纳入以往经历。</p>
          {history && history.characterId===who && history.relationships.map(r=><div className="dc-row" key={r.peer}>
            <div><b>{name(r.peer)}</b><small>同场 {r.shared} 次 · 一致 {r.aligned} 场 · 反对 {r.opposed} 场</small></div>
            <span>亲近 {r.affinity}　信任 {r.trust}　戒备 {r.vigilance}</span>
          </div>)}
          {!count?.relations && <p>暂无关系记录。</p>}
        </>}
      </>}
      {page===5 && <>
        <p>备份包含 API 地址和模型 ID，不含密钥。新导入的自定义连接默认停用，请在模型接入中编辑并测试。</p>
        <div className="dc-actions"><button className="dc-main" onClick={()=>download(["models"])}>导出模型配置</button>{upload}<button onClick={onModels}>模型接入</button></div>
        {data.models.map(m=><div className="dc-row" key={m.agent.id}><div><b>{m.agent.modelId}</b><small>{m.base}</small></div><span>{m.enabled?"已启用":"已停用"}</span></div>)}
      </>}
      {page===6 && <>
        <h4>{bundle?"选择恢复内容":"选择备份内容"}</h4>
        <p>{bundle ? "只导入可信来源的文件。同编号内容将被覆盖，其他数据保留。" : "备份保存在下载的 JSON 文件中。不会包含 API 密钥或环境配置。"}</p>
        {bundle?.people && Array.isArray(bundle.people) && <p>人物　{bundle.people.map(c=>String(c?.name)).join("、")}</p>}
        {available.map(k=><label className="dc-row" key={k}><input type="checkbox" checked={parts.includes(k)} onChange={e=>setParts(e.target.checked?[...parts,k]:parts.filter(x=>x!==k))}/>
          <b>{labels[k]}</b><span>{bundle && Array.isArray(bundle[k]) ? bundle[k].length+" 项" : ""}</span></label>)}
        {!bundle && parts.includes("games") && warning}
        {!!data.damaged && !bundle && <p>将跳过 {data.damaged} 个异常档案，请保留原始文件。</p>}
        <div className="dc-actions">
          {bundle ? <><button className="dc-main" disabled={!parts.length} onClick={()=>{
            const selected: Package = {format:bundle.format,version:bundle.version,createdAt:bundle.createdAt};
            for (const k of parts) Object.assign(selected,{[k]:bundle[k]});
            if (parts.includes("models")) selected.removed=bundle.removed;
            if (parts.includes("games")||parts.includes("people")) selected.images=bundle.images;
            preview({action:"import",bundle:selected,sections:parts});
          }}>预览恢复</button><button onClick={()=>go(6)}>取消</button></> :
          <button className="dc-main" disabled={!parts.length || (parts.includes("games")&&!sensitive)} onClick={()=>download(parts)}>导出{parts.length===sections.length?"完整":"所选"}备份</button>}
          {upload}
        </div>
      </>}
      {page===7 && <>
        <h4>档案完整性</h4><p>读取本机存档，核对版本、对局编号和帧结构。检查不会删除文件。</p>
        <div className="dc-actions"><button className="dc-main" onClick={()=>void run(()=>refresh(true))}>检查并重建索引</button>
          <button onClick={()=>{setFilter("损坏");setQuery("");go(1)}}>查看异常 ({data.damaged})</button></div>
        <h4>孤立资源</h4><p>仅清理找不到对应档案的复盘，以及人物和历史档案都未引用的自定义立绘。存在损坏档案时保留全部立绘。</p>
        <button disabled={!data.orphanCount} onClick={()=>preview({action:"clean"})}>清理孤立资源 ({data.orphanCount})</button>
      </>}
      {page===8 && <>
        <p className="dc-alert">这些操作无法直接撤销。请先备份，特别是自建人物和本机密钥。云端副本与环境变量保留。</p>
        {danger.map(([action,title,note])=><div className="dc-row" key={action}><div><b>{title}</b><small>{note}</small></div>
          <button className="dc-risk" onClick={()=>preview({action})}>{title}</button></div>)}
        <div className="dc-actions"><button onClick={()=>go(6)}>先备份</button><button onClick={()=>go(1)}>按范围清理对局</button></div>
      </>}
    </fieldset>}
    </main>
  </section>;
}
