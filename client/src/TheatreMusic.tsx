import { useEffect, useRef, useState } from "react";
import Slider from "@mui/material/Slider";
import type { SettingProps } from "./SettingsCenter";

const songs = {
  lobby: "Moonlit Village Secret",
  day: "Morning in the Willow Village",
  night: "The Breathing Void",
};

export function TheatreMusic({ scene, prefs, update, speaking, preparing }: Pick<SettingProps, "prefs" | "update"> & { scene: keyof typeof songs; speaking?:boolean; preparing?:boolean }) {
  const [away, setAway] = useState(() => document.hidden || !document.hasFocus());
  const [blocked, setBlocked] = useState(false);
  const tracks = useRef<HTMLAudioElement[]>([]);
  const lobby = scene === "lobby";
  const moon = prefs.track === "auto" ? scene === "night" : prefs.track === "night";
  const [studio, setStudio] = useState(false);
  useEffect(() => {
    const onStudio = (e:Event) => setStudio((e as CustomEvent<boolean>).detail);
    window.addEventListener("theatre-studio",onStudio);
    return () => window.removeEventListener("theatre-studio",onStudio);
  }, []);
  const muted = studio || (prefs.muteAway && away);
  const level = prefs.master * prefs.volume / 10000 * (speaking ? .32 : 1);
  useEffect(() => {
    const sync = () => setAway(document.hidden || !document.hasFocus());
    window.addEventListener("blur", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("blur", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  useEffect(() => {
    if (!prefs.music) { setBlocked(false); return; }
    const playlist = lobby ? [songs.lobby] : [songs.day, songs.night];
    const audio = playlist.map(name => {
      const a = new Audio(`/audio/${name}.mp3`);
      a.loop = true;
      a.volume = 0;
      return a;
    });
    tracks.current = audio;
    let disposed = false;
    const play = () => {
      void Promise.all(audio.map(a => a.play())).then(() => {
        if (!disposed) setBlocked(false);
      }).catch(() => {
        if (disposed) return;
        audio.forEach(a => a.pause());
        setBlocked(true);
        window.addEventListener("pointerdown", play, { once: true });
      });
    };
    play();
    return () => {
      disposed = true;
      window.removeEventListener("pointerdown", play);
      audio.forEach(a => { a.pause(); a.removeAttribute("src"); a.load(); });
      tracks.current = [];
    };
  }, [prefs.music, lobby]);
  useEffect(() => {
    const audio = tracks.current;
    if (!audio.length) return;
    audio.forEach(a => { a.muted = muted || !level; });
    const start = audio.map(a => a.volume);
    const began = performance.now();
    const timer = setInterval(() => {
      const mix = Math.min(1, (performance.now() - began) / 600);
      audio.forEach((a, i) => {
        const target = lobby || (i === 1) === moon ? level : 0;
        a.volume = Math.max(0, Math.min(1, start[i] + (target - start[i]) * mix));
      });
      if (mix === 1) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [level, lobby, moon, muted, prefs.music]);
  if (lobby) return null;
  return <div className="music-controls" role="group" aria-label="背景音乐">
    <button type="button" className="music-toggle" title="公开发言和遗言按量计费，回放只使用本地缓存"
      aria-pressed={prefs.voice} onClick={()=>update({voice:!prefs.voice})}>
      {prefs.voice ? (preparing?"配音中…":"关闭配音") : "开启配音"}
    </button>
    <button className="music-toggle" aria-pressed={prefs.music} onClick={() => update({ music: !prefs.music })}>
      {prefs.music ? "关闭音乐" : "开启音乐"}
    </button>
    <span>{moon ? "虚空之息" : "柳村清晨"} · {blocked ? "点击页面恢复播放" : prefs.music && !muted && level ? "播放中" : "静音"}</span>
    <label>音量 <Slider size="small" min={0} max={100} value={prefs.volume} aria-label="背景音乐音量"
      onChange={(_, value) => update({ volume: Number(value) })} sx={{width:72, color:"var(--accent)"}}/></label>
  </div>;
}
