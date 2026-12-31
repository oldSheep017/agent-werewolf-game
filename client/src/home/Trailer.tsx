import { useEffect, useRef, useState } from "react";
import { Play, scenes } from "./Scenery";

const cuts = [
  [0, "第二夜", "天黑，请闭眼。"],
  [1, "女巫", "今晚倒下的，正是白天指控你的人。"],
  [1, "唯一的解药", "救他，还是让他永远沉默？"],
  [2, "天亮了", "钟声响过，每个人都有一套说辞。"],
  [0, "月下疑局", "如果是你，会把票投给谁？"],
] as const;
const duration = cuts.length * 5;
const clock = (n: number) => "00:" + String(Math.floor(n)).padStart(2, "0");

export function Trailer({ close, music }: { close: () => void; music: React.RefObject<HTMLAudioElement | null> }) {
  const panel = useRef<HTMLDialogElement>(null);
  const score = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shot, title, line] = cuts[Math.min(cuts.length - 1, Math.floor(time / 5))];
  useEffect(() => {
    const el = panel.current!, audio = score.current!, song = music.current!;
    const resume = !song.paused;
    song.pause();
    el.showModal();
    audio.volume = .35;
    void audio.play().catch(() => setFailed(true));
    return () => {
      el.close();
      audio.pause();
      if (resume) void song.play().catch(() => {});
    };
  }, [music]);
  function toggle() {
    const audio = score.current!;
    if (playing) audio.pause();
    else {
      if (time >= duration) audio.currentTime = 0;
      void audio.play().catch(() => setFailed(true));
    }
  }
  return <dialog ref={panel} aria-label="月下疑局 · 剧场预告" onCancel={close}
    onClick={event => { if (event.target === panel.current) close(); }}>
    <div className="film">
      <img src={scenes[shot].src} alt="" />
      <button className="close" aria-label="关闭预告" onClick={close}>×</button>
      <div key={line} className="caption"><strong>{title}</strong><p>{line}</p></div>
      <audio ref={score} src="/audio/The Breathing Void.mp3"
        onPlay={() => { setPlaying(true); setFailed(false); }} onPause={() => setPlaying(false)}
        onTimeUpdate={e => {
          const audio = e.currentTarget;
          if (audio.currentTime >= duration) audio.pause();
          setTime(Math.min(audio.currentTime, duration));
        }} />
      {failed && <span role="alert">音频未能播放，请点击播放重试</span>}
      <div className="transport">
        <button aria-label={playing ? "暂停" : "播放"} onClick={toggle}>{playing ? "Ⅱ" : <Play />}</button>
        <input aria-label="预告进度" type="range" min="0" max={duration} step=".1" value={time}
          onChange={e => { score.current!.currentTime = Number(e.target.value); setTime(Number(e.target.value)); }} />
        <span>{clock(time)} / {clock(duration)}</span>
      </div>
    </div>
  </dialog>;
}
