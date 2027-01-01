import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { BRANDS } from "../../../shared/agents";
import { rosterFor } from "../../../shared/boards";
import type { Character } from "../../../shared/characters";
import { resizeSeats, type SeatChoice, type Setup } from "../../../shared/lineup";
import { DEFAULT_WIN_RULE, victory, WIN_RULES } from "../../../shared/victory";
import { api, type Config } from "../api";
import { ModelConnections } from "../ModelConnections";
import { portraitUrl } from "../portraits";
import type { Preset } from "../settings-backup";
import { StageSelect } from "../StageSelect";
import { TheatreDialog } from "../TheatreDialog";
import { boardLabel, boardOptions, rosterSummary, setupBlocker, setupBudget, setupSummary, tablePosition } from "./setup";
import { moonThemeStyle, type MoonTheme } from "./tokens";

const steps = ["规则与版型", "阵容与模型", "预算与确认"] as const;
type Step = 0 | 1 | 2;
export type WizardProps = {
  theme: MoonTheme; draft: Setup; config: Config | null; people: Character[];
  busy: boolean; restart?: boolean; problem: string; notice: string;
  presets: Preset[]; name: string; deleting: boolean;
  onUpdate: (patch: Partial<Setup>) => void;
  onSeat: (index: number, patch: Partial<SeatChoice>) => void;
  onLoadPreset: (name: string) => void; onName: (name: string) => void;
  onToggleDelete: () => void; onStore: (remove: boolean) => void;
  onApply: (setup: Setup) => void; onCancel: () => void;
  onConfig?: (config: Config) => void;
  onRefreshPricing?: () => void; pricingRefresh?: string; refreshingPricing?: boolean;
};

function Heading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return <div className="moon-setup-heading"><h2>{children}</h2>{aside}</div>;
}

function TablePreview({ draft, people, theme, lineup = false }: Pick<WizardProps, "draft" | "people" | "theme"> & { lineup?: boolean }) {
  return <figure className={"moon-setup-table" + (lineup ? " is-lineup" : "")} aria-label={lineup ? "当前席位预览，身份将在开局随机发放" : boardLabel(draft) + "席位预览"}>
    <img className="moon-setup-table-art" src={theme === "day" ? "/stage/day.webp" : "/stage/night.webp"} alt="" />
    <div className="moon-setup-table-seats" aria-hidden="true">
      {draft.seats.map((seat, i) => {
        const p = lineup ? people.find(p => p.id === seat.person) : undefined;
        const src = p && portraitUrl(p.portrait, "idle-bust");
        const pos = tablePosition(i, draft.size);
        return <div className={"moon-setup-table-seat" + (p ? " is-assigned" : "") + (pos.front ? " is-front" : "")} key={i}
          style={{ "--seat-x": pos.x + "%", "--seat-y": pos.y + "%", zIndex: Math.round(pos.y) } as CSSProperties}>
          {src && <img src={src} alt="" />}
          {lineup && !src && <span className="moon-seat-random">{p?.name[0] ?? "?"}</span>}
          <span className="moon-seat-number">{String(i + 1).padStart(2, "0")}</span>
        </div>;
      })}
    </div>
    <figcaption>{lineup ? "实际席位预览 · 未指定人物开局随机分配" : boardLabel(draft) + " · 身份随机发放"}</figcaption>
  </figure>;
}

