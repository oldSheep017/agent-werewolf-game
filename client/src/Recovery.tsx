import { lazy, Suspense, useEffect, useState } from "react";
import type { RecoveryPlan } from "../../shared/recovery";
import { StageSelect } from "./StageSelect";
import { api } from "./api";
import { ArchiveFrame, ArchiveWorkspace, ArchiveLoadMessage, type ArchiveWorkspaceNav, type ArchiveLoadState, type ArchiveNavigationState } from "./ui-v2/ArchiveWorkspace";

const VideoStudio = lazy(() => import("./studio/VideoStudio"));

export type RecordItem = {
  id: string;
  createdAt: string;
  mode: string;
  round: number;
  result: string | null;
  frameCount: number;
  source?: "local" | "oss";
};

type Props = {
  records: RecordItem[];
  results: Record<string, string>;
  god?: boolean;
  direct?: string;
  running?: boolean;
  studio?: boolean;
  busy: boolean;
  moon?: ArchiveWorkspaceNav;
  loadState?: ArchiveLoadState;
  memory?: ArchiveNavigationState;
  onRemember?: (state:ArchiveNavigationState)=>void;
  onRetry?: () => void;
  onReplay: (id: string, cursor?: number) => void;
  onResume: (plan: RecoveryPlan, changes: Record<string, string>) => Promise<void>;
  onConfig: () => void;
};

export function ArchivePanel(props: Props) {
  const [movie, setMovie] = useState<string>();
  const [selected, select] = useState(props.direct);
  if (props.moon && !props.studio && !props.direct) return <ArchiveFrame nav={props.moon} busy={props.busy || !!movie}>
    <div className="moon-archive-catalogue" hidden={!!selected}>
      <ArchiveWorkspace records={props.records} results={props.results} busy={props.busy || !!movie} running={props.running}
        active={props.moon.active && !selected && !movie} loadState={props.loadState} onRetry={props.onRetry} memory={props.memory} onRemember={props.onRemember} onReplay={props.onReplay} onVideo={setMovie} onResume={select} onReturn={props.moon.onReturn}/>
    </div>
    {selected && <div className="moon-archive-recovery"><Recovery key={selected} {...props} id={selected} back={() => select(undefined)}/></div>}
    {movie && <Suspense fallback={<p className="moon-archive-studio-loading" role="status">正在打开制作室…</p>}>
      <VideoStudio id={movie} close={() => setMovie(undefined)}/>
    </Suspense>}
  </ArchiveFrame>;
  if (selected) return <Recovery key={selected} {...props} id={selected} back={() => select(undefined)} />;
  return <section className="archive-panel">
    <h2>{props.studio ? "制作室" : "本机档案"}</h2>
    {movie && <Suspense fallback={<p role="status">正在打开制作室…</p>}>
      <VideoStudio id={movie} close={() => setMovie(undefined)} />
    </Suspense>}
    <p>{props.studio ? "选择已有对局的公开记录，进入视频制作室。" : "回放只读。未完结的对局可以从最后保存的位置续局，确认后仍保持暂停。"}</p>
    {props.loadState && props.loadState !== "ready" && <ArchiveLoadMessage state={props.loadState} onRetry={props.onRetry}/>}
    {(!props.loadState || props.loadState === "ready") && !props.records.length && <p>还没有存档。开始一局后即可在这里制作视频。</p>}
    {props.running && <p>暂停现场后即可制作视频。</p>}
    {(!props.loadState || props.loadState === "ready") && props.records.map(r => <article key={r.id}>
      <div>
        <b>{new Date(r.createdAt).toLocaleString("zh-CN", { hour12: false })}</b>
        <small>{r.mode === "demo" ? "演示局" : "模型局"} · 第 {r.round} 轮 · {r.frameCount} 帧 · {r.result ? props.results[r.result] : "未完结"}</small>
      </div>
      <button disabled={props.busy || r.frameCount < 2 || props.running} title={props.running ? "请先暂停现场" : r.frameCount < 2 ? "开始对局后即可制作" : "从公开记录制作视频"}
        onClick={() => setMovie(r.id)}>制作视频</button>
      {!props.studio && <button disabled={props.busy} onClick={() => props.onReplay(r.id)}>回放</button>}
      {!props.studio && !r.result && <button className="resume-primary" disabled={props.busy} onClick={() => select(r.id)}>续局</button>}
    </article>)}
  </section>;
}

