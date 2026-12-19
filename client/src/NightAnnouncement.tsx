import type { HostCue, NightIcon } from "../../shared/night-host";
import "./night-announcement.css";

const labels: Record<NightIcon, string> = {
  moon: "入夜",
  sun: "破晓",
  wolf: "狼人",
  attack: "狼人 · 袭击",
  witch: "女巫",
  antidote: "女巫 · 解药",
  poison: "女巫 · 毒药",
  seer: "预言家",
  guard: "守卫",
};

export function NightMedallion({
  icon,
  className = "",
}: {
  icon: NightIcon;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={"night-medallion " + className}
      data-icon={icon}
    />
  );
}

export function NightAnnouncement({
  line,
  motion,
}: {
  line: HostCue;
  motion: string;
}) {
  const icon = line.icon ?? line.role ?? (line.phase === "dawn" ? "sun" : "moon");
  return (
    <div
      className="night-call"
      data-phase={line.phase}
      data-motion={motion}
      role="status"
      aria-live="polite"
    >
      <div className="night-call-seal">
        <NightMedallion icon={icon} />
      </div>
      <div className="night-call-script">
        <small>
          第 {line.round} 夜　✦　{labels[icon]}
          {line.phase === "result" ? " · 结果" : ""}
        </small>
        <strong>{line.text.replace(/。$/, "")}</strong>
        {line.silent && <span>配音暂不可用</span>}
      </div>
    </div>
  );
}