function RulesStep(p: WizardProps & { openModels: () => void }) {
  const { draft, config, onUpdate, busy } = p;
  const demo = draft.mode === "demo";
  const winRule = draft.winRule ?? DEFAULT_WIN_RULE;
  return <div className="moon-setup-grid moon-setup-rules">
    <div className="moon-setup-column">
      <section className="moon-setup-section">
        <Heading>对局模式</Heading>
        <div className="moon-setup-segment" role="group" aria-label="对局模式">
          <button type="button" aria-pressed={demo} disabled={busy} onClick={() => onUpdate({ mode: "demo", seats: resizeSeats(draft.seats, draft.size, true) })}>演示局</button>
          <button type="button" aria-pressed={!demo} disabled={busy || !config?.ready} onClick={() => onUpdate({ mode: "model" })}>AI 对局</button>
        </div>
        <p>{demo ? "由规则机器人扮演，不调用模型 API。" : "真实模型参与推理、行动与发言。"}</p>
        {!config?.ready && <p>暂无可用模型。{p.onConfig && <button type="button" className="moon-setup-link" onClick={p.openModels}>前往模型接入 →</button>}</p>}
      </section>
      <section className="moon-setup-section">
        <Heading>人数与板型</Heading>
        <StageSelect label="人数与板型" value={draft.board === "wolfKing" ? draft.board : String(draft.size)} disabled={busy}
          options={boardOptions} onChange={value => {
            const size = value === "wolfKing" ? 12 : Number(value);
            onUpdate({ size, board: value === "wolfKing" ? "wolfKing" : "standard", seats: resizeSeats(draft.seats, size) });
          }} />
        <p>{draft.size} 人 · {rosterSummary(draft)}</p>
      </section>
      <section className="moon-setup-section">
        <Heading>胜负规则</Heading>
        <div className="moon-setup-segment" role="group" aria-label="胜负规则">
          {WIN_RULES.map(rule => <button type="button" key={rule} disabled={busy} aria-pressed={rule === winRule} onClick={() => onUpdate({ winRule: rule })}>{victory[rule].label}</button>)}
        </div>
        <p aria-live="polite">狼人获胜需{victory[winRule].goal}。{winRule === "edge" && draft.board === "standard" && draft.size === 12 && "翻牌后仍存活的白痴计入神职。"}</p>
      </section>
    </div>
    <div className="moon-setup-column moon-roster-column">
      <TablePreview {...p} />
      <section className="moon-setup-roster">
        <Heading>身份构成</Heading>
        <div className="moon-roster-grid">
          {rosterFor(draft.size, draft.board).map(role => <div className="moon-roster-role" key={role.role}>
            <img src={"/cards/" + role.role + ".webp"} alt="" />
            <div><span>{role.name}</span><strong>× {role.count}</strong></div>
          </div>)}
        </div>
      </section>
    </div>
  </div>;
}

function LineupStep(p: WizardProps & { openModels: () => void }) {
  const { draft, config, people, onSeat, busy } = p;
  const fixed = draft.seats.filter(s => s.person).length;
  const bound = draft.seats.filter(s => s.model).length;
  const demo = draft.mode === "demo";
  const models = (config?.agents ?? []).filter(a => a.modelId);
  const used = new Set(draft.seats.map(s => s.person));
  return <div className="moon-setup-grid moon-setup-lineup">
    <div className="moon-setup-column">
      <Heading aside={<button type="button" className="moon-setup-small" disabled={busy || (!fixed && !bound)} onClick={() => p.onUpdate({ seats: resizeSeats([], draft.size) })}>{!fixed&&!bound?"当前全部随机":"恢复全随机"}</button>}>席位安排</Heading>
      <p className="moon-lineup-count">{fixed}/{draft.size} 已指定人物{!demo && ` · ${bound}/${draft.size} 已绑定模型`}</p>
      <div className="moon-lineup-seats" data-seat-count={draft.size}>
        {draft.seats.map((seat, i) => {
          const person = people.find(c => c.id === seat.person);
          const icon = person && portraitUrl(person.portrait, "idle-bust");
          const absent = !!seat.model && !models.some(a => a.modelId === seat.model);
          return <div className="moon-lineup-seat" key={i}>
            <div className="moon-lineup-portrait">{icon ? <img src={icon} alt="" /> : <span aria-hidden="true">{person?.name[0] ?? "?"}</span>}</div>
            <b className="moon-lineup-number">{String(i + 1).padStart(2, "0")}</b>
            <div className="moon-lineup-controls">
              <StageSelect label={i + 1 + " 号人物"} value={seat.person} disabled={busy} invalid={!!seat.person && !person}
                options={[{ value: "", label: "随机人物" },
                  ...(seat.person && !person ? [{ value: seat.person, label: "人物已失效", disabled: true }] : []),
                  ...people.map(c => ({ value: c.id, label: c.name, icon: portraitUrl(c.portrait),
                    detail: used.has(c.id) && seat.person !== c.id ? "已入席" : c.tag, disabled: used.has(c.id) && seat.person !== c.id }))]}
                onChange={person => onSeat(i, { person })} />
              {!demo && <StageSelect label={i + 1 + " 号模型"} value={seat.model} disabled={busy} invalid={absent}
                options={[{ value: "", label: "随机模型" }, ...(absent ? [{ value: seat.model, label: "未启用", detail: seat.model, disabled: true }] : []),
                  ...models.map(a => ({ value: a.modelId!, label: a.label, detail: a.modelId!, icon: "/icons/brands/" + BRANDS[a.brand].icon + ".svg" }))]}
                onChange={model => onSeat(i, { model })} />}
            </div>
          </div>;
        })}
      </div>
    </div>
    <div className="moon-setup-column moon-lineup-preview">
      <TablePreview {...p} lineup />
      <section className="moon-lineup-note">
        <Heading aside={!demo && p.onConfig && <button type="button" className="moon-setup-link" disabled={busy} onClick={p.openModels}>管理模型 →</button>}>{fixed} 位人物已指定</Heading>
        <p>{draft.size - fixed} 席将在开局随机选人。同一人物不可重复入席。</p>
        {!demo && <p>模型可重复分配；随机席位优先使用分配次数最少的已启用模型。当前模型池有 {models.length} 个模型。</p>}
      </section>
    </div>
  </div>;
}

