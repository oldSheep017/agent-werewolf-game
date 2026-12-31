import React, { useState } from "react";
import { actionKinds, actionLabels, admissionLabels, summarizeAdmission, type ActionKind, type ActionMatrix } from "../shared/action-admission";
import { causeKeys, causes, qualityView, thresholds, type QualityCounts, type QualitySnapshot } from "../shared/model-quality";

const pct = (n:number,d:number) => d ? (n*100/d).toFixed(1)+"%" : "—";
const fmt = (n:number) => n.toLocaleString("zh-CN");
const short = (model:string) => model.split("/").at(-1) || model;
const fraction = (n:number,d:number) => d ? fmt(n)+" / "+fmt(d) : "暂无可判定样本";

function Rate({label,pass,count}:{label:string;pass:number;count:number}) {
  return <section>
    <small>{label}</small>
    <strong>{pct(pass,count)}</strong>
    <small>{fraction(pass,count)}</small>
    <div className="mq-track"><i style={{width:count ? pct(pass,count) : 0}}/></div>
  </section>;
}
function Gate({actions,kind}:{actions?:ActionMatrix;kind:ActionKind|""}) {
  if (!actions) return <small>未在当前池</small>;
  const summary=summarizeAdmission(actions);
  const status=kind ? actions[kind] : summary.status;
  return <span className={"mq-gate "+(status??"")}>
    {status ? admissionLabels[status] : !kind && summary.tested ? `已验 ${summary.tested}/${actionKinds.length}` : "未验证"}
  </span>;
}
function Rates({r,raw}:{r:QualityCounts;raw:boolean}) {
  return <>
    <td>{fmt(r.requests)}</td>
    <td>{pct(r.firstPass,r.first)}{r.first>0 && <small>{fraction(r.firstPass,r.first)}</small>}</td>
    <td>{pct(r.recovered,r.retried)}{r.retried>0 && <small>{fraction(r.recovered,r.retried)}</small>}</td>
    {raw && <td>{r.strict+r.compatible+r.blocked ? [r.strict,r.compatible,r.blocked].join(" / ") : "—"}</td>}
    <td className={r.failures ? "wolves":""}>{r.requests>r.unavailable ? fmt(r.failures) : "—"}</td>
    <td>{r.failures ? causeKeys.filter(c=>r[c]===Math.max(...causeKeys.map(k=>r[k]))).map(c=>causes[c]).join("、") : "—"}</td>
  </>;
}

