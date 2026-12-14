import { useState } from "react";
import { categories, defaults, type Preferences } from "./preferences";
import { DataPanel, AboutPanel } from "./SystemPanels";
import type { RecordItem } from "./Recovery";
import { StageSelect } from "./StageSelect";

export type SettingProps = {
  prefs: Preferences;
  update: (patch: Partial<Preferences>) => void;
  saved: boolean;
};
const sections = [...categories, { title: "数据管理", fields: [] }, { title: "关于系统", fields: [] }];
export function SettingsCenter({ prefs, update, saved, onArchive, onData, onModels, onRules }: SettingProps & {
  onArchive: (records: RecordItem[]) => void;
  onData?: () => void;
  onModels?: () => void;
  onRules: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const section = sections[index];
  return <section className="preferences">
    <aside>
      <h2>剧场设置</h2>
      <nav aria-label="设置分类">{sections.map(({ title }, i) =>
        <button key={title} aria-pressed={i === index} onClick={() => { setIndex(i); setConfirm(false); }}>
          <span>0{i + 1}</span>{title}
        </button>)}</nav>
    </aside>
    <div className="pref-main">
      <h3>{section.title}</h3>
      <div className="pref-list" key={index}>
        {section.title === "数据管理" && onData && <button className="dc-open" onClick={onData}>打开数据管理中心　›</button>}
        {section.title === "数据管理" && <DataPanel prefs={prefs} update={update} onArchive={onArchive} />}
        {section.title === "关于系统" && <AboutPanel saved={saved} onRules={onRules} />}
        {section.title === "AI 行为" && onModels && <button className="dc-open" onClick={onModels}>模型接入　›</button>}
        {section.title === "AI 行为" && <p className="pref-scope">设置在新局生效。断点续局保留开局时的设置。</p>}
        {section.fields.map(f => {
        const id = "pref-" + f.key;
        const value = prefs[f.key];
        return <div className="pref-row" key={f.key}>
          <div><b id={id}>{f.label}</b>{f.note && <p>{f.note}</p>}</div>
          {"options" in f ? <StageSelect label={f.label} value={String(value)}
            options={f.options.map(([value, label]) => ({ value, label }))}
            onChange={v => update({ [f.key]: v })} />
          : "min" in f ? <div className="pref-range">
              <input type="range" aria-labelledby={id} min={f.min} max={f.max} step={f.step}
                value={Number(value)} onChange={e => update({ [f.key]: e.target.valueAsNumber })} />
              <output>{f.unit === "秒" ? Number(value) / 1000 : value}{f.unit}</output>
            </div>
          : <button className="pref-switch" role="switch" aria-labelledby={id} aria-checked={!!value}
              onClick={() => update({ [f.key]: !value })} />}
        </div>;
      })}</div>
      {section.fields.length > 0 && <footer>
        <small role="status">{confirm ? "重置全部偏好？" : saved ? "已自动保存到此浏览器" : "无法保存，仅本次生效"}</small>
        {confirm && <button onClick={() => setConfirm(false)}>取消</button>}
        <button onClick={() => {
          if (confirm) update(defaults);
          setConfirm(!confirm);
        }}>{confirm ? "确认重置" : "恢复默认设置"}</button>
      </footer>}
    </div>
  </section>;
}