function NumberField({ label, unit, value, placeholder, min, max, step = 1, onChange, disabled }: {
  label: string; unit: string; value: number | undefined; placeholder?: string; min: number; max?: number;
  step?: number | "any"; onChange: (n: number | undefined) => void; disabled: boolean;
}) {
  return <label className="moon-budget-field"><span>{label}</span><span className="moon-budget-input">
    <input type="number" min={min} max={max} step={step} value={value ?? ""} placeholder={placeholder}
      onChange={e => onChange(e.target.value === "" ? undefined : Number(e.target.value))} disabled={disabled} />
    <span>{unit}</span>
  </span></label>;
}

function BudgetStep(p: WizardProps & { openModels: () => void }) {
  const { draft, config, onUpdate, busy } = p;
  const budget = setupBudget(draft, config);
  const { demo, amount, rows, unknown, random, unknownLimit } = budget;
  const fixed = draft.seats.filter(s => s.person).length;
  const winRule = draft.winRule ?? DEFAULT_WIN_RULE;
  const fmt = (n: number) => n.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
  return <div className="moon-setup-grid moon-setup-budget">
    <div className="moon-setup-column">
      <section className="moon-setup-section">
        <Heading>单局预算</Heading>
        <div className="moon-budget-fields">
          <NumberField label="最长轮数" unit="轮" min={1} max={12} value={draft.rounds || undefined} disabled={busy} onChange={rounds => onUpdate({ rounds: rounds ?? 0 })} />
          <NumberField label="模型请求上限" unit="次" min={1} max={200} value={draft.calls || undefined} disabled={busy} onChange={calls => onUpdate({ calls: calls ?? 0 })} />
          {!demo && <>
            <NumberField label="Token 上限" unit="Token" min={1} max={config?.requestBudgetDefaults?.tokens ?? 1500000} value={draft.maxTokens} placeholder={String(config?.requestBudgetDefaults?.tokens ?? 1500000)} disabled={busy} onChange={maxTokens => onUpdate({ maxTokens })} />
            <NumberField label="金额保护上限（可选）" unit="元" min={0.000001} max={config?.requestBudgetDefaults?.costMicros === undefined ? 1000000 : config.requestBudgetDefaults.costMicros / 1e6} step="any" value={draft.maxCny} placeholder={config?.requestBudgetDefaults?.costMicros === undefined ? "未设置" : String(config.requestBudgetDefaults.costMicros / 1e6)} disabled={busy} onChange={maxCny => onUpdate({ maxCny })} />
          </>}
        </div>
        {demo && ((draft.maxTokens!==undefined && (!Number.isSafeInteger(draft.maxTokens)||draft.maxTokens<1||draft.maxTokens>100000000)) ||
          (draft.maxCny!==undefined && (!Number.isFinite(draft.maxCny)||draft.maxCny<0.000001||draft.maxCny>1000000))) &&
          <button type="button" className="moon-setup-small" disabled={busy}
          onClick={()=>onUpdate({maxTokens: draft.maxTokens!==undefined && (!Number.isSafeInteger(draft.maxTokens)||draft.maxTokens<1||draft.maxTokens>100000000) ? undefined : draft.maxTokens,
            maxCny: draft.maxCny!==undefined && (!Number.isFinite(draft.maxCny)||draft.maxCny<0.000001||draft.maxCny>1000000) ? undefined : draft.maxCny})}>
            清除演示局中不适用的无效模型预算
          </button>}
        <p>{demo ? "演示局不产生模型调用费用。" : `有效 Token 上限 ${fmt(budget.tokens)}；金额${amount===undefined?"未设置上限":`上限 ¥${fmt(amount)}（${draft.maxCny===undefined?"服务端默认":"本局设置"}）`}。预算为保护上限，不代表实际消费。`}</p>
      </section>
      <section className="moon-setup-section">
        <Heading aside={!demo && <span>元 / 百万 Token</span>}>模型费用</Heading>
        {demo ? <p className="moon-budget-demo">¥ 0 <span>演示局不调用外部模型</span></p> : <>
          <div className="moon-budget-table-scroll">
            <table className="moon-budget-table">
              <thead><tr><th>模型</th><th>输入单价</th><th>输出单价</th><th>核价状态</th></tr></thead>
              <tbody>{rows.length ? rows.map(({ agent, fixed, price }) => <tr key={agent.id}>
                <td><strong>{agent.label}</strong><small>{fixed ? fixed + " 席指定" : "随机池候选"}{fixed && random > 0 ? " · 随机池候选" : ""}</small></td>
                <td>{price ? fmt(price.input) : "—"}</td><td>{price ? fmt(price.output) : "—"}</td>
                <td className={price ? "moon-budget-good" : "moon-budget-warning"}>{price ? "已核验" : "待核验"}</td>
              </tr>) : <tr><td colSpan={4}>暂无已启用模型</td></tr>}</tbody>
            </table>
          </div>
          {unknown && <p>未核价模型可在模型管理中更换；单价来自服务端费用核验表。</p>}
          <div className="moon-setup-fee-note"><span className={unknown ? "moon-budget-warning" : ""}>{unknown ? "费用估算：部分单价待核验" : "实际消耗取决于推理次数与内容，开局前无法准确估算。"}</span>
            {p.onConfig && <button type="button" className="moon-setup-link" disabled={busy} onClick={p.openModels}>管理模型 →</button>}</div>
        </>}
      </section>
    </div>
    <div className="moon-setup-column moon-confirm" style={{ "--confirm-art": `url(${p.theme === "day" ? "/stage/day.webp" : "/stage/night.webp"})` } as CSSProperties}>
      <section className="moon-setup-section">
        <Heading>对局确认</Heading>
        <dl className="moon-confirm-list">
          <div><dt>对局模式</dt><dd>{demo ? "演示局" : "AI 对局"}</dd></div>
          <div><dt>人数与板型</dt><dd>{boardLabel(draft)}</dd></div>
          <div><dt>胜负规则</dt><dd>{victory[winRule].label}</dd></div>
          <div><dt>身份构成</dt><dd>{rosterSummary(draft)}</dd></div>
          <div><dt>角色与模型</dt><dd>{fixed} 位指定 / {draft.size - fixed} 位随机{!demo && <><br />{draft.size - random} 席指定模型 / {random} 席随机</>}</dd></div>
        </dl>
      </section>
      <section className="moon-setup-section moon-fuse">
        <Heading aside={<span className={demo ? "" : unknown ? "moon-budget-warning" : "moon-budget-good"}>{demo ? "不计费" : unknown ? "单价待核验" : "单价已核验"}</span>}>费用熔断保护</Heading>
        {demo ? <p>本局使用规则机器人，不触发外部模型费用。</p> : <>
          <ul>
            <li>请求或 Token 超出额度时停止发出新请求。</li>
            <li>异常用量或未知用量达到阈值时暂停对局{unknownLimit !== undefined ? `（未知用量阈值 ${unknownLimit} 次）` : ""}。</li>
            <li>{amount === undefined ? "未设置金额上限，仍启用请求与 Token 保护。" : `金额保护上限 ¥${fmt(amount)}，未核价模型不得发起请求。`}</li>
          </ul>
          <p className="moon-fuse-notice">已发出的请求仍可能计费，实际费用以服务商账单为准。</p>
        </>}
      </section>
    </div>
  </div>;
}