export function QualityBoard({data}:{data:QualitySnapshot}) {
  const [source,setSource]=useState<"history"|"protocol">("history");
  const [model,setModel]=useState(""), [kind,setKind]=useState<ActionKind|"">("");
  const [expanded,setExpanded]=useState(false);
  const raw=source==="protocol";
  const {models,actions,byModel,warnings,totals:t}=qualityView(data,source,model,kind);
  const {sources:s}=data;
  const focused=byModel.find(m=>m.model===model);
  const peak=Math.max(1,...actions.map(a=>a.failures));
  const blocked=warnings.filter(w=>w.level==="blocked").length;
  const focus=(m:string,k:ActionKind|"")=>{setModel(m);setKind(k);setExpanded(false);};
  const protocolCount = t.strict+t.compatible+t.blocked;
  const lost=s.unreadable+s.unreadableTraces;
  return <div className="mq">
    <div className="filters">
      <div className="mq-switch" role="group" aria-label="统计来源">
        <button aria-pressed={!raw} onClick={()=>setSource("history")}>对局采纳</button>
        <button aria-pressed={raw} onClick={()=>setSource("protocol")}>协议重放</button>
      </div>
      <select aria-label="筛选模型" value={model} onChange={e=>setModel(e.target.value)}>
        <option value="">全部模型</option>
        {model && !models.includes(model) && <option value={model}>{model}（已移除）</option>}
        {models.map(m=><option key={m} value={m}>{m}</option>)}
      </select>
      <select aria-label="筛选行动" value={kind} onChange={e=>setKind(e.target.value as ActionKind|"")}>
        <option value="">全部行动</option>
        {actionKinds.map(k=><option key={k} value={k}>{actionLabels[k]}</option>)}
      </select>
      {(model || kind) && <button className="mq-link" onClick={()=>focus("","")}>清除筛选</button>}
      <small>{raw?"本机采集与独立探针":`本机存档 · 共 ${s.games} 局`}</small>
    </div>
    {s.admissionsUnavailable && <p role="alert">当前模型池准入记录无法读取，请检查本地配置。统计预警仍可查看。</p>}
    {!!(lost || s.skipped || t.unmatched) && <p role="status">读取异常 {lost} 份，跳过 {s.skipped} 条审计。当前筛选有 {t.unmatched} 组无法匹配唯一首次请求，已从两项成功率中排除。</p>}
    <div className="stats" aria-live="polite">
      <Rate label="首次成功率" pass={t.firstPass} count={t.first}/>
      <Rate label="重试恢复率" pass={t.recovered} count={t.retried}/>
      <section><small>失败请求</small><strong>{t.requests>t.unavailable ? fmt(t.failures) : "—"}</strong>
        <small>共 {fmt(t.requests)} 条{raw?"样本":"请求"} · {raw?`证据不足 ${t.unavailable}`:`重试未恢复 ${t.retried-t.recovered} 次`}</small>
      </section>
      <section><small>准入预警</small><strong>{warnings.length}</strong>
        <small>已拒绝 {blocked} 项 · 建议复核 {warnings.length-blocked} 项</small>
      </section>
    </div>
    {raw ? <section className="mq-note">
      <div><b>完整协议分级</b><span className="good">严格通过 {t.strict}</span><span className="draw">兼容通过 {t.compatible}</span>
        <span className="wolves">拒绝 {t.blocked}</span><small>通过率 {pct(t.strict+t.compatible,protocolCount)}</small></div>
      <p>独立探针 {t.probes} 条，仅参与分级和失败分析。简票 {t.repairs} 条，其中 {t.recoveredByRepair} 次行动靠简票恢复。全库未完成探针 {s.incompleteProbes} 份。</p>
    </section> : <p className="mq-caption">按裁判实际采纳统计。当前有 {fmt(t.inferred)} 条旧审计按顺序推断，已标记自动重试 {t.automatic} 次、续跑 {t.resume} 次。</p>}
    <div className="charts">
      <section>
        <div className="mq-heading"><h2>行动失败分布</h2>
          {actions.length>6 && <button className="mq-link" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"收起":`全部 ${actions.length} 项`}</button>}
        </div>
        <div className="mq-legend">{causeKeys.map(c=><small key={c}><i className={c}/>{causes[c]} {t[c]}</small>)}</div>
        {!t.requests ? <p className="mq-empty">{raw?"当前没有可重放样本。采集新响应后刷新即可。":"当前没有匹配的模型行动记录。"}</p> :
          <div className="mq-bars">{actions.slice(0,expanded ? actions.length : 6).map(a=>
            <button key={a.kind} aria-pressed={kind===a.kind} onClick={()=>setKind(kind===a.kind?"":a.kind)}
              title={causeKeys.map(c=>causes[c]+" "+a[c]).join(" · ")}>
              <span>{actionLabels[a.kind]}</span>
              <span className="mq-stack">{causeKeys.map(c=><i key={c} className={c} style={{width:a[c]*100/peak+"%"}}/>)}</span>
              <b>{a.requests>a.unavailable ? a.failures : "—"}</b><small>{pct(a.failures,a.requests-a.unavailable)}</small>
              <span className="mq-sr">{causeKeys.map(c=>causes[c]+a[c]).join("，")}</span>
            </button>)}</div>}
        <small>条长表示失败次数，右侧为该行动失败率。点击行动筛选。</small>
      </section>
      <section>
        <div className="mq-heading"><h2>准入预警</h2><small>仅提示 · 不修改模型池</small></div>
        {warnings.length ? <div className="mq-alerts">{warnings.map(w=>
          <button key={w.model+"-"+w.kind} title={w.model} onClick={()=>focus(w.model,w.kind)}>
            <span className={"mq-tag "+w.level}>{w.level==="blocked"?"已拒绝":"复核"}</span>
            <span><b>{short(w.model)} · {actionLabels[w.kind]}</b><small>{w.reasons.join(" · ")}</small></span>
            <span aria-hidden>›</span>
          </button>)}</div> : <p className="mq-empty">{s.admissionsUnavailable?"正式准入状态未知。":"当前筛选没有触发预警。"}<br/>样本不足或未验证的行动仍需补充证据。</p>}
        <small>点击预警定位模型和行动。正式状态以当前接入配置为准。</small>
      </section>
    </div>
    <section>
      <div className="mq-heading"><h2>{model?"行动明细":"模型对比"}</h2>
        {model ? <button className="mq-link" onClick={()=>setModel("")}>返回全部模型</button> : <small>按失败次数排序 · 点击模型查看行动</small>}
      </div>
      {model && <p className="mq-model">{model}</p>}
      <div className="scroll"><table>
        <thead><tr>{[model?"行动":"模型",raw?"样本":"请求","首次成功率","重试恢复率",...(raw ? ["严格 / 兼容 / 拒绝"] : []),"失败","主要失败原因","正式准入"].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{model ? actions.map(a=><tr key={a.kind}>
          <td><button className="mq-link" onClick={()=>setKind(kind===a.kind?"":a.kind)}>{actionLabels[a.kind]}</button></td>
          <Rates r={a} raw={raw}/><td>{s.admissionsUnavailable ? "读取异常" : <Gate actions={focused?.actions} kind={a.kind}/>}</td>
        </tr>) : byModel.map(m=><tr key={m.model}>
          <td><button className="mq-link" title={m.model} onClick={()=>setModel(m.model)}>{m.model}</button></td>
          <Rates r={m} raw={raw}/><td>{s.admissionsUnavailable ? "读取异常" : <Gate actions={m.actions} kind={kind}/>}</td>
        </tr>)}</tbody>
      </table></div>
      {!model && !byModel.length && <p>暂无模型记录。</p>}
    </section>
    <details>
      <summary>统计口径与预警规则</summary>
      <p>首次成功率按首次成功的行动数除以可判定的首次请求数。重试恢复率只看首次失败且有可判定重试的行动，后续成功一次即算恢复。多轮重试和断点续跑按同一决定合并。失败分布按每一次失败请求计数，未采集显示为「—」。</p>
      <p>存档按每局最后一帧去重，包含未完结对局及 P0 验收批次。协议重放按当前规则复核，完整协议严格或兼容通过均算成功。独立探针不推断首次或重试，简票单独校验，证据不足不算拒绝。</p>
      <p>按模型和行动分别判断。首次样本至少 {thresholds.first} 次且成功率低于 {thresholds.firstRate*100}%，或重试行动至少 {thresholds.retries} 次且恢复率低于 {thresholds.recoveryRate*100}%，提示复核。重放中完整协议被拒绝也提示复核。只有当前接入已有正式拒绝记录才标为「已拒绝」。历史数据按模型 ID 合并，可能跨接入地址和版本。</p>
    </details>
  </div>;
}
