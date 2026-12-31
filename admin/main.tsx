import type { QualitySnapshot } from "../shared/model-quality";
import { QualityBoard } from "./ModelQuality";
import { Competition } from "./Competition";
import {awarenessRules} from "../shared/awareness";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {voiceUsage,voiceEstimate} from "../shared/observatory";
import type { Snapshot, Match, Metrics } from "../shared/observatory";
import "./style.css";
import "./model-quality.css";

const tabs = ["全局概览", "对局档案", "模型分析", "人物分析", "语音合成", "AI 认知异常监控", "AI 博弈能力", "模型质量"];
const navOrder = [0,1,2,7,3,4,5,6];
const icons = [
  "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "M4 5h16v16H4z M8 10h8 M8 14h8 M8 18h4 M8 3v4 M16 3v4",
  "M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10",
  "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 1 1 16 0",
  "M2 10v4 M7 5v14 M12 2v20 M17 7v10 M22 10v4",
  "M12 3L2 21H22Z M12 9v5 M12 17v1",
  "M8 21h8 M12 21v-6 M6 3h12v6a6 6 0 0 1-12 0z M6 5H2q0 7 5 7 M18 5h4q0 7-5 7",
  "M12 2l9 4v6q-1 7-9 10-8-3-9-10V6z M6 12h3l2-4 3 8 2-4h2",
  "M20 9A8 8 0 1 0 20 15 M20 3v6h-6",
];
function Icon({ i }: { i: number }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden
    >
      <path d={icons[i]} />
    </svg>
  );
}
const fmt = (n: number) => n.toLocaleString("zh-CN");
const rate = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(1) + "%" : "—";
const day = (s: string) =>
  new Date(Date.parse(s) + 8 * 3600000).toISOString().slice(0, 10);
const sum = <T,>(arr: T[], fn: (v: T) => number) =>
  arr.reduce((a, v) => a + fn(v), 0);
function group<T>(rows: T[], key: (v: T) => string) {
  const m = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(row);
  }
  return [...m];
}
const result = (g: Match) =>
  g.result
    ? { good: "好人胜", wolves: "狼人胜", draw: "平局", aborted: "已中止" }[
        g.result
      ]
    : "未完结";