export function MoonSetupView(p: WizardProps & { step: Step; onStep: (step: Step) => void; openModels: () => void; rootRef?: Ref<HTMLElement> }) {
  const { draft, step, busy, presets, name, deleting } = p;
  const budget = setupBudget(draft, p.config);
  const problem = p.problem || budget.priceProblem;
  const blocker = setupBlocker(draft,p.config,p.people,p.problem);
  const exists = presets.some(pre => pre.name === name.trim());
  return <section ref={p.rootRef} className="moon-setup" data-moon-theme={p.theme} style={moonThemeStyle(p.theme)} aria-label="新版对局配置中心">
    <header className="moon-setup-header">
      <div>
        <h1>配置对局</h1>
      </div>
      <nav className="moon-setup-steps" aria-label="配置进度">
        {steps.map((label, i) => <button type="button" key={label} disabled={busy} aria-current={i === step ? "step" : undefined}
          onClick={() => p.onStep(i as Step)}><span>{i < step ? "✓" : i + 1}</span>{label}</button>)}
      </nav>
      <div className="moon-setup-presets">
        <StageSelect label="载入预设" value="" disabled={busy || !presets.length} options={[
          { value: "", label: presets.length ? "载入预设" : "暂无预设", disabled: true },
          ...presets.map(pre => ({ value: pre.name, label: pre.name, detail: setupSummary(pre.setup) }))
        ]} onChange={p.onLoadPreset} />
        <details>
          <summary>管理预设</summary>
          <div className="moon-setup-preset-panel">
            <label>预设名称<input maxLength={24} value={name} onChange={e => p.onName(e.target.value)} disabled={busy} /></label>
            <div><button type="button" disabled={busy || !name.trim() || !!p.problem} onClick={() => p.onStore(false)}>{exists ? "更新预设" : "保存预设"}</button>
              <button type="button" disabled={busy || !exists} onClick={p.onToggleDelete}>{deleting ? "取消" : "删除预设"}</button></div>
            {deleting && <p role="alert">删除「{name.trim()}」？当前阵容保留。<button type="button" disabled={busy} onClick={() => p.onStore(true)}>确认删除</button></p>}
          </div>
        </details>
      </div>
    </header>
    <div className="moon-setup-main" key={step}>
      {p.restart && <p className="moon-setup-restart">原局已自动存档，新局将重新发放身份。</p>}
      {step === 0 ? <RulesStep {...p} /> : step === 1 ? <LineupStep {...p} /> : <BudgetStep {...p} />}
    </div>
    <div className="moon-setup-dock">
    {step===2 && blocker && <section id="moon-setup-blocker-reason" className="moon-setup-blocker" role="alert" aria-label="开演前需要处理的问题">
      <div><strong>暂不能开演：{blocker.message}</strong><p>{blocker.kind==="pricing"?"需使用已核价模型；服务端核价后刷新。":blocker.detail}</p>{blocker.kind==="pricing"&&<details><summary>查看未核价详情</summary><p>{blocker.detail}</p></details>}{p.pricingRefresh && <p role="status">{p.pricingRefresh}</p>}</div>
      <div className="moon-blocker-actions">
        {blocker.kind==="mode" && <button type="button" disabled={busy} onClick={()=>p.onStep(0)}>检查对局模式</button>}
        {(blocker.kind==="lineup"||blocker.kind==="pricing") && <button type="button" disabled={busy} onClick={()=>p.onStep(1)}>检查阵容</button>}
        {(blocker.kind==="mode"||blocker.kind==="pricing")&&p.onConfig&&<button type="button" disabled={busy} onClick={p.openModels}>模型管理</button>}
        {blocker.kind==="budget"&&<button type="button" onClick={()=>(document.querySelector<HTMLElement>(".moon-budget-fields input:invalid")??document.querySelector<HTMLElement>(".moon-budget-fields input"))?.focus()}>检查预算</button>}
        {blocker.kind==="pricing"&&p.onRefreshPricing&&<button type="button" disabled={busy||p.refreshingPricing} onClick={p.onRefreshPricing}>{p.refreshingPricing?"刷新中…":"刷新核价状态"}</button>}
      </div>
    </section>}
    <footer className="moon-setup-footer">
      <div className="moon-setup-summary"><strong>{setupSummary(draft)}</strong><p role="status" className={step === 2 && problem ? "moon-budget-warning" : ""}>{step === 2 && problem ? "请处理上方提示" : p.notice || (step === 2 && !budget.demo ? budget.amount===undefined?"按量计费 · 未设置金额上限":"按量计费 · 金额上限 ¥"+budget.amount.toLocaleString("zh-CN",{maximumFractionDigits:6}) : "")}</p></div>
      <div className="moon-setup-actions">
        <button type="button" className="moon-setup-secondary" disabled={busy} onClick={() => step === 0 ? p.onCancel() : p.onStep((step - 1) as Step)}>{step === 0 ? "取消配置" : "上一步"}</button>
        {step < 2 ? <button type="button" className="moon-setup-primary" disabled={busy} onClick={() => p.onStep((step + 1) as Step)}>{step === 0 ? "下一步：安排阵容" : "下一步：预算与确认"} <span aria-hidden="true">→</span></button>
          : <button type="button" className="moon-setup-primary" disabled={busy || !!problem} title={problem || undefined} aria-describedby={problem ? "moon-setup-blocker-reason" : undefined} onClick={() => { if (!busy && !problem) p.onApply(draft); }}>{busy ? "正在入席…" : p.restart ? "确认重新开局" : budget.demo ? "开始免费演示" : "开始 AI 观战"} <span aria-hidden="true">→</span></button>}
      </div>
    </footer>
    </div>
  </section>;
}

