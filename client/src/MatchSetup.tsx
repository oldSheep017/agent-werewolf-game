import { useDialogDismissGuard } from "./TheatreDialog";
import { DEFAULT_WIN_RULE, victory, WIN_RULES } from "../../shared/victory";
import { StageSelect } from "./StageSelect";
import { BRANDS } from "../../shared/agents";
import { useEffect, useState } from "react";
import { resizeSeats, validSetup, type Setup, type SeatChoice } from "../../shared/lineup";
import type { CastBook, Character } from "../../shared/characters";
import { rosterFor } from "../../shared/boards";
import { api, type Config } from "./api";
import { portraitUrl } from "./portraits";
import { presetKey, type Preset } from "./settings-backup";
import { MoonSetupWizard } from "./ui-v2/MatchWizard";
import { setupProblem } from "./ui-v2/setup";
import type { MoonTheme } from "./ui-v2/tokens";

function readPresets(): Preset[] {
  try {
    const data = JSON.parse(localStorage.getItem(presetKey) ?? "[]");
    return Array.isArray(data) ? data.filter(p => typeof p?.name === "string" && validSetup(p.setup)) : [];
  } catch { return []; }
}
type Props = {
  initial: Setup;
  config: Config | null;
  busy: boolean;
  restart?: boolean;
  moonTheme?: MoonTheme;
  onCancel?: () => void;
  onConfig?: (config: Config) => void;
  onApply: (setup: Setup) => void;
};

