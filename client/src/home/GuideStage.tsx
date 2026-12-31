import {
  useLayoutEffect,
  useRef,
  type ReactNode,
  type CSSProperties,
} from "react";
import { guideDepth } from "./guide-depth";

// A pair of mirrored wings. Folds converge at the braid and flare again below it.
function Drapery() {
  return (
    <svg
      className="guide-wing"
      viewBox="0 0 360 900"
      preserveAspectRatio="none"
    >
      <path fill="#320e22" d="M0 0H360Q303 355 126 516Q152 685 208 900H0Z" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const x = i * 44,
          y = i * 15,
          z = i * 25;
        return (
          <g key={i}>
            <path
              fill={i % 3 === 1 ? "#80132c" : "#66112a"}
              d={`M${x} 0h42 Q${x * 0.9 + 39} 340 ${y + 14} 516 Q${y + 18} 650 ${z + 24} 900h-23 Q${y + 3} 657 ${y} 516 Q${x * 0.87} 274 ${x} 0`}
            />
            <path
              fill="#aa2034"
              d={`M${x + 7} 0h21 Q${x * 0.86 + 23} 295 ${y + 3} 509 Q${x * 0.84 + 12} 258 ${x + 7} 0M${y + 4} 541 Q${y + 15} 644 ${z + 14} 900h-9Z`}
            />
            <path
              fill="#dd3b3a"
              d={`M${x + 10} 0h7 Q${x * 0.89 + 10} 216 ${y + 9} 407 Q${x * 0.91} 184 ${x + 10} 0`}
            />
            <path
              fill="#400b20"
              d={`M${x + 43} 0 Q${x * 0.92 + 41} 350 ${y + 14} 515 Q${x * 0.92 + 25} 327 ${x + 43} 0`}
            />
          </g>
        );
      })}
      <g fill="none" stroke="#e6a450">
        <path strokeWidth="6" d="M351 0Q293 350 118 516Q145 685 199 900" />
        <path strokeWidth="2" d="M343 0Q285 347 111 513Q137 685 191 900" />
      </g>
    </svg>
  );
}
function Wings() {
  return (
    <div className="guide-wing-wrap">
      <Drapery />
      <svg className="guide-braid" viewBox="0 0 170 210" fill="none">
        <path stroke="#4d1a21" strokeWidth="19" d="M-10 16Q69 60 122 22" />
        <path stroke="#c48131" strokeWidth="13" d="M-10 16Q69 60 122 22" />
        <path
          stroke="#ffdf87"
          strokeWidth="10"
          strokeDasharray="3 5"
          d="M-10 16Q69 60 122 22"
        />
        <path stroke="#ebad50" strokeWidth="5" d="M112 22Q148 21 138 93" />
        <path
          fill="#c47b2c"
          stroke="#4b1822"
          strokeWidth="3"
          d="M137 87Q111 114 118 165Q141 178 166 161Q148 137 151 108Z"
        />
        <path
          fill="#ffe294"
          d="M135 102L125 161L133 164Z M139 110L140 164L147 162Z"
        />
        <circle
          cx="138"
          cy="94"
          r="12"
          fill="#efb54d"
          stroke="#692d1c"
          strokeWidth="3"
        />
        <circle cx="134" cy="90" r="4" fill="#fff1ae" />
      </svg>
    </div>
  );
}

export function GuideStage({
  still,
  children,
}: {
  still: boolean;
  children: ReactNode;
}) {
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = section.current!;
    if (still) return;
    let frame = 0;
    const header = document.querySelector("header")!;
    function update() {
      frame = 0;
      const { top, bottom } = el.getBoundingClientRect();
      const viewport = window.innerHeight;
      if (top >= viewport || bottom <= 0) {
        el.setAttribute("data-away", "");
        return;
      }
      el.removeAttribute("data-away");
      const state = guideDepth(
        top,
        viewport,
        header.getBoundingClientRect().height,
      );
      for (const [key, value] of Object.entries(state))
        el.style.setProperty("--" + key, value.toFixed(4));
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    const observer = new ResizeObserver(queue);
    observer.observe(el);
    observer.observe(header);
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      el.removeAttribute("data-away");
    };
  }, [still]);
  return (
    <section
      id="guide"
      ref={section}
      data-still={still || undefined}
      aria-labelledby="guide-title"
    >
      <div className="guide-scene" aria-hidden="true">
        <img
          className="guide-house"
          loading="lazy"
          src="/stage/auditorium.webp"
          alt=""
        />
        <div className="guide-lights">
          <i />
          <i />
          <b />
        </div>
        <div className="guide-motes">
          {Array.from({ length: 36 }, (_, i) => (
            <i
              key={i}
              style={
                {
                  left: 12 + ((i * 43) % 76) + "%",
                  top: 4 + ((i * 37) % 93) + "%",
                  animationDelay: -i * 1.7 + "s",
                  animationDuration: 6 + (i % 7) + "s",
                } as CSSProperties
              }
            />
          ))}
        </div>
        <div className="guide-shadow" />
      </div>
      <div className="guide-program">{children}</div>
      <div className="guide-curtains" aria-hidden="true">
        <Wings />
        <Wings />
      </div>
    </section>
  );
}
