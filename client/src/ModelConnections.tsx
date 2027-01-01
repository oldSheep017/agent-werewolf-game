import { actionKinds, actionLabels, admissionLabels, summarizeAdmission } from "../../shared/action-admission";
import { StageSelect } from "./StageSelect";
import { useEffect, useRef, useState } from "react";
import { BRANDS, WINDOWS, DEFAULT_WINDOW } from "../../shared/agents";
import { api, type Config, type Health, type Connection } from "./api";

const windows = WINDOWS.map(n => ({value: String(n), label: n / 1024 + "K"}));
const silicon = "https://api.siliconflow.cn/v1";

export function addressOptions(config: Pick<Config, "defaultBase" | "connections">) {
  const urls = [silicon, "https://api.openai.com/v1", "http://127.0.0.1:11434/v1",
    config.defaultBase, ...config.connections.map(c => c.base)];
  return [...new Set(urls.filter(Boolean))].map(url => ({ value: url, label: url }))
    .concat({ value: "", label: "自定义地址…" });
}

export async function testQueue<T>(rows: T[], stopped: () => boolean, check: (item: T) => Promise<boolean>,
  progress: (done: number) => void) {
  const queue = [...rows];
  let done = 0, failed = 0;
  async function worker() {
    while (!stopped() && queue.length) {
      if (!await check(queue.shift()!)) failed++;
      progress(++done);
    }
  }
  await Promise.all([worker(), worker()]);
  return { done, failed, remaining: queue.length };
}

function latency(ms: number) {
  return ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(2) + " 秒";
}

function LastCheck({ health, testing }: { health?: Health; testing: boolean }) {
  if (testing) return <small className="probe-pending">正在测试…</small>;
  if (!health) return <small>尚未测试</small>;
  const date = new Date(health.checkedAt).toLocaleString("zh-CN", { hour12: false });
  return <small className={health.ok ? "probe-ok" : "pool-error"}>
    {health.ok ? "可用" : "测试失败"} · {latency(health.elapsedMs)} · {date}
    {health.error && <span>{health.error}</span>}
  </small>;
}

