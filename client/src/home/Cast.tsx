import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { CastArt } from "./CastArt";
import recordings from "./cast.json";
import { residents } from "../../../shared/residents";
import { portraits, galleryPortrait } from "../portraits";
import { Arrow, Play } from "./Scenery";
import { castDestination, castFrame } from "./cast-scroll";

// Keep the original free voice clips and their transcripts separate from the live quotes.
const people = recordings.map(clip => ({
  ...residents.find(p => portraits.get(p.name) === clip.slug)!, ...clip,
}));
const folio = (n: number) => String(n).padStart(2, "0");

const notes = { story: "小传", style: "性格", likes: "喜好" } as const;
const fields = Object.keys(notes) as (keyof typeof notes)[];

function CelestialRing() {
  return <svg className="cast-ring" aria-hidden="true" viewBox="-500 -500 1000 1000" fill="none" stroke="currentColor">
    <circle r="430" opacity=".55" />
    <circle r="441" strokeDasharray="1 9" strokeWidth="4" opacity=".65" />
    <circle r="473" opacity=".32" />
    {Array.from({ length: 12 }, (_, i) => <g key={i} transform={`rotate(${i * 30})`}>
      <path d="M0 -414 V-453 M-7 -430H7" />
      <path d="M0 -465 L4 -473 0 -481 -4 -473Z" fill="currentColor" />
      {i % 3 === 0 && <path d="M0 -390 Q2 -428 25 -430 Q2 -432 0 -469 Q-2 -432 -25 -430 Q-2 -428 0 -390" fill="currentColor"/>}
    </g>)}
  </svg>;
}