function Recovery({ id, god, direct, running, onResume, onConfig, busy, back }: Props & { id: string; back: () => void }) {
  const [plan, setPlan] = useState<RecoveryPlan>();
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [version, reload] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    setPlan(undefined);
    setChanges({});
    api<RecoveryPlan>("resume", { id, god }).then(data => {
      if (active) setPlan(data);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [id, god, version]);
  const missing = plan?.seats.filter(s => s.missing && !changes[s.id]).length ?? 0;
  const count = Object.values(changes).filter(Boolean).length;
  return <section className="archive-panel">
    <h2>{direct ? "更换席位模型" : "断点续局"}</h2>
    {!plan && !error && <p role="status">正在检查存档与模型连接…</p>}
    {plan && <>
      <p>局 {plan.id.slice(0, 6).toUpperCase()} · 第 {plan.round} 轮 · 第 {plan.frameCount} 帧</p>
      <p>{running && "确认时将暂停正在进行的对局。"}{plan.liveId && plan.liveId !== id && "确认后将切换现场，原局保留在档案中。"}人物、身份和已提交的行动保持不变，已收齐的有效响应会保留。确认后点击「继续」或「单步」才推进。</p>
      {plan.seats.length > 0 && <>
        <p>{missing ? "有 " + missing + " 个席位缺少原连接，请指定替换模型。" :
          god ? "可按席位替换模型，已通过校验的选票无需重投。" : "普通观战不标记夜间行动席位。需要定位失败席位时，请使用上帝视角。"}
          更换后，该席位之后的请求会发给新模型。</p>
        <button disabled={busy} onClick={onConfig}>管理模型连接</button>
        {plan.seats.filter(s => s.missing).length > 1 && !!plan.models.length &&
          <div className="recovery-bulk">
            <StageSelect label="批量替换缺失连接" disabled={busy} value=""
              options={[{ value: "", label: "为所有缺失席位指定同一模型", disabled: true },
                ...plan.models.map(a => ({ value: a.id, label: a.label, detail: a.modelId }))]}
              onChange={value => setChanges(prev => ({ ...prev,
                ...Object.fromEntries(plan.seats.filter(s => s.missing).map(s => [s.id, value])) }))} />
          </div>}
        {plan.seats.map(seat => <article key={seat.id} className="recovery-seat">
          <div>
            <b>{String(seat.seat).padStart(2, "0")} · {seat.name}</b>
            {(seat.missing || seat.failed) && <strong>{seat.missing ? "连接缺失" : "行动失败"}</strong>}
            <small>{seat.model}</small>
          </div>
          <StageSelect label={seat.seat + " 号替换模型"} disabled={busy}
            value={changes[seat.id] ?? ""} invalid={seat.missing && !changes[seat.id]}
            options={[{ value: "", label: seat.missing ? "请选择模型" : "沿用原连接" },
              ...plan.models.map(a => ({ value: a.id, label: a.label, detail: a.modelId }))]}
            onChange={value => setChanges(prev => ({ ...prev, [seat.id]: value }))} />
        </article>)}
      </>}
    </>}
    {error && <p className="pool-error" role="alert">{error}</p>}
    <footer>
      {!direct && <button disabled={busy} onClick={back}>返回档案</button>}
      {error && <button disabled={busy} onClick={() => reload(n => n + 1)}>重新检查</button>}
      {plan && <button className="resume-primary" disabled={busy || !!missing || (!!direct && !count)}
        onClick={() => {
          setError("");
          const selected = Object.fromEntries(Object.entries(changes).filter(([, value]) => value));
          void onResume(plan, selected).catch(e => setError(e.message));
        }}>{busy ? "正在恢复…" : count ? "确认更换 " + count + " 席并返回现场" : "确认续局"}</button>}
    </footer>
  </section>;
}
