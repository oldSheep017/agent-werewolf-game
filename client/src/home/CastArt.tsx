import { useLayoutEffect, useRef, type ReactNode } from "react";
import { foreground, scenery } from "./cast-environment";
import { paintStars } from "./cast-depth";

export function CastArt({
  slug,
  still,
  children,
  ring,
}: {
  slug: string;
  still: boolean;
  children: ReactNode;
  ring: ReactNode;
}) {
  const scene = useRef<HTMLCanvasElement>(null);
  const stars = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const elapsed = useRef(0);
  useLayoutEffect(() => {
    const sky = stars.current?.getContext("2d");
    if (sky) paintStars(sky, slug);
  }, [slug]);
  useLayoutEffect(() => {
    const layer = scene.current;
    const far = layer?.getContext("2d"),
      near = front.current?.getContext("2d");
    if (!layer || !far || !near) return;
    function draw() {
      for (const ctx of [far!, near!]) {
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        ctx.clearRect(0, 0, 506, 506);
      }
      scenery(far!, slug, elapsed.current);
      foreground(near!, slug, elapsed.current);
    }
    draw();
    if (still) return;
    let frame = 0,
      previous = 0,
      visible = false;
    function tick(now: number) {
      const dt = now - previous;
      if (dt >= 1000 / 24) {
        elapsed.current += dt / 1000;
        previous = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden) {
        previous = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(layer);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      cancelAnimationFrame(frame);
    };
  }, [slug, still]);
  return (
    <>
      <div className="cast-scene">
        <div className="cast-art">{children}</div>
        <canvas
          key={slug}
          ref={scene}
          className="cast-light"
          width={1012}
          height={1012}
          aria-hidden="true"
        />
      </div>
      <canvas
        ref={stars}
        className="cast-stars"
        width={448}
        height={448}
        aria-hidden="true"
      />
      {ring}
      <canvas
        key={slug + "-front"}
        ref={front}
        className="cast-motifs"
        width={1012}
        height={1012}
        aria-hidden="true"
      />
    </>
  );
}
