import { useEffect, useRef, useState } from "react";
import { version } from "../../package.json";
import { api, type Config } from "./api";
import type { RecordItem } from "./Recovery";
import type { SettingProps } from "./SettingsCenter";
import { loadPresets, makeBackup, maxBackupBytes, presetKey, previewBackup, restoreBackup } from "./settings-backup";

function readLocal() {
  try { return loadPresets(localStorage); } catch { return null; }
}

export function DataPanel({ prefs, update, onArchive }: Pick<SettingProps, "prefs" | "update"> & { onArchive: (records: RecordItem[]) => void }) {
  const [presets, setPresets] = useState(readLocal);
  const [records, setRecords] = useState<RecordItem[] | null>();
  const [plan, setPlan] = useState<ReturnType<typeof previewBackup> | "clear" | null>(null);
  const [notice, setNotice] = useState("");
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    api<RecordItem[]>("records?scope=local").then(items => { if (active) setRecords(items); })
      .catch(() => { if (active) setRecords(null); });
    return () => { active = false; };
  }, []);

  function download() {
    try {
      const data = new Blob([JSON.stringify(makeBackup(prefs, loadPresets(localStorage)))], { type: "application/json" });
      if (data.size > maxBackupBytes) throw new Error("备份超过 8 MB");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(data);
      link.download = "月下疑局-设置-" + new Date().toISOString().slice(0, 10) + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setNotice("已发起下载，请保管好预设中的人物和模型 ID。");
    } catch { setNotice("无法导出，请检查预设数据及浏览器存储权限。"); }
  }
  async function preview(file: File) {
    setReading(true);
    setNotice("");
    try {
      if (file.size > maxBackupBytes) throw new Error("请选择不超过 8 MB 的设置备份");
      const text = await file.text();
      const local = loadPresets(localStorage);
      setPresets(local);
      setPlan(previewBackup(text, prefs, local));
    } catch (e) { setNotice(e instanceof Error ? e.message : "无法读取备份"); }
    finally { setReading(false); }
  }
  function confirm() {
    if (!plan || !presets) return;
    try {
      if (plan === "clear") {
        if (JSON.stringify(loadPresets(localStorage)) !== JSON.stringify(presets))
          throw new Error("预设已更改，请重新打开数据管理");
        localStorage.removeItem(presetKey);
        setPresets([]);
        setNotice("已清空阵容预设，当前阵容和对局档案已保留。");
      } else {
        restoreBackup(localStorage, plan, presets);
        setPresets(plan.merged);
        update(plan.prefs);
        setNotice("已恢复偏好并合并预设。载入阵容时请检查人物和模型是否可用。");
      }
    } catch (e) {
      setNotice(e instanceof DOMException ? "写入失败，请检查存储空间和权限。" : (e as Error).message);
    } finally { setPlan(null); }
  }
  const unfinished = records?.filter(r => !r.result).length;
  return <div className="system-panel">
    <h4>浏览器备份</h4>
    <p>{presets ? `${Object.keys(prefs).length} 项偏好 · ${presets.length} 套阵容预设` : "无法读取预设，请检查浏览器存储或预设格式。"}</p>
    <p>含预设名称、人物和模型 ID。对局档案、人物资料、模型连接与密钥均不导出。</p>
    <input hidden ref={fileInput} type="file" accept=".json,application/json" aria-label="设置备份文件"
      onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void preview(file); }} />
    {!plan ? <div className="system-actions">
      <button disabled={!presets || reading} onClick={download}>导出备份</button>
      <button disabled={!presets || reading} onClick={() => fileInput.current?.click()}>{reading ? "正在校验…" : "导入备份"}</button>
      <button className="system-clear" disabled={!presets?.length || reading} onClick={() => { setNotice(""); setPlan("clear"); }}>清空预设</button>
    </div> : <div className="system-confirm" role="alert">
      {plan === "clear" ? <p>永久删除此浏览器的 {presets?.length} 套预设？当前阵容和存档会保留。</p> : <>
        <p>将更改 {plan.changes} 项偏好，新增 {plan.added} 套预设，覆盖 {plan.duplicates.length} 套同名预设。其余预设保留。</p>
        {!!plan.duplicates.length && <p>同名预设　{plan.duplicates.join("、")}</p>}
        <p>默认视角为{plan.prefs.god ? "上帝视角" : "普通观战"}，离局自动暂停{plan.prefs.pauseOnExit ? "开启" : "关闭"}。导入会同步大厅参数和现场演出节奏。</p>
      </>}
      <div className="system-actions">
        <button autoFocus onClick={() => setPlan(null)}>取消</button>
        <button onClick={confirm}>{plan === "clear" ? "确认清空" : "确认导入"}</button>
      </div>
    </div>}
    {notice && <p role="status" className="pref-scope">{notice}</p>}
    <h4>本机对局档案</h4>
    <p>{records ? `共 ${records.length} 局 · ${unfinished} 局未结束` : records === null ? "暂时无法读取档案" : "正在统计档案…"}</p>
    <p>在档案中续局或回放。进入圆桌后，可按当前视角导出记录。</p>
    <div className="system-actions"><button disabled={!!plan || reading || !records} onClick={() => records && onArchive(records)}>打开本机档案</button></div>
  </div>;
}

export function AboutPanel({ saved, onRules }: { saved: boolean; onRules: () => void }) {
  const [status, setStatus] = useState("检测中…");
  const [models, setModels] = useState("—");
  const [notice, setNotice] = useState("");
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    let active = true;
    api<Config>("config").then(c => {
      if (!active) return;
      setStatus("在线");
      setModels(c.ready ? `${c.agents?.length ?? 0} 个已启用` : "暂无可用模型");
    }).catch(() => { if (active) setStatus("连接失败"); });
    return () => { active = false; };
  }, []);
  const rows = [["本机服务", status], ["模型池", models], ["浏览器偏好", saved ? "已保存" : "仅本次生效"]];
  const info = ["月下疑局 v" + version, ...rows.map(([label, value]) => label + "　" + value)].join("\n");
  async function copy() {
    try { await navigator.clipboard.writeText(info); setNotice("已复制版本和运行状态。"); setFallback(false); }
    catch { setNotice("无法自动复制，请选中下方文字复制。"); setFallback(true); }
  }
  return <div className="system-panel">
    <div className="system-cover"><strong>月下疑局</strong><span>AI 狼人杀剧场　v{version}</span></div>
    <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p>模型池显示启用数量，连接测试请前往「模型接入」。真实模型对局会将各席可见的游戏信息发给所选服务商。</p>
    <div className="system-actions">
      <button onClick={onRules}>游戏规则</button>
      <button disabled={status === "检测中…"} onClick={copy}>复制诊断信息</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {fallback && <pre>{info}</pre>}
  </div>;
}
