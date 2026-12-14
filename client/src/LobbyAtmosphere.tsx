import { useEffect, useRef } from "react";

const tau = Math.PI * 2;
const lamps = [[182,143],[168,175],[151,185],[124,193],[115,207],[100,220],[81,224],[63,237]];
const stars = Array.from({ length: 44 }, (_, i) => ({
  x: (i * 83.7) % 215, y: 3 + (i * 37.1) % 92, phase: i * 2.39
}));

export function LobbyAtmosphere({ motion, daylight }: { motion: string; daylight: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || motion === "off") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const art = canvas.parentElement!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const poster = matchMedia("(max-width:940px), (max-aspect-ratio:6/5)");
    const full = motion === "full";
    let frame = 0, last = 0, t = 0;
    let targetX = 0, targetY = 0, dx = 0, dy = 0;

    // Anchor light sources in a 480-unit preview of the original 1672 × 941 painting.
    function resize() {
      const { clientWidth: width, clientHeight: height } = canvas!;
      if (!width || !height) return;
      const ratio = Math.min(devicePixelRatio, 1.5, 2048 / Math.max(width, height));
      canvas!.width = Math.round(width * ratio);
      canvas!.height = Math.round(height * ratio);
      const h = 480 * 941 / 1672;
      const scale = poster.matches ? height / h : Math.max(width / 480, height / h);
      const x = (width - 480 * scale) * (poster.matches ? 1 : .79);
      const y = poster.matches ? 0 : (height - h * scale) * .18;
      ctx!.setTransform(scale * ratio, 0, 0, scale * ratio, x * ratio, y * ratio);
    }

    function glow(x: number, y: number, radius: number, color: string, alpha: number) {
      const gradient = ctx!.createRadialGradient(x,y,0,x,y,radius);
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, color + "00");
      ctx!.globalAlpha = alpha;
      ctx!.fillStyle = gradient;
      ctx!.fillRect(x-radius,y-radius,radius*2,radius*2);
    }

    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      if (now - last < (full ? 32 : 80)) return;
      t += Math.min((now-last)/1000, .12);
      last = now;
      dx += (targetX-dx)*.07;
      dy += (targetY-dy)*.07;
      if (full && (dx || dy || art.style.transform)) {
        // Leave 2.5% overscan on each edge for up to 2% of camera travel.
        art.style.transform = `translate3d(${-dx/3}%, ${-dy/2}%, 0) scale(1.05)`;
      }
      ctx!.clearRect(-1,-1,482,273);
      ctx!.globalCompositeOperation = "lighter";
      if (daylight) {
        // Sun through the maple canopy, then a glint on the brooch and wheat.
        glow(373,16,54,"#ffdd86",.22+.12*Math.sin(t*.87));
        glow(271,120,7,"#ffcf62",.27+.24*Math.cos(t*1.45));
        glow(397,190,26,"#ffe37a",.09+.07*Math.sin(t*1.3));
        if (!full) return;
        for (let i=0; i<38; i++) {
          const p = (t/(9+i%7)+i/38)%1;
          const x = (i*149)%480 + 35*p + 5*Math.sin(t*.8+i);
          const y = 276 - p*(72+i%6*14) + 4*Math.cos(t+i);
          glow(x+dx*.4,y+dy*.4,1+i%3*.42,"#fff4b5",.76*Math.sin(p*Math.PI));
        }
      } else {
        glow(345,42,59,"#ffd796",.14+.07*Math.sin(t*.83));
        glow(334,215,31,"#42beff",.31+.15*Math.sin(t*1.8));
        glow(301,52,4,"#ff3115",.48+.26*Math.sin(t*1.3));
        glow(387,108,10,"#5affac",.22+.12*Math.sin(t*2));
        lamps.forEach(([x,y],i) => glow(x,y,3,"#ffac42",.34+.15*Math.sin(t*3+i)+.09*Math.sin(t*6+i*3)));
        for (const {x,y,phase} of stars) {
          glow(x+dx*.12,y+dy*.12,1.1,"#fff4dc",.35+.32*Math.sin(phase+t*(1.2+x/175)));
        }
        if (!full) return;
        for (let i=0; i<24; i++) {
          const a = i*2.4+t*(.55+i%3*.22);
          const r = 9+i%10;
          glow(334+r*Math.cos(a),215+r*.8*Math.sin(a),1.6,"#acffff",.55+.4*Math.sin(a*3));
          const p = (t*.23+i/24)%1;
          glow(387+3*Math.sin(p*7+t+i)-p*4,103-p*19,1.2,"#92ffbb",.52*Math.sin(p*Math.PI));
        }
      }
      ctx!.globalCompositeOperation = "source-over";
      for (let i=0; i<13; i++) {
        const depth = .48+(i%4)*.21;
        const p = (t*depth/21+i/13)%1;
        const a = t*1.4+i*19;
        const x = (i*137+152)%476+48-107*p+10*Math.sin(a*.56)+dx*depth;
        const y = p*294-12+dy*depth;
        ctx!.save();
        ctx!.translate(x,y);
        ctx!.rotate(.65+.8*Math.sin(a*.7));
        ctx!.scale(depth,depth*(.2+.8*Math.abs(Math.cos(a))));
        ctx!.globalAlpha = Math.min(1,p*12,(1-p)*12)*.78;
        ctx!.fillStyle = daylight ? (i%2 ? "#ffb21c" : "#e7681c") : (i%2 ? "#ffd471" : "#f3ac42");
        ctx!.beginPath();
        ctx!.moveTo(-3,0);
        ctx!.quadraticCurveTo(0,-2.6,3,0);
        ctx!.quadraticCurveTo(0,2,-3,0);
        ctx!.fill();
        ctx!.restore();
      }
    }

    function center() {
      targetX = targetY = 0;
    }
    function sync() {
      center();
      dx = dy = 0;
      art.style.transform = "";
      cancelAnimationFrame(frame);
      resize();
      if (!document.hidden && !reduced.matches) frame = requestAnimationFrame(draw);
    }
    function move(e: PointerEvent) {
      if (e.pointerType !== "mouse") return;
      targetX = (e.clientX/innerWidth-.5)*12;
      targetY = (e.clientY/innerHeight-.5)*7;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    poster.addEventListener("change", sync);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    if (full) window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", center);
    window.addEventListener("blur", center);
    sync();
    return () => {
      cancelAnimationFrame(frame);
      art.style.transform = "";
      document.documentElement.removeEventListener("pointerleave", center);
      window.removeEventListener("blur", center);
      observer.disconnect();
      poster.removeEventListener("change", sync);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pointermove", move);
    };
  }, [motion, daylight]);
  return <div className="lobby-art" aria-hidden="true">
    {motion !== "off" && <canvas ref={ref} className="lobby-atmosphere" />}
  </div>;
}