export function MoonSetupWizard(props: WizardProps) {
  const [step, setStep] = useState<Step>(0);
  const [manage, setManage] = useState(false);
  const [refreshingPricing,setRefreshingPricing] = useState(false);
  const [pricingRefresh,setPricingRefresh] = useState("");
  async function refreshPricing() {
    if (!props.onConfig || refreshingPricing) return;
    setRefreshingPricing(true); setPricingRefresh("");
    try { const next=await api<Config>("config"); props.onConfig(next); setPricingRefresh("已重新读取本机模型配置。"); }
    catch { setPricingRefresh("暂时无法读取本机配置，请确认服务已启动。"); }
    finally { setRefreshingPricing(false); }
  }
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const scroll = root.current?.closest(".dialog-body");
    if (scroll) scroll.scrollTop = 0;
    const main=root.current?.querySelector<HTMLElement>(".moon-setup-main");
    if(main) main.scrollTop=0;
  }, [step]);
  function move(next: Step) { setStep(next); }
  return <>
    <MoonSetupView {...props} onRefreshPricing={props.onConfig?refreshPricing:undefined} pricingRefresh={pricingRefresh} refreshingPricing={refreshingPricing} rootRef={root} step={step} onStep={move} openModels={() => setManage(true)} />
    {manage && props.onConfig && <TheatreDialog open night={props.theme === "night"} onDismiss={() => setManage(false)} fullWidth maxWidth={false} width={620} aria-label="模型接入">
      {props.config ? <ModelConnections config={props.config} onChange={props.onConfig} /> : <p role="status">正在读取模型配置，请确认本机服务已启动。</p>}
    </TheatreDialog>}
  </>;
}
