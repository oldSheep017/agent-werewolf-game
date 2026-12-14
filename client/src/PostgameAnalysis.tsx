import IconButton from "@mui/material/IconButton";
import { useTheme } from "@mui/material/styles";
import { stageStyle } from "./stage-theme";
import { portraitUrl } from "./portraits";
import { useState, type CSSProperties } from "react";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import type { PostgameAnalysis, AnalysisPlayer, AnalysisDay } from "../../server/analysis";
import type { VoiceReview } from "../../server/review-voices";
import { BRANDS, type BrandId } from "../../shared/agents";
import { CognitionPanel, QualityMetrics } from "./Cognition";
import { Emphasized } from "./speech-mark";

function SpeechIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 6h14v9H9l-4 3Z" />
    </svg>
  );
}
function TombIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 21V12a4 4 0 0 1 8 0v9" />
      <path d="M6 21h12" />
      <path d="M12 14v3" />
    </svg>
  );
}
function SpeechBlock({ label, text }: { label: string; text: string }) {
  const farewell = label === "遗言";
  return (
    <div className={"speech-block" + (farewell ? " is-farewell" : " is-speech")}>
      <span className={"speech-kind" + (farewell ? " is-farewell" : " is-speech")}>
        {farewell ? <TombIcon /> : <SpeechIcon />}
        {label}
      </span>
      <p><Emphasized text={text} /></p>
    </div>
  );
}
function SeatFace({ player }: { player: AnalysisPlayer }) {
  const face = portraitUrl(player.portrait ?? player.name);
  const brand = player.brand && player.brand in BRANDS ? BRANDS[player.brand as BrandId] : null;
  return (
    <span className="analysis-speaker-face" style={{ background: brand?.background ?? "#efe6d4" }}>
      {face ? <img className="cast-face" src={face} alt="" draggable={false} />
        : brand && <img src={`/icons/brands/${brand.icon}.svg`} alt="" draggable={false} />}
    </span>
  );
}
function DaySpeakers({ day, players }: { day: AnalysisDay; players: AnalysisPlayer[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const speakers = players
    .map((player) => ({ player, entries: player.diary.find((item) => item.round === day.round)?.entries ?? [] }))
    .filter((item) => item.entries.length > 0)
    .sort((a, b) => a.player.seat - b.player.seat);
  const open = speakers.find((item) => item.player.id === openId);
  if (!speakers.length) return null;
  return (
    <div className="analysis-day-speakers">
      <div className="analysis-speakers">
        {speakers.map(({ player, entries }) => {
          const farewell = entries.some((entry) => entry.label === "遗言");
          const spoken = entries.some((entry) => entry.label !== "遗言");
          return (
            <button
              type="button"
              key={player.id}
              className={"analysis-speaker" + (openId === player.id ? " is-open" : "")}
              title={player.roleName}
              aria-label={player.seat + " 号 " + player.name + (spoken ? " 发言" : "") + (farewell ? " 遗言" : "")}
              aria-expanded={openId === player.id}
              onClick={() => setOpenId(openId === player.id ? null : player.id)}
            >
              <SeatFace player={player} />
              <span>{String(player.seat).padStart(2, "0")} {player.name}</span>
              {spoken && <span className="analysis-speaker-mark"><SpeechIcon /></span>}
              {farewell && <span className="analysis-speaker-mark"><TombIcon /></span>}
            </button>
          );
        })}
      </div>
      {open && (
        <div className="analysis-speaker-lines">
          <b>{open.player.name} · 第 {day.round} 日</b>
          {open.entries.map((entry, index) => (
            <SpeechBlock key={index} label={entry.label} text={entry.text} />
          ))}
        </div>
      )}
    </div>
  );
}

export function PostgameAnalysisReport({ report, voices }: { report: PostgameAnalysis; voices: VoiceReview | null }) {
  const night = useTheme().palette.mode === "dark";
  const [diaryId, setDiaryId] = useState<string | null>(null);
  const diaryPlayer = report.players.find((player) => player.id === diaryId) ?? null;
  const date = new Date(report.createdAt);
  const formattedDate = Number.isNaN(date.getTime())
    ? "时间未知"
    : date.toLocaleString("zh-CN", { hour12: false });
  return (
    <div className="postgame-analysis">
      <header className={`analysis-hero result-${report.result}`}>
        <span className="review-kicker">月下疑局　／　终局档案</span>
        <div className="analysis-hero-title">
          <div>
            <h2 className="analysis-title">上帝赛后复盘</h2>
            <p>{formattedDate} · {report.mode === "demo" ? "规则机器人对局" : "真实模型对局"}</p>
          </div>
          <span className="analysis-result">{report.resultLabel}</span>
        </div>
        <p className="analysis-summary">{report.summary}</p>
        <div className="analysis-meta">
          <span><b>{report.rounds}</b> 轮赛程</span>
          <span><b>{report.players.length}</b> 位玩家</span>
          <span><b>{report.days.length}</b> 个昼夜</span>
          <span><b>{report.players.filter((p) => p.alive).length}</b> 人存活</span>
        </div>
      </header>

      <div className="analysis-god-note">
        <strong>复盘说明</strong>
        <span>
          {voices?.status === "pending"
            ? "本地记录已经备好。模型正在写逐日点评和玩家评分，各位玩家也在写赛后想说的话。"
            : voices?.reviewer
              ? `逐日点评和玩家评分由 ${voices.reviewer.label} 写成${voices.reviewer.seated ? "，这个模型本局也入席" : "，这个模型没有参加本局"}。玩家有话说由各位自己写成。分数和称号仍是本地参照。`
              : "对局已经结束。下面是本地整理的完整记录。"}
          {voices?.error ? ` ${voices.error}` : ""}
        </span>
      </div>

      <section className="analysis-section" aria-label="本局决策质量">
        <div className="analysis-section-heading">
          <span>01</span>
          <div>
            <h3>本局决策质量</h3>
            <p>共记录 {report.quality.changes} 次信任与怀疑之间的转变，{report.quality.flags} 条线索值得核对。展开各席的判断与发言可查看依据。</p>
          </div>
        </div>
        <QualityMetrics value={report.quality} />
        <p className="analysis-scoring-note">
          阵营命中按非弃权放逐票计算。好人判断按每个对象的末次表态统计，怀疑狼人或信任好人算吻合。承诺只核对有对应公开票型的明确表态。请求统计包含重试，不含赛后点评。策略性改票和伪装不扣分。
        </p>
      </section>

      <section className="analysis-section">
        <div className="analysis-section-heading">
          <span>02</span>
          <div>
            <h3>逐日赛程</h3>
            <p>按昼夜还原死亡、技能、发言、投票与放逐的关键节点。</p>
          </div>
        </div>
        <div className="analysis-timeline">
          {report.days.map((day) => (
            <article className="analysis-day" key={day.round}>
              <div className="analysis-day-marker">
                <span>DAY</span>
                <b>{String(day.round).padStart(2, "0")}</b>
              </div>
              <div className="analysis-day-content">
                <div className="analysis-day-title">
                  <h4>{day.title}</h4>
                  <span>{day.outcome}</span>
                </div>
                <div className="analysis-day-grid">
                  <section>
                    <h5><i className="analysis-dot night-dot" />夜晚记录</h5>
                    <ul>{day.night.map((item, index) => <li key={index}>{item}</li>)}</ul>
                  </section>
                  <section>
                    <h5><i className="analysis-dot day-dot" />白天记录</h5>
                    <ul>{day.day.map((item, index) => <li key={index}>{item}</li>)}</ul>
                  </section>
                </div>
                <DaySpeakers day={day} players={report.players} />
                {voices?.days.find((item) => item.round === day.round)?.commentary && (
                  <p className="analysis-model-note">
                    <span>逐日点评</span>
                    <Emphasized text={voices.days.find((item) => item.round === day.round)!.commentary} />
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="analysis-section">
        <div className="analysis-section-heading">
          <span>03</span>
          <div>
            <h3>玩家评分簿</h3>
            <p>按本局得分从高到低排列。点击卡片下方的按钮，可核对每位玩家的判断与发言。</p>
          </div>
        </div>
        <div className="analysis-player-grid">
          {report.players.map((player) => (
            <article
              className={`analysis-player role-${player.role}`}
              key={player.id}
            >
              <div className="analysis-player-head">
                <div className="analysis-player-identity">
                  <div className="analysis-portrait">
                    <SeatFace player={player} />
                    <span className="analysis-seat">{String(player.seat).padStart(2, "0")}</span>
                  </div>
                  <div>
                    <h4>{player.name}</h4>
                    <p>{player.camp} · {player.roleName}</p>
                  </div>
                </div>
                <div className="analysis-rank">
                  <div
                    className="analysis-score"
                    style={{ "--score": `${player.score * 10}%` } as CSSProperties}
                    aria-label={`评分 ${player.score.toFixed(1)}，称号 ${player.grade}`}
                  >
                    <div><b>{player.score.toFixed(1)}</b></div>
                  </div>
                  <span className="analysis-grade">{player.grade}</span>
                </div>
              </div>
              <p className="analysis-player-summary">{player.summary}</p>
              {voices?.players.find((item) => item.id === player.id)?.commentary && (
                <p className="analysis-model-note">
                  <span>模型评分</span>
                  <Emphasized text={voices.players.find((item) => item.id === player.id)!.commentary} />
                </p>
              )}
              <div className="analysis-highlights">
                {player.highlights.length
                  ? player.highlights.map((item) => <span key={item}>{item}</span>)
                  : <span>没有额外高光记录</span>}
              </div>
              <button type="button" className="analysis-diary-open" aria-label={player.name + "的判断与发言"} aria-haspopup="dialog" onClick={() => setDiaryId(player.id)}>
                查看判断与发言
              </button>
            </article>
          ))}
        </div>
        <p className="analysis-scoring-note">{report.scoringNote}</p>
      </section>

      <section className="analysis-section">
        <div className="analysis-section-heading">
          <span>04</span>
          <div>
            <h3>玩家有话说</h3>
            <p>对局结束后，每位入席模型各自留一句话。分数和称号仍以本地评分为准。</p>
          </div>
        </div>
        {report.mode !== "model" || !voices ? (
          <p className="analysis-voices-empty">本局是规则机器人对局，没有模型赛后发言。</p>
        ) : voices.status === "pending" && voices.remarks.every((item) => !item.text) ? (
          <p className="analysis-voices-empty">正在请各位玩家说话。</p>
        ) : voices.status === "error" && voices.remarks.every((item) => !item.text) ? (
          <p className="analysis-voices-empty">{voices.error ?? "赛后发言没有生成。"}</p>
        ) : (
          <ul className="analysis-voice-list">
            {[...report.players].sort((a, b) => a.seat - b.seat).map((player) => {
              const remark = voices.remarks.find((item) => item.playerId === player.id);
              return (
                <li className="analysis-voice" key={player.id}>
                  <SeatFace player={player} />
                  <div>
                    <h4>{player.name}<span>{String(player.seat).padStart(2, "0")} 号</span></h4>
                    {remark?.text
                      ? <p><Emphasized text={remark.text} /></p>
                      : <p className="analysis-voices-empty">{remark?.error ?? (voices.status === "pending" ? "正在请这位玩家说话。" : "这位玩家没有留下赛后的话。")}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog
        open={!!diaryPlayer}
        onClose={() => setDiaryId(null)}
        fullWidth
        maxWidth={false}
        aria-label="判断与发言"
        slotProps={{
          paper: {
            style: stageStyle,
            className: "theatre-dialog diary-dialog" + (night ? " is-night" : ""),
            sx: { width: 640, maxWidth: "calc(100% - 32px)" },
          },
        }}
      >
        {diaryPlayer && (
          <DialogContent className="dialog-body">
            <IconButton className="dialog-close" aria-label="关闭判断与发言" onClick={() => setDiaryId(null)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
            </IconButton>
            <header className="diary-banner">
              <SeatFace player={diaryPlayer} />
              <div>
                <h2>判断与发言</h2>
                <p>{String(diaryPlayer.seat).padStart(2, "0")} 号 · {diaryPlayer.name} · {diaryPlayer.roleName}</p>
              </div>
            </header>
            <QualityMetrics value={diaryPlayer.quality} />
            <CognitionPanel declarations={diaryPlayer.review.declarations} review={diaryPlayer.review} />
            <h3>每日发言</h3>
            <div className="diary-days">
              {diaryPlayer.diary.map((day) => (
                <section className="diary-day" key={day.round}>
                  <b>第 {day.round} 日</b>
                  {day.entries.length
                    ? day.entries.map((entry, index) => <SpeechBlock key={index} label={entry.label} text={entry.text} />)
                    : <p className="analysis-diary-empty">本日没有公开发言</p>}
                </section>
              ))}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
