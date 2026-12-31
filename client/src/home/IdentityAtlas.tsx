import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cardImage, IDENTITY_CARDS, IDENTITY_ORDER } from "../IdentityCards";
import type { Role } from "../../../shared/boards";
import { atlasDepth, drawCard, seats } from "./identity-depth";

const themes: Record<Role, [string, string, string]> = {
  wolf: [
    "#bf3149",
    "#ff9274",
    "M5 29 12 6 10 21Z M13 30 20 2 18 20Z M21 27 28 5 26 19Z",
  ],
  witch: [
    "#127d6e",
    "#83ffbc",
    "M12 3H20M13 3V12L5 24Q4 29 10 29H22Q28 29 27 24L19 12V3M9 19Q13 16 17 19T24 19",
  ],
  seer: [
    "#6741bc",
    "#dbc3ff",
    "M1 16Q16 -2 31 16Q16 34 1 16ZM11 16A5 5 0 1 0 21 16A5 5 0 1 0 11 16M16 1V5M16 27V31",
  ],
  villager: [
    "#aa661b",
    "#ffdb6f",
    "M16 31V9M16 25Q6 25 6 16Q16 19 16 25M16 18Q6 18 6 8Q16 11 16 18M16 25Q26 25 26 16Q16 19 16 25M16 18Q26 18 26 8Q16 11 16 18M16 11Q11 7 16 1Q21 7 16 11",
  ],
  guard: [
    "#366ab1",
    "#b6ebff",
    "M16 2L28 7V14Q28 24 16 30Q4 24 4 14V7ZM16 7V24M10 13H22",
  ],
  hunter: [
    "#ad4921",
    "#ffc185",
    "M5 16A11 11 0 1 0 27 16A11 11 0 1 0 5 16M16 0V12M16 20V32M0 16H12M20 16H32",
  ],
  fool: [
    "#ac7247",
    "#ffcf90",
    "M16 1 22 10 16 19 10 10ZM8 14 13 22 8 30 3 22ZM24 14 29 22 24 30 19 22Z",
  ],
  wolfKing: [
    "#8f2340",
    "#d5efff",
    "M2 9 10 15 16 3 22 15 30 9 26 24H6ZM7 28H25M16 15V20",
  ],
};

