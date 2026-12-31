import { useEffect, useRef } from "react";
import { dither, drawParticles, frameRect, shade, threshold } from "./dither";
import { drawSceneAccents, prepareLighting } from "./hero-motion";
import { depthComposer, heroOffsets } from "./hero-depth";
import { scenes } from "./Scenery";

export function HeroArt({ scene, still, clean }: { scene: number; still: boolean; clean: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const clock = useRef(0);
  const syncMotion = useRef<(() => void) | null>(null);
  const paused = useRef(still);
  useEffect(() => {
    paused.current = still;
    syncMotion.current?.();
  }, [still]);
  const previous = useRef<{ index: number; frame: ImageData } | null>(null);

  useEffect(() => {
    const surface = canvas.current!;
    const ctx = surface.getContext("2d", { alpha: false, willReadFrequently: true });
    if (!ctx) return;
    const image = new Image();
    const portrait = matchMedia("(max-aspect-ratio: 11/10)");
    let timer: number | undefined;
    let ready = false;
    let visible = true;
    let paint: (() => void) | undefined;
    const hero = surface.parentElement!;
    let raf = 0;
    let composite: (() => void) | undefined;
    const scroll = () => {
      if (raf || !visible || paused.current || clean) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        composite?.();
      });
    };
    const sync = () => {
      window.clearInterval(timer);
      if (!paint || !visible || document.hidden) return;
      if (paused.current) { composite?.(); return; }
      scroll();
      let last = performance.now();
      timer = window.setInterval(() => {
        const now = performance.now();
        clock.current += Math.min(.16, (now - last) / 1000);
        last = now;
        paint?.();
      }, 80);
    };
    syncMotion.current = sync;

    const render = () => {
      window.clearInterval(timer);
      if (!ready) return;
      const { clientWidth: w, clientHeight: h } = surface;
      if (!w || !h) return;
      const cell = w < 1024 ? 1 : Math.max(2, Math.round(w / 800));
      const width = surface.width = Math.round(w / cell);
      const height = surface.height = Math.round(h / cell);
      const box = frameRect(width, height, portrait.matches);
      ctx.fillStyle = "#060919";
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, box.x, box.y, box.w, box.h);
      shade(ctx, portrait.matches, scene === 0, clean);
      const frame = ctx.getImageData(0, 0, width, height);
      const illuminate = prepareLighting(frame.data, width, box, scene);
      dither(frame.data, width);
      const old = previous.current;
      previous.current = { index: scene, frame };
      const dissolve = !paused.current && old && old.index !== scene &&
        old.frame.width === width && old.frame.height === height ? old.frame : null;
      const compose = depthComposer(ctx, box, scene);
      let current = frame;
      composite = () => {
        const distance = clean || paused.current ? 0 : Math.max(0, -hero.getBoundingClientRect().top);
        const offsets = heroOffsets(distance * height / h, box.h, portrait.matches);
        compose(current, offsets);
        drawSceneAccents(ctx, { ...box, y: box.y + offsets.sky }, scene, clock.current, offsets.cast - offsets.sky);
        drawParticles(ctx, clock.current, offsets.leaves);
      };
      let step = 0;
      paint = () => {
        illuminate(clock.current);
        // Replace four of the sixteen threshold ranks per tick. Neither
        // scene is alpha-blended and the static art isn't reprocessed.
        if (dissolve && !paused.current && step < 4) {
          const from = new Uint32Array(dissolve.data.buffer);
          const to = new Uint32Array(frame.data.buffer);
          const progress = ++step / 4;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              const i = y * width + x;
              if (threshold(x, y) < progress) from[i] = to[i];
            }
          }
          current = dissolve;
        } else current = frame;
        composite?.();
      };
      paint();
      sync();
    };
    image.onload = () => { ready = true; render(); };
    image.src = scenes[scene].src;
    const resize = new ResizeObserver(render);
    resize.observe(surface);
    window.addEventListener("scroll", scroll, { passive: true });
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(surface);
    portrait.addEventListener("change", render);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", scroll);
      image.onload = null;
      resize.disconnect();
      observer.disconnect();
      syncMotion.current = null;
      portrait.removeEventListener("change", render);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [scene, clean]);

  return <canvas className="landscape" ref={canvas} aria-hidden="true">
    <img src={scenes[scene].src} alt="" fetchPriority="high" />
  </canvas>;
}

export function HeroTitle() {
  const canvas = useRef<HTMLCanvasElement>(null);
  return <h1>
    <img src="/premiere/title.webp" width="1320" height="443" alt="月下疑局" onLoad={event => {
      const target = canvas.current!;
      const ctx = target.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(event.currentTarget, 0, 0, target.width, target.height);
      const pixels = ctx.getImageData(0, 0, target.width, target.height);
      dither(pixels.data, target.width);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const rank = threshold((i / 4) % target.width, Math.floor(i / (4 * target.width)));
        pixels.data[i+3] = pixels.data[i+3] / 255 > rank ? 255 : 0;
      }
      ctx.putImageData(pixels, 0, 0);
      target.hidden = false;
      event.currentTarget.style.opacity = "0";
    }}/>
    <canvas ref={canvas} width="264" height="89" aria-hidden="true" hidden />
  </h1>;
}