export function MatchSetup(props: Props) {
  const [people, setPeople] = useState<Character[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<CastBook>("characters").then(book => { if (active) setPeople(book.people); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);
  return people ? <SetupEditor {...props} people={people} /> :
    <p role="status">{error || "正在读取人物志…"}</p>;
}

export function SetupEditor({ initial, config, busy, restart, onApply, people, moonTheme, onCancel, onConfig }: Props & { people: Character[] }) {
  const [draft, setDraft] = useState(initial);
  const [original]=useState(()=>JSON.stringify(initial));
  const canDismiss=()=>JSON.stringify(draft)===original||window.confirm("当前配置尚未应用，确定放弃本次修改？");
  useDialogDismissGuard(canDismiss,!!moonTheme);
  const [presets, setPresets] = useState(readPresets);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const { size, mode, board, seats } = draft;
  const winRule = draft.winRule ?? DEFAULT_WIN_RULE;
  const agents = config?.agents ?? [];
  const models = agents.filter(a => a.modelId);
  const demo = mode === "demo";
  const fixed = seats.filter(s => s.person).length;
  const bound = seats.filter(s => s.model).length;
  const used = new Set(seats.map(s => s.person));
  const missing = seats.some(s => (s.person && !people.some(p => p.id === s.person)) ||
    (s.model && !models.some(a => a.modelId === s.model)));
  const problem = setupProblem(draft, config, people);
  const title = name.trim();
  const exists = presets.some(p => p.name === title);
  function update(patch: Partial<Setup>) {
    setDeleting(false);
    setDraft({ ...draft, ...patch });
    setNotice("");
  }
  function changeSeat(i: number, patch: Partial<SeatChoice>) {
    update({ seats: seats.map((s, j) => i === j ? { ...s, ...patch } : s) });
  }
  function store(remove: boolean) {
    setDeleting(false);
    const next = presets.filter(p => p.name !== title);
    if (!remove) next.push({ name: title, setup: draft });
    try {
      localStorage.setItem(presetKey, JSON.stringify(next));
      setPresets(next);
      if (remove) setName("");
      setNotice(remove ? "预设已删除，当前阵容保留" : "预设已保存到此浏览器");
    } catch { setNotice("浏览器无法保存预设，仍可直接应用配置"); }
  }
  function loadPreset(value: string) {
    const preset = presets.find(p => p.name === value);
    if (preset) { setDeleting(false); setDraft(preset.setup); setName(preset.name); setNotice("已载入预设"); }
  }
  function changeName(value: string) { setDeleting(false); setName(value); setNotice(""); }
  if (moonTheme && onCancel) return <MoonSetupWizard theme={moonTheme} draft={draft} config={config}
    people={people} busy={busy} restart={restart} problem={problem} notice={notice}
    presets={presets} name={name} deleting={deleting} onUpdate={update} onSeat={changeSeat}
    onLoadPreset={loadPreset} onName={changeName} onToggleDelete={() => setDeleting(!deleting)}
    onStore={store} onApply={onApply} onCancel={()=>{if(canDismiss())onCancel();}} onConfig={onConfig} />;
  return <section className="match-setup">
    <header><h2>对局配置中心</h2><p>{restart ? "原局已自动存档。新局将重新发放身份。" : "挑一个板型，安排好就开演。"}</p></header>
    <div className="match-rules">
      <div>对局模式<StageSelect label="对局模式" value={mode}
        options={[{ value: "demo", label: "演示局" },
          { value: "model", label: config?.ready ? "AI 对局" : "AI 对局（未接入）", disabled: !config?.ready }]}
        onChange={value => {
          const mode = value === "demo" ? "demo" : "model";
          update({ mode, seats: resizeSeats(seats, size, mode === "demo") });
        }} /></div>
      <div>人数与板型<StageSelect label="人数与板型" value={board === "wolfKing" ? board : String(size)}
        options={[...[6, 9, 12].map(n => ({ value: String(n), label: n + " 人 · " + (n === 6 ? "入门" : n === 9 ? "进阶" : "标准") })),
          { value: "wolfKing", label: "12 人 · 白狼王" }]}
        onChange={value => {
          const king = value === "wolfKing";
          const size = king ? 12 : Number(value);
          update({ size, board: king ? "wolfKing" : "standard", seats: resizeSeats(seats, size) });
        }} /></div>
    </div>
    <fieldset className="match-victory">
      <legend>胜负规则</legend>
      <div>
        {WIN_RULES.map(rule => <label key={rule}>
          <input type="radio" name="winRule" checked={rule === winRule} value={rule}
            onChange={() => update({ winRule: rule })} />
          <span>{victory[rule].label}</span>
        </label>)}
      </div>
      <p aria-live="polite">狼人获胜需{victory[winRule].goal}。{winRule === "edge" && board === "standard" && size === 12 && "翻牌后仍存活的白痴计入神职。"}</p>
    </fieldset>
    <details className="match-roster">
      <summary>查看身份构成</summary>
      <p>{rosterFor(size, board).map(r => r.name + " × " + r.count).join(" · ")}。身份随机发放。</p>
    </details>
    <details className="match-advanced" open={missing || undefined}>
      <summary>高级设置<span>轮数、预算与席位</span></summary>
    <div className="match-presets">
      <StageSelect label="载入预设" value="" disabled={!presets.length}
        options={[{ value: "", label: presets.length ? "载入预设" : "暂无预设", disabled: true },
          ...presets.map(p => ({ value: p.name, label: p.name, detail: p.setup.size + " 人 · " + victory[p.setup.winRule ?? DEFAULT_WIN_RULE].label + " · " + (p.setup.mode === "demo" ? "演示" : "真实模型") }))]}
        onChange={loadPreset} />
      <input aria-label="预设名称" placeholder="预设名称" maxLength={24} value={name}
        onChange={e => changeName(e.target.value)} />
      <button disabled={!title || !!problem} onClick={() => store(false)}>{exists ? "更新预设" : "保存预设"}</button>
      <button disabled={!exists} onClick={() => setDeleting(!deleting)}>{deleting ? "取消" : "删除"}</button>
    </div>
    {deleting && <div className="match-delete" role="alert">
      删除预设「{title}」？当前阵容会保留。
      <button onClick={() => store(true)}>确认删除</button>
    </div>}
    <div className="match-rules match-limits">
      <label>最长轮数<input type="number" min={1} max={12} value={draft.rounds || ""}
        onChange={e => update({ rounds: Number(e.target.value) })} /></label>
      <label>模型请求上限（次）<input type="number" min={1} max={200} value={draft.calls || ""}
        onChange={e => update({ calls: Number(e.target.value) })} /></label>
    </div>
    {!demo && <div className="match-rules match-limits">
      <label>单局 Token 上限<input type="number" min={1} max={config?.requestBudgetDefaults?.tokens??1500000} step={1}
        placeholder={String(config?.requestBudgetDefaults?.tokens??1500000)} value={draft.maxTokens??""}
        onChange={e=>update({maxTokens:e.target.value===""?undefined:Number(e.target.value)})}/></label>
      <label>单局预计费用上限（元，可选）<input type="number" min={0.000001} step="any"
        placeholder={config?.requestBudgetDefaults?.costMicros!==undefined?String(config.requestBudgetDefaults.costMicros/1e6):"需已核验模型单价"}
        value={draft.maxCny??""} onChange={e=>update({maxCny:e.target.value===""?undefined:Number(e.target.value)})}/></label>
    </div>}
    <div className="match-count"><h3>席位安排</h3><span>指定 {fixed} 人{!demo && " · 绑定 " + bound + " 席模型"}</span>
      <button disabled={!fixed && !bound} onClick={() => update({ seats: resizeSeats([], size) })}>全部随机</button>
    </div>
    <div className="match-seats">
      {seats.map((seat, i) => {
        const person = people.find(p => p.id === seat.person);
        const icon = person && portraitUrl(person.portrait);
        const absent = seat.model && !models.some(a => a.modelId === seat.model);
        return <div key={i} className="match-seat" data-fixed={!!(seat.person || seat.model)}>
          <b>{String(i + 1).padStart(2, "0")}</b>
          {icon ? <img src={icon} alt="" /> : <i aria-hidden="true">{person?.name[0] ?? "?"}</i>}
          <div>
            <StageSelect label={i + 1 + " 号人物"} invalid={!!seat.person && !person}
              value={seat.person} onChange={person => changeSeat(i, { person })}
              options={[{ value: "", label: "随机人物" },
                ...(seat.person && !person ? [{ value: seat.person, label: "人物已失效", disabled: true }] : []),
                ...people.map(p => {
                  const taken = used.has(p.id) && seat.person !== p.id;
                  return { value: p.id, label: p.name, icon: portraitUrl(p.portrait),
                    detail: taken ? "已入席" : p.tag, disabled: taken };
                })]} />
            {!demo && <StageSelect label={i + 1 + " 号模型"} value={seat.model} invalid={!!absent}
              onChange={model => changeSeat(i, { model })}
              options={[{ value: "", label: "随机模型" },
                ...(absent ? [{ value: seat.model, label: "未启用", detail: seat.model, disabled: true }] : []),
                ...models.map(a => ({ value: a.modelId!, label: a.label, detail: a.modelId!,
                  icon: "/icons/brands/" + BRANDS[a.brand].icon + ".svg" }))]} />}
          </div>
        </div>;
      })}
    </div>
    </details>
    <footer><p role="status">{problem || notice || (demo ? "演示由规则机器人扮演，不调用 API。" : "模型可以重复。随机席位优先使用分配次数最少的模型。")}</p>
      <button className="match-apply" disabled={busy || !!problem} onClick={() => onApply(draft)}>
        {restart ? busy ? "正在入席…" : "确认重新开局" : busy ? "正在入席…" : "开始观战"}
      </button>
    </footer>
  </section>;
}
