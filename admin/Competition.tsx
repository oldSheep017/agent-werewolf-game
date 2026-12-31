import { focusNames, type ModelLevel } from "../shared/model-level";
import React, { useEffect, useRef, useState } from "react";
import { ROLE_NAMES, type Role } from "../shared/boards";
import {
  rankBattles,
  scenarios,
  type BattleSeat,
  type Dimension,
  type Experiment,
  type Scenario,
  type Trial,
} from "../shared/competition";

const rate = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(1) + "%" : "—";
const fraction = (n: number, d: number) =>
  d ? (
    <>
      {rate(n, d)}{" "}
      <small>
        {n}/{d}
      </small>
    </>
  ) : (
    "—"
  );
const dimensions = { model: "模型", role: "身份", board: "板型" };
const camps = { good: "好人", wolves: "狼人" };
const winRate = (t: Trial) => rate(t.wins, t.wins + t.losses);

function Simulator() {
  const [scenario, setScenario] = useState<Scenario>("6");
  const [camp, setCamp] = useState<Experiment["camp"]>("good");
  const [pairs, setPairs] = useState("10");
  const [seed, setSeed] = useState("123");
  const [result, setResult] = useState<Experiment>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function run(event: React.FormEvent) {
    event.preventDefault();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const query = new URLSearchParams({ scenario, camp, pairs, seed });
      const res = await fetch("/api/experiment?" + query, {
        headers: { "X-Moon-Experiment": "local" },
        signal: controller.signal,
      });
      if (!res.ok)
        throw Error(
          res.status === 409
            ? "另一个模拟正在运行，请稍后重试。"
            : "模拟未完成，请检查参数或观测台服务。",
        );
      setResult(await res.json());
    } catch (e) {
      setError(
        controller.signal.aborted
          ? "已取消本次模拟。"
          : e instanceof Error
            ? e.message
            : "模拟失败。",
      );
    } finally {
      setBusy(false);
      request.current = null;
    }
  }
  return (
    <section className="simulation">
      <div className="battle-head">
        <h2>离线策略对照</h2>
        <small>本机运行 · 不调用模型 · 不计入排行榜</small>
      </div>
      <p>
        每组用相同的座次、身份和起始顺序打两局，仅调整指定阵营的演示机器人策略。
        {camp === "good"
          ? "好人侧测试首夜救人、争议席查验、守护和交叉验证。"
          : "狼队侧测试优先袭击自称预言家的席位，以及接近胜利时集中投票。"}
        结果仅用于检查规则效果。
      </p>
      <form onSubmit={run}>
        <fieldset disabled={busy}>
          <label>
            模拟板型
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value as Scenario)}
            >
              {Object.entries(scenarios).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            调整阵营
            <select
              value={camp}
              onChange={(e) => setCamp(e.target.value as Experiment["camp"])}
            >
              {Object.entries(camps).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            配对组数
            <select value={pairs} onChange={(e) => setPairs(e.target.value)}>
              {[5, 10, 20, 30].map((n) => (
                <option key={n} value={n}>
                  {n} 组
                </option>
              ))}
            </select>
          </label>
          <label>
            起始种子
            <input
              required
              type="number"
              min="1"
              max="999999"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
            />
          </label>
        </fieldset>
        {busy ? (
          <button type="button" onClick={() => request.current?.abort()}>
            取消模拟
          </button>
        ) : (
          <button className="run" type="submit">
            开始模拟 · {Number(pairs) * 2} 局
          </button>
        )}
      </form>
      <div role="status">
        {busy && <p>正在模拟 {pairs} 组对局…</p>}
        {error && <p>{error}</p>}
        {result && (
          <>
            <p>
              本次结果　{scenarios[result.scenario]} · {camps[result.camp]}侧 ·{" "}
              {result.pairs} 组 · 种子 {result.seed}　调整组共改动{" "}
              {result.variant.changes} 次行动。
            </p>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>策略</th>
                    <th>{camps[result.camp]}胜率</th>
                    <th>胜 / 负</th>
                    <th>平局 / 中止</th>
                    <th>好人投狼率</th>
                    <th>平均轮数</th>
                  </tr>
                </thead>
                <tbody>
                  {[result.baseline, result.variant].map((t, i) => (
                    <tr key={i}>
                      <td>{i ? "调整组" : "基准组"}</td>
                      <td>{winRate(t)}</td>
                      <td>
                        {t.wins} / {t.losses}
                      </td>
                      <td>
                        {t.draws} / {t.aborted}
                      </td>
                      <td>{fraction(t.hits, t.votes)}</td>
                      <td>{(t.rounds / result.pairs).toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              胜率仅统计分出胜负的局。相同版本和参数可重复实验，少量对局不足以证明真实模型的水平变化。
            </p>
          </>
        )}
      </div>
    </section>
  );
}

export function Competition({
  levels = [],
  rows,
  from,
  size,
}: {
  levels?: ModelLevel[];
  rows: BattleSeat[];
  from: string;
  size: string;
}) {
  const [dimension, setDimension] = useState<Dimension>("model");
  const [role, setRole] = useState("");
  const [model, setModel] = useState("");
  const [version, setVersion] = useState("");
  const [min, setMin] = useState("1");
  const selectedBoard =
    scenarios[(size === "王" ? "wolfKing" : size) as Scenario];
  const samples = rows.filter(
    (s) =>
      (!version || s.version === version) &&
      s.day >= from &&
      (!size || s.board === selectedBoard) &&
      (!role || s.role === role) &&
      (!model || s.model === model),
  );
  const ranks = rankBattles(samples, dimension).filter(
    (r) => r.seats >= Number(min),
  );
  const models = [...new Set(rows.map((s) => s.model))].sort();
  return (
    <div className="competition">
      <section>
        <div className="battle-head">
          <h2>真实模型表现</h2>
          <small>
            已决胜负 · {samples.length} 席 ·{" "}
            {new Set(samples.map((s) => s.model)).size} 个模型
          </small>
        </div>
        <div className="filters">
          <div className="rank-tabs">
            {(Object.keys(dimensions) as Dimension[]).map((key) => (
              <button
                key={key}
                aria-pressed={dimension === key}
                onClick={() => setDimension(key)}
              >
                {dimensions[key]}榜
              </button>
            ))}
          </div>
          <select
            aria-label="筛选模型"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="">全部模型</option>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <select
            aria-label="筛选身份"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="">全部身份</option>
            {Object.entries(ROLE_NAMES).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label="策略版本"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
          >
            <option value="">全部策略版本</option>
            <option>P0.1.4</option>
            <option>P0.1.3</option>
            <option>P0.1.2</option>
            <option>P0.1.1</option>
            <option>P1.4-R3</option>
            <option>P1.4</option>
            <option>P1.3</option>
            <option>P1.2</option>
            <option>P1.1</option>
            <option>P1</option>
            <option>未标记</option>
            <option>混合</option>
          </select>
          <select
            aria-label="最少样本"
            value={min}
            onChange={(e) => setMin(e.target.value)}
          >
            {[1, 5, 10, 30].map((n) => (
              <option value={n} key={n}>
                至少 {n} 席
              </option>
            ))}
          </select>
        </div>
        {ranks.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>名次</th>
                  <th>{dimensions[dimension]}</th>
                  <th>博弈分</th>
                  <th>样本</th>
                  <th>席位胜率</th>
                  <th>好人投狼率</th>
                  <th>命中票依据待核</th>
                  <th>好人判断命中</th>
                  <th>狼队在场误放逐率</th>
                  <th>近似复读</th>
                </tr>
              </thead>
              <tbody>
                {ranks.map((r, i) => (
                  <tr key={r.key}>
                    <td>{String(i + 1).padStart(2, "0")}</td>
                    <td>
                      {dimension === "role" ? ROLE_NAMES[r.key as Role] : r.key}
                    </td>
                    <td>
                      <div className="battle-score">
                        <b>{r.score.toFixed(1)}</b>
                        <meter
                          min="0"
                          max="100"
                          value={r.score}
                          aria-label="博弈分"
                        />
                      </div>
                    </td>
                    <td>
                      {r.seats}
                      {r.seats < 5 && <small> 少量</small>}
                    </td>
                    <td>{fraction(r.wins, r.seats)}</td>
                    <td>{fraction(r.hits, r.votes)}</td>
                    <td>{fraction(r.flaggedHits, r.reviewedHits)}</td>
                    <td>{fraction(r.aligned, r.reads)}</td>
                    <td>{fraction(r.misexiles, r.days)}</td>
                    <td>{fraction(r.repeats, r.comparisons)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            {rows.length
              ? "没有符合筛选条件的席位，请调整日期、板型或样本下限。"
              : "完成一局真实模型对局后点击刷新。也可以先在下方进行离线模拟。"}
          </p>
        )}
        <details>
          <summary>如何计算博弈分？</summary>
          <p>
            每席满分 100，榜单取席位均分。好人按阵营胜负 50%、非弃权放逐票投狼率
            30%、对各席最后一次明确判断的正确率 20% 计算。狼人按阵营胜负
            50%、本人参与投票的轮次中实际放逐好人的比例 50%
            计算，同轮重投只算一轮。白痴翻牌免出局不算误放逐。
          </p>
          <p>
            命中票依据待核表示好人投中狼的可复核选票中，投票理由与当时可见记录存在疑点的比例。按当前规则回查，不含已退回的草稿，不改变博弈分。
          </p>
          <p>
            缺失项按剩余权重折算，横线表示无样本。复读率只比较同席相邻公开发言，短句不判重复，不计入分数。混用模型、真人接管和无法归属的席位跳过。同一模型一局可占多席，建议在相同身份和板型下比较。P1.1
            加入狼队分工和动态协作，P1.2 加入好人跨轮推理，P1.3
            加入公开交锋与人物口吻，P1.4
            加入首夜信息与救人时序核对。按席位的有效行动标记版本，旧档或无行动为未标记，跨版本行动为混合。
          </p>
        </details>
      </section>
      <section>
        <div className="battle-head">
          <h2>模型能力分级</h2>
          <small>本机全部已决胜负的真实对局 · 独立于上方筛选</small>
        </div>
        {levels.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>模型</th>
                  <th>独立对局</th>
                  <th>按局均分</th>
                  <th>等级</th>
                  <th>新局针对性提示</th>
                </tr>
              </thead>
              <tbody>
                {levels.map((r) => (
                  <tr key={r.model}>
                    <td>{r.model}</td>
                    <td>{r.games}</td>
                    <td>{r.score.toFixed(1)}</td>
                    <td>
                      <b>{r.level}</b>
                    </td>
                    <td>
                      {r.level === "观察中"
                        ? "还差" + (5 - r.games) + "局，沿用默认策略"
                        : r.focus
                            .map(
                              (key, i) =>
                                focusNames[key] + "（" + r.reasons[i] + "）",
                            )
                            .join("、") || "默认策略"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>有有效模型行动的完赛记录后显示分级。</p>
        )}
        <details>
          <summary>等级如何影响对局？</summary>
          <p>
            同一模型同局多席先取席位平均分，每局等权。少于 5 局继续观察。满 5
            局后低于 40 分为基础，60
            分起为进阶，其余为常规。分级受板型、阵营和对手影响。
          </p>
          <p>
            括号中分别显示错误出现的局数、好人投狼票数与有效票数、正确判断与总判断、狼队在场误放逐轮数与参投轮数、复读与可比较次数。每次行动最多补两条相关提醒，续局保留开局策略。
          </p>
        </details>
      </section>
      <Simulator />
    </div>
  );
}
