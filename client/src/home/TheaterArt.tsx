import { useEffect, useRef } from "react";
import { cardImage } from "../IdentityCards";
import { moonlightProgress, paintTheater, theaterDepth } from "./theater-depth";

export function TheaterArt({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const image = stage.current!;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const grain = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    if (!ctx || !grain) return;
    let frame = 0;
    let visible = false;
    const cards = [new Image(), new Image()];
    function draw() {
      frame = 0;
      if (!visible || !image.naturalWidth || !ctx || !grain) return;
      const { width, height, top } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const size = Math.min(1536, Math.round(width * window.devicePixelRatio));
      const grid = Math.min(560, Math.round(width / 1.45));
      if (grain.canvas.width !== grid) {
        grain.canvas.width = grid;
        grain.canvas.height = Math.round(grid * 0.75);
      }
      if (canvas.width !== size) {
        canvas.width = size;
        canvas.height = Math.round(size * 0.75);
      }
      const depth = theaterDepth(
        still ? (innerHeight - height) / 2 : top,
        height,
        innerHeight,
      );
      paintTheater(
        ctx,
        image,
        cards,
        depth,
        grain,
        still ? 1 : moonlightProgress(top, height, innerHeight),
      );
      image.style.visibility = "hidden";
    }
    function queue() {
      if (visible && !frame) frame = requestAnimationFrame(draw);
    }
    const resize = new ResizeObserver(queue);
    resize.observe(canvas);
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible) {
          if (!cards[0].src) {
            cards[0].src = cardImage("seer");
            cards[1].src = cardImage("wolf");
          }
          if (!still)
            window.addEventListener("scroll", queue, { passive: true });
          queue();
        } else window.removeEventListener("scroll", queue);
      },
      { rootMargin: "160px" },
    );
    observer.observe(canvas);
    const assets = [image, ...cards];
    assets.forEach((asset) => asset.addEventListener("load", queue));
    return () => {
      observer.disconnect();
      resize.disconnect();
      assets.forEach((asset) => asset.removeEventListener("load", queue));
      window.removeEventListener("scroll", queue);
      cancelAnimationFrame(frame);
    };
  }, [still]);
  return (
    <div
      className="plate"
      role="img"
      aria-label="月下的村庄和烛光圆桌，预言家与狼人身份牌在前景交叠"
    >
      <img ref={stage} loading="lazy" src="/stage/night.webp" alt="" />
      <canvas ref={ref} aria-hidden="true" />
    </div>
  );
}
