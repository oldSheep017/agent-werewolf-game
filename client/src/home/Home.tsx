import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import { IdentityAtlas } from "./IdentityAtlas";
import "./identity.css";
import { Arrow, Brand, Eye, Play, scenes } from "./Scenery";
import { Trailer } from "./Trailer";
import { HeroArt, HeroTitle } from "./DitheredArt";
import { TheaterArt } from "./TheaterArt";
import { ForestTransition } from "./ForestTransition";
import { Cast } from "./Cast";
import "@fontsource/zcool-xiaowei/chinese-simplified-400.css";
import "./home.css";
import "./cast.css";
import { GuideStage } from "./GuideStage";
import "./guide.css";
import "../motion.css";

const nav = [
  ["home", "首页"], ["about", "剧场介绍"], ["cast", "人物志"], ["roles", "身份图鉴"], ["guide", "观战指南"],
];
const questions = [
  ["第一次看，怎么开局？", "进入剧场后，在大厅选择「观看演示局」。如果已经接入模型，打开「自定义对局」，选择演示局。演示无需 API Key，使用真实模型开局则可能产生费用。"],
  ["6 人、9 人和 12 人局，怎么选？", "初次观战推荐 6 人局，先从两名狼人、两名村民、预言家和女巫的发言里找矛盾。9 人局加入猎人，12 人局可选择标准局或白狼王局。"],
  ["能看到玩家的底牌和内心独白吗？", "观众视角只展示公开信息。切换到上帝视角，可以查看身份、夜间行动和玩家的内心独白。想自己破案的话，先记下你的判断，再揭晓底牌。"],
  ["错过关键发言，如何回看？", "对局中可以暂停，沿记录回到某次发言或投票。离开剧场后，可在大厅的「本机档案」中找到已保存的对局，重新回放。"],
];

function Handbook({ music, sample, still }: { still: boolean; music: React.RefObject<HTMLAudioElement | null>; sample: React.RefObject<HTMLAudioElement | null> }) {
  return <>
    <section id="about" className="chapter">
      <TheaterArt still={still} />
      <article>
        <small>THE THEATER</small>
        <h2>剧场介绍</h2>
        <p>昨天，他是唯一替她辩护的人。今天，他却把第一票投给了她。</p>
        <p>十二位常驻人物，每一局都可能抽到不同的身份。每位 AI 玩家只知道自己手里的线索，却要在发言、试探与投票中决定谁能留下。</p>
        <p>你坐在观众席。听完一圈发言，猜猜谁在编故事，再切换到上帝视角，看看谁早就识破了谎言。</p>
      </article>
    </section>
    <Cast still={still} music={music} sample={sample} />
    <IdentityAtlas still={still} />
    <GuideStage still={still}>
      <small>SPECTATOR GUIDE</small>
      <h2 id="guide-title">观战指南</h2>
      <div className="guide-questions">{questions.map(([q, a], i) => <details key={q}>
        <summary><span aria-hidden="true">0{i + 1}</span>{q}</summary><p>{a}</p>
      </details>)}</div>
      <a className="enter" href="?theater">进入剧场 <Arrow /></a>
    </GuideStage>
  </>;
}