export function Cast({ music, sample, still = false }: { still?: boolean; music: React.RefObject<HTMLAudioElement | null>; sample: React.RefObject<HTMLAudioElement | null> }) {
  const track = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const jump = useRef<((index: number) => void) | null>(null);
  const current = useRef(0);
  const [index, setIndex] = useState(0);
  const person = people[index];
  const [field, setField] = useState<keyof typeof notes>("story");
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);

  const stop = useCallback(() => {
    sample.current?.pause();
    setPlaying(false);
    if (music.current) music.current.volume = .32;
  }, [music, sample]);

  const select = useCallback((next: number) => {
    if (current.current === next) return;
    page.current?.toggleAttribute("data-back", next < current.current);
    stop();
    setError(false);
    current.current = next;
    setIndex(next);
  }, [stop]);

  useLayoutEffect(() => {
    const section = track.current!, sheet = page.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let inset = 0, travel = 0, frame = 0, last = -1;
    function update() {
      frame = 0;
      if (!travel) return;
      const offset = inset - section.getBoundingClientRect().top;
      const { index, progress, drift } = castFrame(offset, travel, people.length, current.current);
      if (last === progress) return;
      last = progress;
      sheet.style.setProperty("--progress", String(progress));
      sheet.style.setProperty("--drift", String(drift));
      select(index);
    }
    function schedule() {
      if (travel && !frame) frame = requestAnimationFrame(update);
    }
    function measure() {
      inset = parseFloat(getComputedStyle(sheet).top);
      const top = section.getBoundingClientRect().top;
      const wasPinned = travel > 0 && top <= inset && top + travel >= inset;
      // Never pin a page whose text or controls would be below the fold.
      const fits = sheet.offsetHeight + inset <= window.innerHeight + 1;
      section.toggleAttribute("data-scroll", fits && !motion.matches);
      const previousTravel = travel;
      travel = section.offsetHeight - sheet.offsetHeight;
      if (wasPinned && previousTravel !== travel) {
        // Keep the same page in view when rotating the screen or disabling motion.
        window.scrollTo({ top: window.scrollY + top - inset + Math.max(0, last) * travel, behavior: "instant" });
      }
      last = -1;
      cancelAnimationFrame(frame);
      update();
    }
    jump.current = next => {
      if (travel) {
        const start = window.scrollY + section.getBoundingClientRect().top - inset;
        // Skip intervening profiles and their audio when choosing a distant face.
        window.scrollTo({ top: start + castDestination(next, travel, people.length), behavior: "instant" });
      }
      select(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", measure);
    motion.addEventListener("change", measure);
    return () => {
      jump.current = null;
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", measure);
      motion.removeEventListener("change", measure);
    };
  }, [select]);

  function listen() {
    const audio = sample.current!;
    if (!audio.paused) return stop();
    setError(false);
    audio.currentTime = 0;
    audio.playbackRate = person.slug === "hugh" || person.slug === "gavin" ? 1.3 : 1;
    void audio.play().catch(e => {
      if (current.current === index && e.name !== "AbortError") { stop(); setError(true); }
    });
  }
  return <section id="cast" ref={track} aria-labelledby="cast-title" style={{ "--count": people.length } as React.CSSProperties}>
    <div className="cast-page" ref={page} data-still={still || undefined}>
      <div className="cast-atmosphere" aria-hidden="true">
        <img key={person.slug} loading="lazy" src={galleryPortrait(person.name)} alt="" />
      </div>
      <div className="actor" role="img" aria-label={person.name + "人物立绘"}>
        <CastArt slug={person.slug} still={still} ring={<CelestialRing />}>
          {people.map((p, i) => <img key={p.slug} src={galleryPortrait(p.name)} loading="lazy" alt="" data-active={i === index} />)}
        </CastArt>
      </div>
      <div className="cast-shade" aria-hidden="true" />
      <a className="cast-skip" href="#roles" aria-label="跳过人物志，前往身份图鉴">身份图鉴 ↓</a>
      <div className="cast-feature">
        <div className="cast-head">
          <svg aria-hidden="true" width="32" height="32" viewBox="0 0 40 40" fill="currentColor">
            <path d="M25 3a17 17 0 1 0 12 21A15 15 0 1 1 25 3Z"/>
            <path d="M25 6Q26 15 34 16Q26 17 25 26Q24 17 16 16Q24 15 25 6M34 2l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z"/>
          </svg>
          <h2 id="cast-title">人物志</h2>
          <div className="cast-line" aria-hidden="true"><i /></div>
          <span className="cast-count">{folio(index + 1)} <em>/ {folio(people.length)}</em></span>
        </div>
        <h3 aria-live="polite" aria-atomic="true">
          <strong key={person.slug}>{person.name}</strong><span>{person.tag}</span>
        </h3>
        <div className="sample">
          <button onClick={listen} aria-label={playing ? "停止试听" : "试听" + person.name + "的声音"} title={playing ? "停止试听" : "试听台词"}>
            {playing ? "Ⅱ" : <Play/>}
          </button>
          <audio ref={sample} preload="none" src={"/premiere/" + person.slug + ".wav"}
            onPlaying={() => { setPlaying(true); if (music.current) music.current.volume = .08; }}
            onEnded={stop} onPause={stop} />
          {error ? <span role="alert">无法播放台词，请重试。</span> :
            <q key={person.slug}>{playing ? person.recording : person.quote}</q>}
        </div>
        <div className="cast-fields" role="group" aria-label="人物资料">
          {fields.map(key => <button key={key} aria-pressed={field === key}
            onClick={() => setField(key)}>{notes[key]}</button>)}
        </div>
        <div className="cast-copy" aria-live="polite">
          {/* Reserve space for the longest story so changing tabs never shifts the rail. */}
          {people.map((p, i) => <article key={p.slug} aria-hidden={index !== i}>
            <p key={field}>{p[field]}</p>
          </article>)}
        </div>
      </div>
      <div className="cast-rail">
        <button className="cast-step" onClick={() => jump.current?.((index + people.length - 1) % people.length)} aria-label="上一位人物"><Arrow back /></button>
        <div className="choices" role="group" aria-label="选择常驻人物">
          {people.map((p, i) => <button key={p.slug} title={p.name} aria-pressed={i === index}
            onClick={() => jump.current?.(i)}>
            <img loading="lazy" src={galleryPortrait(p.name)} alt={p.name} />
          </button>)}
        </div>
        <button className="cast-step" onClick={() => jump.current?.((index + 1) % people.length)} aria-label="下一位人物"><Arrow /></button>
      </div>
    </div>
  </section>;
}