export function ModelConnections({ config, onChange }: { config: Config; onChange: (c: Config) => void }) {
  const [base, setBase] = useState(config.defaultBase || silicon);
  const [manual, setManual] = useState(false);
  const [contextWindow, setWindow] = useState(DEFAULT_WINDOW);
  const [modelId, setModelId] = useState("");
  const [key, setKey] = useState("");
  const [jsonMode, setJsonMode] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Connection>();
  const [removing, setRemoving] = useState("");
  const [testing, setTesting] = useState<string[]>([]);
  const [progress, setProgress] = useState("");
  const [results, setResults] = useState<Record<string, Health>>({});
  const [reuse, setReuse] = useState(false);
  const stop = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const list = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { stop.current = true; }, []);
  const canKeep = !!editing?.hasKey && base === editing.base;
  const keepKey = !key && canKeep && reuse;
  const useDefault = !key && !canKeep && config.hasDefaultKey && base.trim().replace(/\/+$/, "") === config.defaultBase;
  const choices = addressOptions(config);
  const enabled = config.connections.filter(c => c.enabled);
  function reset() { setToken(""); setError(""); setMessage(""); }
  function edit(item?: Connection) {
    reset();
    setRemoving("");
    setEditing(item);
    setBase(item?.base || config.defaultBase || silicon);
    setManual(false);
    setWindow(item?.agent.contextWindow ?? DEFAULT_WINDOW);
    setModelId(item?.agent.modelId ?? "");
    setKey("");
    setReuse(!!item?.hasKey);
    setJsonMode(item?.agent.jsonMode ?? false);
    form.current?.scrollIntoView({ block: "start" });
  }
  async function run(action: "window" | "test" | "add" | "toggle" | "remove" | "restore", body: object) {
    if (busy) return;
    setBusy(action);
    setProgress("");
    setError("");
    setMessage("");
    try {
      if (action === "test") {
        setToken("");
        const result = await api<{ token: string; health: Health }>("models/test", body);
        setToken(result.token);
        setMessage("测试通过 · " + latency(result.health.elapsedMs) + "。请在 5 分钟内" + (editing ? "保存修改。" : "加入模型池。"));
      } else {
        const updated = await api<Config>("models/" + action, body);
        onChange(updated);
        setRemoving("");
        if (action === "add") {
          edit();
          setMessage(editing ? "修改已保存，已入席玩家沿用原连接。" : "已加入模型池，新对局立即生效。");
        } else if (action === "remove") {
          setMessage("已从模型池移除。");
        } else if (action === "restore") {
          setMessage("已恢复默认模型，请测试后启用。");
        } else if (action === "window") setMessage("上下文窗口已保存，新对局生效。");
        else setMessage("已更新下局名单，当前对局保持原分配。");
      }
    } catch (e) {
      setError((e as Error).message);
      if (action === "add") setToken("");
    } finally { setBusy(""); }
  }
  async function probe(rows: Connection[]) {
    if (busy || !rows.length) return;
    if (!window.confirm(rows.length===1?"将发送真实模型测试请求，可能产生费用。确认测试该连接？":`将测试 ${rows.length} 个已启用连接，最多发出 ${rows.length} 次请求，可能产生费用。确认批量测试？`)) return;
    setBusy("probe");
    setRemoving("");
    setError("");
    setMessage("");
    stop.current = false;
    setProgress("正在测试 0 / " + rows.length);
    try {
      const summary = await testQueue(rows, () => stop.current, async ({ agent }) => {
        setTesting(prev => [...prev, agent.id]);
        try {
          const health = await api<Health>("models/probe", { id: agent.id });
          setResults(prev => ({ ...prev, [agent.id]: health }));
          return health.ok;
        } catch (e) {
          setError(agent.label + " · " + (e as Error).message);
          return false;
        } finally {
          setTesting(prev => prev.filter(id => id !== agent.id));
        }
      }, done => setProgress("正在测试 " + done + " / " + rows.length));
      const { done, failed, remaining } = summary;
      setProgress((remaining ? "已停止" : "测试完成") + " · " + (done - failed) + " 可用 · " + failed + " 失败" +
        (remaining ? " · " + remaining + " 未测试" : ""));
      onChange(await api<Config>("config"));
      setResults({});
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  }
  return (
    <section className="connections" aria-label="模型接入">
      <span className="pool-kicker">月下疑局　/　剧场设置</span>
      <h2>模型接入</h2>
      <div className="pool-topline">
        <strong>{editing ? "编辑 · " + editing.agent.label : "新增连接"}</strong>
        {editing ? <button disabled={!!busy} onClick={() => edit()}>取消编辑</button>
          : <button onClick={() => list.current?.scrollIntoView({ block: "start" })}>管理模型池 · {config.connections.length} ↓</button>}
      </div>
      <form ref={form} onChange={reset} onSubmit={e => {
        e.preventDefault();
        if (busy || !window.confirm("将向该模型发送一次真实测试请求，可能产生费用。确认测试？")) return;
        void run("test", { base, modelId, contextWindow, key, jsonMode, useDefault, keepKey, editId: editing?.agent.id });
      }}>
        <fieldset disabled={!!busy}>
          <div className="connection-address">API 地址
            <StageSelect label="API 地址" disabled={!!busy} value={manual ? "" : base}
              options={choices} onChange={value => {
                reset();
                setKey("");
                setManual(!value);
                setBase(value);
              }} />
          </div>
          {manual && <label>自定义 API 地址
            <input required type="url" value={base} onChange={e => { setKey(""); setBase(e.target.value); }}
              placeholder="https://example.com/v1" spellCheck={false} />
          </label>}
          <label>模型 ID
            <input required maxLength={200} value={modelId} onChange={e => setModelId(e.target.value)}
              placeholder="服务商提供的完整模型 ID" autoComplete="off" spellCheck={false} />
          </label>
          <div>上下文窗口
            <StageSelect label="上下文窗口" value={String(contextWindow)} options={windows}
              disabled={!!busy} onChange={v => { reset(); setWindow(Number(v)); }} />
            <small>按服务商支持的容量选择，默认按 32K 估算，包含输入和输出。</small>
          </div>
          <label>API Key
            <input type="password" autoComplete="new-password" value={key} onChange={e => setKey(e.target.value)}
              placeholder={keepKey ? "留空沿用已保存密钥，输入新密钥可替换" : useDefault ? "使用该地址的本机默认密钥" : "无鉴权的本机服务可留空"} />
          </label>
          {canKeep && !key && <label className="pool-check">
            <input type="checkbox" checked={reuse} onChange={e => setReuse(e.target.checked)} />沿用原密钥
          </label>}
          <label className="pool-check"><input type="checkbox" checked={jsonMode} onChange={e => setJsonMode(e.target.checked)} />
            强制 JSON 模式（接口需支持）</label>
          {editing && <p>修改后旧连接仅为当前对局保留到本机服务重启。更换 API 地址后，原密钥不会转发。</p>}
          <p>测试会发送一次模拟发言，可能产生费用。加入后，填写的密钥以明文保存在本机服务端，不写入对局。</p>
          <div className="pool-actions">
            <button type="submit">{busy === "test" ? "正在测试…" : "测试连接"}</button>
            <button type="button" disabled={!token} onClick={() => void run("add", { token })}>
              {busy === "add" ? "保存中…" : editing ? "保存修改" : "加入模型池"}
            </button>
          </div>
        </fieldset>
      </form>
      <div role="status" className={error ? "pool-error" : "pool-feedback"}>{error || message}</div>
      <h3 ref={list}>模型池 <small>{enabled.length} / {config.connections.length} 已启用</small></h3>
      <p>启停和修改只影响新局。连接测试检查模拟发言。展开行动协议可查看每项的正式准入结果。</p>
      {!config.connections.length && <p>还没有模型，先测试上方的连接。</p>}
      {!!config.connections.length && <>
        <div className="pool-tools">
          <button disabled={!!busy || !enabled.length} onClick={() => void probe(enabled)}>批量测试已启用 · {enabled.length}</button>
          {busy === "probe" && <button onClick={() => { stop.current = true; setProgress("正在等待已发出的请求完成…"); }}>停止后续测试</button>}
        </div>
        <p>批量测试最多发出 {enabled.length} 次请求，同时最多 2 个，可能产生费用。</p>
        {progress && <p role="status" className="pool-feedback">{progress}</p>}
      </>}
      {config.connections.map(item => {
        const { agent, base: url, enabled } = item;
        const matrix = item.actionAdmissions ?? (item.admission ? {vote:item.admission} : {});
        const {tested, blocked, status} = summarizeAdmission(matrix);
        return <div key={agent.id} className="pool-row">
          <img width="28" height="28" src={`/icons/brands/${BRANDS[agent.brand].icon}.svg`} alt="" />
          <div>
            <b>{agent.label}</b>{item.builtin && <span className="pool-source">内置</span>}
            <small>{agent.modelId} · {url}</small>
            <div style={{display:"flex", alignItems:"center", gap:8, marginTop:6}}>
              <small>上下文</small>
              <div style={{width:100}}><StageSelect label={agent.label + " 上下文窗口"}
                value={String(agent.contextWindow ?? DEFAULT_WINDOW)} options={windows}
                disabled={!!busy || editing?.agent.id === agent.id}
                onChange={v => void run("window", {id:agent.id, contextWindow:Number(v)})} /></div>
            </div>
            <details className="action-admission">
              <summary className={blocked.length ? "pool-error" : ""}>
                行动协议 · 已验证 {tested}/{actionKinds.length}
                {blocked.length ? " · 拒绝准入（" + blocked.map(k => actionLabels[k]).join("、") + "）"
                  : status ? " · " + admissionLabels[status] : ""}
              </summary>
              <div>{actionKinds.map(kind => {
                const tier = matrix[kind];
                return <small key={kind} className={tier === "blocked" ? "pool-error" :
                  tier === "compatible" ? "probe-pending" : tier === "strict" ? "probe-ok" : undefined}>
                  {actionLabels[kind]}协议 · {tier ? admissionLabels[tier] : "未验证"}
                </small>;
              })}</div>
            </details>
            <LastCheck health={results[agent.id] ?? item.health} testing={testing.includes(agent.id)} />
          </div>
          <button type="button" role="switch" aria-label={agent.label} aria-checked={enabled}
            disabled={!!busy || blocked.length > 0} onClick={() => void run("toggle", { id: agent.id, enabled: !enabled })}>
            {enabled ? "已启用" : "已停用"}
          </button>
          {removing === agent.id ? <div className="pool-confirm">
            <p>从模型池移除「{agent.label}」？{item.builtin ? "内置配置可恢复。" : "本机保存的连接将删除。"}已入席玩家及本局复盘仍可使用原连接，重启服务后失效。</p>
            <button disabled={!!busy} onClick={() => setRemoving("")}>取消</button>
            <button disabled={!!busy} className="pool-danger" onClick={() => void run("remove", { id: agent.id })}>确认删除</button>
          </div> : <div className="pool-commands">
            <button disabled={!!busy} onClick={() => void probe([item])}>测试连接</button>
            <button disabled={!!busy || !!editing} onClick={() => edit(item)}>编辑</button>
            <button disabled={!!busy || !!editing} onClick={() => setRemoving(agent.id)}>删除</button>
          </div>}
        </div>;
      })}
      {!!config.removedDefaults?.length && <details className="pool-defaults">
        <summary>已移除的内置模型 · {config.removedDefaults.length}</summary>
        {config.removedDefaults.map(a => <div key={a.id}>
          <span>{a.label}</span>
          <button disabled={!!busy || config.connections.some(c => c.agent.modelId === a.modelId)}
            onClick={() => void run("restore", { id: a.id })}>恢复默认</button>
        </div>)}
        <p>若同一模型 ID 已存在，请先移除对应连接。恢复后默认停用。</p>
      </details>}
    </section>
  );
}