function Astrolabe() {
  return (
    <svg
      className="atlas-dial"
      viewBox="-250 -250 500 500"
      fill="none"
      stroke="currentColor"
      strokeWidth=".65"
      aria-hidden="true"
    >
      {[159, 173, 211, 216, 237, 240].map((r) => (
        <circle key={r} r={r} />
      ))}
      <circle r="230" strokeDasharray=".9 5.12" strokeWidth="5" />
      {Array.from({ length: 12 }, (_, i) => (
        <g key={i} transform={`rotate(${i * 30})`}>
          <path d="M0 -211L86 -149L0 -159L-86 -149Z M0 -239V-214 M-4 -226H4" />
          <path
            d="M0 -208 Q1 -195 8 -193 Q1 -191 0 -178 Q-1 -191 -8 -193 Q-1 -195 0 -208"
            fill="currentColor"
          />
          <circle cy="-211" r="2.5" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}

function Sky({ role }: { role: Role }) {
  return (
    <div className="atlas-sky" aria-hidden="true">
      <div className="atlas-stars" />
      <div className="atlas-aura" />
      <Astrolabe />
      <div className="atlas-eclipse" />
      <div key={role} className="atlas-dust">
        {Array.from({ length: 32 }, (_, i) => (
          <i
            key={i}
            style={{
              left: ((i * 37) % 100) + "%",
              top: ((i * 53) % 98) + "%",
              animationDelay: -i * 0.83 + "s",
              animationDuration: 4 + (i % 7) + "s",
            }}
          />
        ))}
      </div>
    </div>
  );
}

export function IdentityAtlas({ still }: { still: boolean }) {
  const root = useRef<HTMLElement>(null);
  const [positions, setPositions] = useState(seats);
  const index = positions.indexOf(0);
  const role = IDENTITY_ORDER[index];
  const { name, camp, summary } = IDENTITY_CARDS[role];
  const [aura, accent, icon] = themes[role];
  useLayoutEffect(() => {
    const el = root.current!;
    if (still) return;
    let frame = 0;
    let outside = false;
    function update() {
      frame = 0;
      const { top, bottom } = el.getBoundingClientRect();
      const hidden = top >= window.innerHeight || bottom <= 0;
      if (hidden && outside) return;
      outside = hidden;
      el.toggleAttribute("data-outside", hidden);
      const { spread, flip, depth } = atlasDepth(
        top,
        bottom,
        window.innerHeight,
      );
      el.style.setProperty("--fan", String(spread));
      el.style.setProperty("--reveal", String(flip));
      el.style.setProperty("--distance", String(depth));
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    const resize = new ResizeObserver(queue);
    resize.observe(el);
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    update();
    return () => {
      el.removeAttribute("data-outside");
      resize.disconnect();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(frame);
    };
  }, [still]);
  function select(i: number) {
    const el = root.current;
    if (el && !still && Number(el.style.getPropertyValue("--reveal")) < 1) {
      el.scrollIntoView({ block: "start", behavior: "smooth" });
    }
    setPositions((old) => drawCard(old, i));
  }
  return (
    <section
      id="roles"
      ref={root}
      aria-labelledby="atlas-title"
      data-role={role}
      data-still={still || undefined}
      style={{ "--aura": aura, "--accent": accent } as CSSProperties}
    >
      <div className="atlas-layout">
        <div className="atlas-heading">
          <h2 id="atlas-title">身份图鉴</h2>
          <span>IDENTITIES</span>
          <b>{String(index + 1).padStart(2, "0")} / 08</b>
        </div>
        <div className="atlas-stage">
          <Sky role={role} />
          <div className="atlas-deck">
            {IDENTITY_ORDER.map((key, i) => {
              const seat = positions[i];
              const count = seat < 0 ? 3 : 4;
              const offset =
                seat === 0
                  ? 0
                  : Math.sign(seat) * (0.26 + (0.74 * Math.abs(seat)) / count);
              return (
                <button
                  key={key}
                  className="atlas-slot"
                  aria-label={"抽取" + IDENTITY_CARDS[key].name + "身份牌"}
                  tabIndex={-1}
                  aria-pressed={!seat}
                  onClick={() => select(i)}
                  style={
                    {
                      "--x": offset,
                      "--y": offset ** 2,
                      zIndex: seat ? 6 - Math.abs(seat) : 10,
                    } as CSSProperties
                  }
                >
                  <span className="atlas-turn">
                    <span className="atlas-back">
                      <svg
                        viewBox="0 0 200 300"
                        aria-hidden="true"
                        stroke="currentColor"
                        fill="none"
                      >
                        <path d="M8 8H192V292H8Z M8 69L69 8M131 8L192 69M8 231L69 292M131 292L192 231M100 23L184 150L100 277L16 150Z" />
                        {[0, 180].map((angle) => (
                          <g key={angle} transform={`rotate(${angle} 100 150)`}>
                            <path
                              d="M24 15Q25 23 32 24Q25 25 24 33Q23 25 16 24Q23 23 24 15M176 15Q177 23 184 24Q177 25 176 33Q175 25 168 24Q175 23 176 15"
                              fill="currentColor"
                            />
                            <path
                              d="M20 70V228M180 70V228"
                              strokeDasharray="1 6"
                            />
                            <circle cx="100" cy="39" r="5" />
                          </g>
                        ))}
                        <circle cx="100" cy="150" r="65" />
                        <circle
                          cx="100"
                          cy="150"
                          r="59"
                          strokeWidth="4"
                          strokeDasharray="1 4"
                        />
                        <path
                          d="M112 110A42 42 0 1 0 137 169A38 38 0 0 1 112 110"
                          fill="currentColor"
                        />
                      </svg>
                    </span>
                    <span className="atlas-face">
                      <img
                        src={cardImage(key)}
                        alt={IDENTITY_CARDS[key].name + "身份牌"}
                        loading="lazy"
                      />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <article className="atlas-copy" aria-live="polite" aria-atomic="true">
          <div key={role}>
            <h3>
              {name}
              <span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 32 32"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <path d={icon} />
                </svg>
                {camp}
              </span>
            </h3>
            <p>{summary}</p>
          </div>
        </article>
        <div className="atlas-picks" role="group" aria-label="选择身份">
          {IDENTITY_ORDER.map((key, i) => (
            <button
              key={key}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              <img loading="lazy" src={cardImage(key)} alt="" />
              {IDENTITY_CARDS[key].name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