const modeName = (g: Match) => (g.mode === "demo" ? "演示局" : "真实模型");
function totals(list: Metrics[]) {
  const calls = sum(list, (m) => m.calls),
    missing = sum(list, (m) => m.unknownUsage);
  const input = sum(list, (m) => m.inputTokens),
    output = sum(list, (m) => m.outputTokens);
  return {
    calls,
    missing,
    input,
    output,
    tokens:
      calls && missing >= calls && !input && !output
        ? "—"
        : fmt(input + output),
    failed: sum(list, (m) => m.failures),
    time: calls
      ? (sum(list, (m) => m.elapsedMs) / calls / 1000).toFixed(2) + " s"
      : "—",
  };
}
function Table({ cols, rows }: { cols: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>暂无符合条件的记录</p>}
    </div>
  );
}
function Stats({ items }: { items: (string | number)[][] }) {
  return (
    <div className="stats">
      {items.map(([name, v, hint]) => (
        <section key={name}>
          <small>{name}</small>
          <strong>{v}</strong>
          <small>{hint}</small>
        </section>
      ))}
    </div>
  );
}
function Charts({ games }: { games: Match[] }) {
  const [metric, setMetric] = useState("对局数");
  const dates = group(games, (g) => day(g.created)).reverse();
  const rows = dates.map(([date, gs]) => ({
    date,
    n: metric === "对局数" ? gs.length : sum(gs, (g) => g.speeches),
  }));
  const max = Math.max(1, ...rows.map((r) => r.n));
  const good = games.filter((g) => g.result === "good").length,
    wolves = games.filter((g) => g.result === "wolves").length;
  const draw = games.filter((g) => g.result === "draw").length,
    total = good + wolves + draw;
  return (
    <div className="charts">
      <section>
        <header>
          <h2>活跃日趋势</h2>
          <select
            aria-label="趋势指标"
            value={metric}
            onChange={(e) => setMetric(e.target.value)}
          >
            <option>对局数</option>
            <option>发言数</option>
          </select>
        </header>
        <div className="bars">
          {rows.map(({ date, n }) => (
            <div key={date} title={date + " · " + metric + " " + n}>
              <i style={{ height: (72 * n) / max + "%" }}>
                <b>{n}</b>
              </i>
              <small>{date.slice(5).replace("-", "/")}</small>
            </div>
          ))}
          {!rows.length && <p>暂无对局</p>}
        </div>
      </section>
      <section>
        <h2>结局分布</h2>
        <div className="ringbox">
          <div
            className="ring"
            style={{
              background: total
                ? "conic-gradient(#66cebe 0 " +
                  (good / total) * 100 +
                  "%,#ef8a82 0 " +
                  ((good + wolves) / total) * 100 +
                  "%,#ecca88 0)"
                : "#334152",
            }}
          >
            <div>
              <strong>{total}</strong>
              <small>已结算</small>
            </div>
          </div>
          <div className="legend">
            {["好人胜", "狼人胜", "平局"].map((x, i) => (
              <div key={x}>
                <span>{x}</span>
                <b>{[good, wolves, draw][i]}</b>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
function Dashboard({ data, tab }: { data: Snapshot; tab: number }) {
  const [days, setDays] = useState("0"),
    [mode, setMode] = useState(""),
    [size, setSize] = useState(""),
    [query, setQuery] = useState(""),
    [model, setModel] = useState(""),
    [status, setStatus] = useState("");
  const from =
    days === "0"
      ? ""
      : day(
          new Date(
            Date.parse(data.updated) - (Number(days) - 1) * 86400000
          ).toISOString()
        );
  const games = data.games.filter(
    (g) =>
      day(g.created) >= from &&
      (!size ||
        (size === "王"
          ? g.board === "wolfKing"
          : String(g.size) === size && g.board !== "wolfKing")) &&
      (!mode || g.mode === mode)
  );
  const real = games.filter((g) => g.mode === "model"),
    usage = totals(real.flatMap((g) => (g.usage ? [g.usage] : [])));
  const priced = real.filter((g) => g.cost !== null),
    done = games.filter((g) =>
      ["wolves", "good", "draw"].includes(g.result ?? "")
    ).length;
  const seats = games.flatMap((g) => g.cast);
  const models = group(
    real.flatMap((g) => g.models),
    (m) => m.id
  )
    .map(([id, ms]) => {
      const eligible = seats.filter((p) => p.model === id && p.won !== null);
      return {
        id,
        n: ms.length,
        wins: eligible.filter((p) => p.won).length,
        played: eligible.length,
        hits: sum(eligible, (p) => p.hits),
        votes: sum(eligible, (p) => p.votes),
        ...totals(ms.map((m) => m.usage)),
      };
    })
    .sort((a, b) => b.calls - a.calls);
  const cast = group(
    seats.filter((p) => p.id && (!model || p.model === model)),
    (p) => p.id!
  )
    .map(([id, ps]) => {
      const finished = ps.filter((p) => p.won !== null);
      return {
        id,
        person: ps[0],
        n: ps.length,
        hits: sum(ps, (p) => p.hits),
        votes: sum(ps, (p) => p.votes),
        wins: finished.filter((p) => p.won).length,
        total: finished.length,
        speeches: sum(ps, (p) => p.speeches),
        chars: sum(ps, (p) => p.chars),
        mood:
          group(
            ps.flatMap((p) => p.mood),
            (m) => m
          ).sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? "—",
      };
    })
    .sort((a, b) => b.n - a.n);
  const voices = data.voices.filter((v) => v.day >= from);
  const usageVoice=voiceUsage(voices);
  const [price,setPrice]=useState(()=>{
    try {return localStorage.getItem("moon.voicePrice")??"";} catch {return "";}
  });
  const estimated=voiceEstimate(usageVoice.chars,price);
  const made = voices.filter((v) => v.outcome === "合成");
  const recent =
    tab === 0
      ? games.slice(0, 6)
      : games.filter(
          (g) =>
            g.id.includes(query.trim().toLowerCase()) &&
            (!status || result(g) === status)
        );
  return (
    <>
      <div className="filters">
        <select
          aria-label="日期范围"
          value={days}
          onChange={(e) => {
            setDays(e.target.value);
            setModel("");
          }}
        >
          <option value="0">全部时间</option>
          <option value="1">今天</option>
          <option value="7">近 7 天</option>
          <option value="30">近 30 天</option>
          <option value="90">近 90 天</option>
        </select>
        {tab !== 4 && (
          <>
            {tab !== 2 && tab !== 6 && (
              <select
                aria-label="对局模式"
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value);
                  setModel("");
                }}
              >
                <option value="">全部模式</option>
                <option value="model">真实模型</option>
                {tab !== 2 && <option value="demo">演示局</option>}
              </select>
            )}
            <select
              aria-label="板型"
              value={size}
              onChange={(e) => {
                setSize(e.target.value);
                setModel("");
              }}
            >
              <option value="">全部板型</option>
              {[6, 9, 12].map((n) => (
                <option key={n} value={n}>
                  {n} 人标准
                </option>
              ))}
              <option value="王">白狼王</option>
            </select>
          </>
        )}
        {tab === 1 && (
          <>
            <select
              aria-label="结局"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {["", "好人胜", "狼人胜", "平局", "未完结", "已中止"].map((x) => (
                <option key={x} value={x}>
                  {x || "全部结局"}
                </option>
              ))}
            </select>
            <input
              aria-label="搜索局号"
              placeholder="搜索局号"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </>
        )}
        {tab === 3 && (
          <select
            aria-label="驱动模型"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="">全部驱动模型</option>
            {[
              ...new Set(
                seats.flatMap((p) => (p.id && p.model ? [p.model] : []))
              ),
            ].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        )}
        <small>{tab === 4 ? "按调用日期" : "按开局日期"} · 北京时间</small>
      </div>
      {tab === 0 && (
        <>
          <Stats
            items={[
              [
                "累计对局",
                fmt(games.length),
                "结算率 " + rate(done, games.length),
              ],
              [
                "公开发言",
                fmt(sum(games, (g) => g.speeches)),
                fmt(sum(games, (g) => g.chars)) + " 字符 · 含遗言",
              ],
              [
                "已知 Token",
                usage.tokens,
                fmt(usage.calls) + " 次请求 · " + usage.missing + " 次用量不全",
              ],
              [
                "模型费用估算",
                priced.length
                  ? "¥" + sum(priced, (g) => g.cost!).toFixed(3)
                  : "—",
                "可估算 " +
                  priced.length +
                  " / " +
                  real.length +
                  " 局 · 非账单",
              ],
            ]}
          />
          <Charts games={games} />
        </>
      )}
      {tab < 2 && (
        <section>
          <header>
            <h2>{tab ? "对局明细" : "最近对局"}</h2>
            <small>
              {tab
                ? recent.length + " 条"
                : "真实模型 " +
                  real.length +
                  " 局 · 演示 " +
                  (games.length - real.length) +
                  " 局"}
            </small>
          </header>
          <Table
            cols={[
              "局号",
              "开局时间",
              "模式",
              "板型",
              "轮次",
              "发言",
              "已知 Token",
              "结局",
            ]}
            rows={recent.map((g) => [
              <span title={g.id}>{g.id.slice(0, 8).toUpperCase()}</span>,
              day(g.created) +
                " " +
                new Date(g.created).toLocaleTimeString("zh-CN", {
                  timeZone: "Asia/Shanghai",
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              modeName(g),
              g.board === "wolfKing" ? "白狼王" : g.size + " 人",
              g.round,
              g.speeches,
              g.usage ? totals([g.usage]).tokens : "—",
              <span className={g.result || ""}>{result(g)}</span>,
            ])}
          />
        </section>
      )}
      {tab === 2 && (
        <>
          <Stats
            items={[
              ["模型请求", fmt(usage.calls), "含重试"],
              ["平均响应", usage.time, "含失败请求"],
              [
                "失败率",
                rate(usage.failed, usage.calls),
                usage.failed + " 次失败",
              ],
              ["已知 Token", usage.tokens, usage.missing + " 次用量不全"],
            ]}
          />
          <section>
            <h2>模型调用表现</h2>
            <p>
              仅统计真实模型。{real.filter((g) => g.models.length).length} /{" "}
              {real.length}{" "}
              局含分模型记录，缺失部分仅计入上方汇总。胜率按有胜负且模型明确的席位计算，同一模型可占多个席位。
            </p>
            <Table
              cols={[
                "模型 ID",
                "对局",
                "胜场 / 席位",
                "胜率",
                "好人投狼率",
                "请求",
                "失败率",
                "平均耗时",
                "已知输入",
                "已知输出",
                "用量不全",
              ]}
              rows={models.map((m) => [
                m.id,
                m.n,
                m.wins + " / " + m.played,
                rate(m.wins, m.played),
                rate(m.hits, m.votes),
                m.calls,
                rate(m.failed, m.calls),
                m.time,
                m.tokens === "—" ? "—" : fmt(m.input),
                m.tokens === "—" ? "—" : fmt(m.output),
                m.missing,
              ])}
            />
          </section>
        </>
      )}
      {tab === 3 && (
        <section>
          <h2>人物表现</h2>
          <p>
            {games.filter((g) => g.cast.some((p) => p.id)).length} /{" "}
            {games.length}{" "}
            局含人物编号。胜率仅计有胜负的对局，情绪来自已分胜负的独白记录。换过模型的席位不归入单一模型。
          </p>
          <Table
            cols={[
              "人物",
              "出场",
              "胜场 / 有胜负",
              "胜率",
              "好人投狼率",
              "公开发言",
              "发言字符",
              "常见情绪",
            ]}
            rows={cast.map((c) => [
              <span className="person">
                {c.person.portrait && (
                  <img src={"/cast/" + c.person.portrait + "-idle.webp"} />
                )}
                {c.person.name}
              </span>,
              c.n,
              c.wins + " / " + c.total,
              rate(c.wins, c.total),
              rate(c.hits, c.votes),
              c.speeches,
              fmt(c.chars),
              c.mood,
            ])}
          />
        </section>
      )}
      {(tab === 2 || tab === 3) && (
        <p>
          好人投狼率仅统计有胜负对局中，好人投向狼人阵营的票数占有效放逐票的比例，含重投，不含弃票和警长票。缺少样本显示为
          —。
        </p>
      )}
      {tab === 6 && <Competition levels={data.levels} rows={data.battles} from={from} size={size} />}
      {tab === 5 && <Awareness games={games}/>}
      {tab === 4 && (
        <>
          <Stats
            items={[
              ["语音请求",fmt(usageVoice.total),"合成成功 "+fmt(usageVoice.generated)+" 次"],
              ["合成时长",sum(made,v=>v.seconds).toFixed(1)+" s",fmt(usageVoice.chars)+" 个新合成字符"],
              ["缓存命中率",rate(usageVoice.hits,usageVoice.total),fmt(usageVoice.hits)+" 次命中 · 含回放"],
              ["估算费用",estimated===null?"未设单价":"¥"+estimated.toFixed(4),"仅新合成 · 不含优惠"],
            ]}
          />
          <section>
            <h2>语音用量与估算</h2>
            <div className="filters">
              <label>每万输入字符折合单价（元） <input type="number" step="any" min="0" placeholder="按账单折算" value={price}
                onChange={e=>{setPrice(e.target.value);
                  try {localStorage.setItem("moon.voicePrice",e.target.value);} catch { /* Session only. */ }}} /></label>
            </div>
            <p>按输入文本长度和本机填写的平均单价估算。汉字、标点各算一个字符，供应商计费单位可能不同。实际扣款以账单为准。</p>
            <p>缓存复用 {fmt(usageVoice.savedChars)} 个字符，回放未命中 {fmt(usageVoice.misses)} 次，处理失败 {fmt(usageVoice.failed)} 次。命中率以全部记录为分母。</p>
          </section>
          <section>
            <h2>配音记录</h2>
            <p>
              从剧场加载采集功能后开始记录。历史音频无法推算调用次数或实际扣款。并发复用只计一次。
            </p>
            <Table
              cols={[
                "日期",
                "来源",
                "人物编号",
                "音色",
                "语音模型",
                "状态",
                "次数",
                "字符",
                "总时长",
                "平均耗时",
              ]}
              rows={voices.map((v) => [
                v.day,
                v.source,
                v.persona,
                v.voice,
                v.model,
                v.outcome,
                v.count,
                fmt(v.chars),
                v.seconds.toFixed(1) + " s",
                Math.round(v.elapsed / v.count) + " ms",
              ])}
            />
          </section>
        </>
      )}
    </>
  );
}

function Awareness({games}:{games:Match[]}) {
  const [rule,setRule]=useState("");
  const [state,setState]=useState("");
  const [model,setModel]=useState("");
  const [query,setQuery]=useState("");
  const rows=games.flatMap(g=>(g.awareness??[]).map(r=>({...r,id:g.id})));
  const corrected=rows.filter(r=>r.status==="已纠正").length;
  const blocked=rows.filter(r=>r.status==="已拦截").length;
  const visible=rows.filter(r=>(!rule || r.rule===rule) && (!state || r.status===state)
    && (!model || r.model===model) && r.id.includes(query.trim().toLowerCase()));
  const byModel=group(visible,r=>r.model);
  return <>
    <Stats items={[
      ["已检查记录",fmt(sum(games,g=>g.inspected??0)),"仅已结算局 · 含重试"],
      ["拦截次数",fmt(blocked+corrected),blocked+" 次尚未通过"],
      ["后续通过",fmt(corrected),"纠正率 "+rate(corrected,blocked+corrected)],
      ["待核查",fmt(rows.length-blocked-corrected),"含历史回查 · 不计入拦截"],
    ]}/>
    <section>
      <header><h2>认知异常明细</h2><small>匹配 {visible.length} 条</small></header>
      <p>同一座位、同一行动被拦截后重试通过，记为已纠正。每次请求只记首个命中项。历史回查依赖存档完整度，待核查项可能是反问、引用或策略性发言。</p>
      <div className="filters">
        <select aria-label="异常类别" value={rule} onChange={e=>setRule(e.target.value)}>
          <option value="">全部规范</option>
          {Object.entries(awarenessRules).sort().map(([id,title])=>
            <option value={id} key={id}>{id} · {title}（{rows.filter(r=>r.rule===id).length}）</option>)}
        </select>
        <select aria-label="处理状态" value={state} onChange={e=>setState(e.target.value)}>
          <option value="">全部状态</option>
          {["已拦截","已纠正","待核查"].map(v=><option key={v}>{v}</option>)}
        </select>
        <select aria-label="异常模型" value={model} onChange={e=>setModel(e.target.value)}>
          <option value="">全部模型</option>
          {[...new Set(rows.map(r=>r.model))].map(v=><option key={v}>{v}</option>)}
        </select>
        <input aria-label="搜索局号" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索局号"/>
      </div>
      <Table cols={["局号","轮次","座位","行动前事件数","模型","规范与核查依据","状态"]}
        rows={visible.map(r=>[<span title={r.id}>{r.id.slice(0,8).toUpperCase()}</span>,r.round,
          r.seat.replace(/^p/,"")+" 号",r.at,r.model,r.rule+" · "+awarenessRules[r.rule],
          <span className="awareness-state" data-state={r.status}>{r.status}</span>])}/>
    </section>
    <div className="charts awareness-totals">
      <section><h2>按模型统计</h2>
        <Table cols={["模型","拦截次数","后续通过","纠正率","待核查"]} rows={byModel.map(([name,items])=>{
          const n=items.filter(r=>r.status!=="待核查").length;
          const ok=items.filter(r=>r.status==="已纠正").length;
          return [name,n,ok,rate(ok,n),items.length-n];
        })}/>
      </section>
      <section><h2>按规范统计</h2>
        <Table cols={["异常类别","次数"]} rows={group(visible,r=>r.rule).sort((a,b)=>b[1].length-a[1].length)
          .map(([id,items])=>[id+" · "+awarenessRules[items[0].rule],items.length])}/>
      </section>
    </div>
  </>;
}

function App() {
  const [tab, setTab] = useState(0),
    [data, setData] = useState<Snapshot>(),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  const [quality,setQuality] = useState<QualitySnapshot>();
  const isQuality = tab === 7;
  const current = isQuality ? quality : data;
  const [refresh,setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setBusy(true);
    setError(false);
    async function load() {
      try {
        const res = isQuality
          ? await fetch("/api/model-quality",{headers:{"x-moon-quality":"local"},signal})
          : await fetch("/api/overview",{signal});
        if (!res.ok) throw Error();
        const result = await res.json();
        if (!signal.aborted) (isQuality ? setQuality : setData)(result);
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [isQuality,refresh]);
  return (
    <div className="shell">
      <aside>
        <div className="logo">
          <img src="/favicon.png" />
          <div>
            月下疑局<small>OBSERVATORY</small>
          </div>
        </div>
        <nav>
          {navOrder.map(i => (
            <button key={i} aria-pressed={i === tab} onClick={() => setTab(i)}>
              <Icon i={i} />
              {tabs[i]}
            </button>
          ))}
        </nav>
        <footer>●　仅本机访问</footer>
      </aside>
      <main>
        <header>
          <div>
            <label>观测台　 /　 {String(navOrder.indexOf(tab) + 1).padStart(2, "0")}</label>
            <h1>{tabs[tab]}</h1>
          </div>
          <div className="refresh">
            <small>
              {current &&
                "更新于 " +
                  new Date(current.updated).toLocaleTimeString("zh-CN", {
                    timeZone: "Asia/Shanghai",
                  })}
            </small>
            <button disabled={busy} onClick={()=>setRefresh(v=>v+1)}>
              <Icon i={8} />
              {busy ? "同步中" : "刷新"}
            </button>
          </div>
        </header>
        {error && (
          <p role="alert">
            同步失败，请检查本机服务。{current && "当前保留上次结果。"}
          </p>
        )}
        {!isQuality && !!data?.skipped && <p>已跳过 {data.skipped} 份无法读取的存档。</p>}
        {isQuality && quality ? <QualityBoard data={quality}/> : !isQuality && data ? (
          <Dashboard key={tab} data={data} tab={tab} />
        ) : (
          !error && <p>正在读取本机存档…</p>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