function Home() {
  const music = useRef<HTMLAudioElement>(null);
  const sample = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [full, setFull] = useState(false);
  const [menu, setMenu] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [trailer, setTrailer] = useState(false);
  const [current, setCurrent] = useState("home");
  const [scrolled, setScrolled] = useState(false);
  const [paused, setPaused] = useState(() =>
    typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPaused(preference.matches);
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    // The home route loads asynchronously, after the browser's initial fragment lookup.
    const section = window.location.hash.slice(1);
    if (nav.some(([id]) => id === section) && !window.scrollY) {
      document.getElementById(section)?.scrollIntoView({ behavior: "instant" });
    }
  }, []);
  const [scene, setScene] = useState(0);
  const step = (n: number) => setScene(s => (s + n + scenes.length) % scenes.length);
  useEffect(() => {
    function update() {
      const chapter = nav.filter(([id]) => document.getElementById(id)!.getBoundingClientRect().top <= innerHeight * .38);
      setCurrent(window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2
        ? "guide" : chapter.at(-1)?.[0] ?? "home");
      setScrolled(window.scrollY > 60);
    }
    function onFull() { setFull(!!document.fullscreenElement); }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setHidden(false); setMenu(false); }
      if (trailer || window.scrollY > 60 || e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    }
    update();
    window.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("fullscreenchange", onFull);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("fullscreenchange", onFull);
      document.removeEventListener("keydown", onKey);
    };
  }, [trailer]);
  function toggleMusic() {
    const el = music.current!;
    el.volume = .32;
    if (!el.paused) el.pause();
    else void el.play().catch(() => setAudioError(true));
  }

  return <>
    <header className={scrolled || menu ? "solid" : ""} hidden={hidden}>
      <a href="#home" className="brand" onClick={() => setMenu(false)}><Brand /></a>
      <nav className={menu ? "open" : ""} aria-label="官网导航">
        {nav.map(([id, title]) => <a href={"#" + id} key={id} aria-current={id === current ? "location" : undefined}
          onClick={() => setMenu(false)}>{title}</a>)}
      </nav>
      <div className="utilities">
        <button className="music" aria-label="背景音乐" aria-pressed={playing} onClick={toggleMusic}>
          <span className="bars" aria-hidden="true"><i/><i/><i/><i/><i/></span>
          <span>{audioError ? "重试" : playing ? "ON" : "OFF"}</span>
        </button>
        <audio loop preload="none" ref={music} src="/audio/Moonlit Village Secret.mp3"
          onPlay={() => {setPlaying(true); setAudioError(false);}} onPause={() => setPlaying(false)} />
        {typeof document !== "undefined" && document.fullscreenEnabled && <button aria-label={full ? "退出全屏" : "全屏"} className="expand"
          onClick={() => void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => setFull(!!document.fullscreenElement))}>
          <svg width="21" height="21" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d={full ? "M1 7h6V1M19 7h-6V1M1 13h6v6M19 13h-6v6" : "M1 7V1h6M19 7V1h-6M1 13v6h6M19 13v6h-6"}/>
          </svg>
        </button>}
        <button className="menu" aria-label="导航菜单" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? "×" : "☰"}</button>
      </div>
    </header>
    <main>
      <section id="home" className={hidden ? "hero clean" : "hero"} aria-label="月下疑局">
        <HeroArt scene={scene} still={trailer || paused} clean={hidden} />
        <div className="hero-copy" hidden={hidden}>
          <div className="kicker"><i/>AI 狼人杀观战剧场<i/></div>
          <HeroTitle />
          <p>天黑请闭眼，今夜谁在说谎？</p>
          <div className="actions">
            <a className="enter" href="?theater">进入剧场 <Arrow /></a>
            <button className="watch" onClick={() => { sample.current?.pause(); setTrailer(true); }}><Play />观看预告</button>
          </div>
        </div>
        <div className="switcher" hidden={hidden} role="group" aria-label="切换场景">
          <button aria-label="上一幅场景" onClick={() => step(-1)}><Arrow back /></button>
          {scenes.map((item, i) => <button key={item.name} aria-label={item.name} title={item.name}
            className="jewel" aria-pressed={scene === i} onClick={() => setScene(i)}><i/></button>)}
          <button aria-label="下一幅场景" onClick={() => step(1)}><Arrow /></button>
        </div>
        <a className="below" data-paused={paused} hidden={hidden} href="#about" aria-label="向下浏览剧场介绍">
          SCROLL
          <svg viewBox="0 0 48 20" width="48" height="20" fill="none" stroke="currentColor">
            <path d="M2 3l22 13L46 3M12 2l12 7 12-7"/>
          </svg>
        </a>
        <div className="hero-tools">
          <button className="motion" hidden={hidden} onClick={() => setPaused(value => !value)}
            aria-label={paused ? "播放场景动效" : "暂停场景动效"} title={paused ? "播放场景动效" : "暂停场景动效"}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path d={paused ? "M5 2L18 10 5 18Z" : "M4 3h4v14H4zM12 3h4v14h-4z"} />
            </svg>
          </button>
          <button className="hide" onClick={() => { setMenu(false); setHidden(!hidden); }}>
            <Eye closed={hidden}/>{hidden ? "显示界面" : "隐藏界面"}
          </button>
        </div>
      </section>
      <ForestTransition disabled={paused || hidden || trailer} />
      <Handbook still={paused || trailer} music={music} sample={sample} />
    </main>
    <footer><a className="brand" href="#home"><Brand /></a><a href="#home">返回顶部 ↑</a></footer>
    {trailer && <Trailer music={music} close={() => setTrailer(false)}/>}
  </>;
}

createRoot(document.getElementById("root")!).render(<Home />);
