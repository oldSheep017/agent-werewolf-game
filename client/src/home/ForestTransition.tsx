import { useEffect, useRef } from "react";
import { forestRenderer } from "./forest";

export function ForestTransition({ disabled }: { disabled: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const about = document.getElementById("about");
    if (disabled || !about) return;
    let paint: ReturnType<typeof forestRenderer> | undefined;
    let frame = 0;
    function draw() {
      frame = 0;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const t =
        (rect.bottom - about!.getBoundingClientRect().top) / rect.height;
      canvas.style.visibility = t > 0.09 && t < 0.97 ? "visible" : "hidden";
      if (t <= 0.09 || t >= 0.97) return;
      canvas.style.pointerEvents = t > 0.36 && t < 0.7 ? "auto" : "none";
      const cell = Math.max(1.5, rect.width / 680, rect.height / 480);
      const w = Math.round(rect.width / cell),
        h = Math.round(rect.height / cell);
      if (!paint || canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        paint = forestRenderer(canvas);
      }
      paint(t);
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(queue);
    observer.observe(canvas);
    window.addEventListener("scroll", queue, { passive: true });
    queue();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", queue);
      cancelAnimationFrame(frame);
      canvas.style.visibility = "hidden";
    };
  }, [disabled]);
  return (
    <canvas
      ref={ref}
      className="forest-transition"
      aria-hidden="true"
      hidden={disabled}
    />
  );
}
