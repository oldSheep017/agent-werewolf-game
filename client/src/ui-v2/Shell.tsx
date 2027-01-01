import type { ButtonHTMLAttributes, ReactNode } from "react";
import { legacyTheatreUrl, moonThemeStyle, type MoonTheme } from "./tokens";

export type MoonDestination = "lobby" | "archive" | "characters" | "studio";
export type MoonUtility = "data" | "config" | "settings" | "rules";

export const moonDestinations: readonly [MoonDestination, string][] = [
  ["lobby", "剧场大厅"], ["archive", "对局档案"], ["characters", "人物志"], ["studio", "制作室"],
];

export function MoonButton({ variant = "secondary", className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" }) {
  return <button {...props} type={type} className={`moon-button moon-button--${variant} ${className}`.trim()} />;
}

export function MoonThemeToggle({ theme, onToggle, disabled }: { theme: MoonTheme; onToggle: () => void; disabled?: boolean }) {
  const label = theme === "night" ? "切换到白天主题" : "切换到夜晚主题";
  return <button type="button" className="moon-theme-toggle" disabled={disabled} onClick={onToggle} aria-label={label} title={label}>
    <span aria-hidden="true" className="moon-theme-symbol">{theme === "night" ? "☾" : "☀"}</span>
    <span aria-hidden="true" className="moon-theme-track"><i /></span>
  </button>;
}

/** The two catalogue workspaces share the lobby's destination order and controls.
 * Live theatre archive can expose only its valid return destination. */
export function MoonWorkspaceHeader({ theme, current, returnLabel, returnAriaLabel, onReturn, onSettings, onArchive, onCharacters, onStudio, onToggleTheme, busy }: {
  theme: MoonTheme; current: "archive" | "characters"; returnLabel: string; returnAriaLabel?: string;
  onReturn: () => void; onSettings: () => void; onArchive?: () => void; onCharacters?: () => void;
  onStudio?: () => void; onToggleTheme?: () => void; busy?: boolean;
}) {
  const actions = { lobby: onReturn, archive: onArchive, characters: onCharacters, studio: onStudio };
  return <header className="moon-workspace-header">
    <button className="moon-workspace-brand" disabled={busy} onClick={onReturn} type="button" aria-label={returnAriaLabel ?? returnLabel}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m15 5-7 7 7 7" strokeLinecap="round" strokeLinejoin="round"/></svg>
      <img src="/icons/moon-wolf-title.webp" alt="月下疑局"/>
    </button>
    <nav aria-label="全局导航">
      {moonDestinations.map(([key, label]) => key === current
        ? <span key={key} aria-current="page">{label}</span>
        : actions[key] && <button key={key} type="button" disabled={busy} onClick={actions[key]}>{key === "lobby" ? returnLabel : label}</button>)}
    </nav>
    <div className="moon-workspace-tools">
      {onToggleTheme && <MoonThemeToggle theme={theme} onToggle={onToggleTheme} disabled={busy}/>}
      <button type="button" disabled={busy} onClick={onSettings}>全局设置</button>
    </div>
  </header>;
}

export function MoonShell({ theme, current, onNavigate, onUtility, onToggleTheme, backdrop, children }: {
  theme: MoonTheme;
  current: MoonDestination;
  onNavigate: (destination: MoonDestination) => void;
  onUtility: (utility: MoonUtility) => void;
  onToggleTheme: () => void;
  backdrop?: ReactNode;
  children: ReactNode;
}) {
  return <div className={"moon-shell" + (backdrop ? " moon-shell--scenic" : "")} data-moon-theme={theme} data-ui="moon-v2" style={moonThemeStyle(theme)}>
    {backdrop}
    <a className="moon-skip" href="#moon-content">跳到主要内容</a>
    <header className="moon-header">
      <button type="button" className="moon-brand" onClick={() => onNavigate("lobby")} aria-label="月下疑局 · 回到剧场大厅">
        <img src="/favicon.png" alt="" width="38" height="38" />
        <span>月下疑局</span>
      </button>
      <nav aria-label="全局导航" className="moon-primary-nav">
        {moonDestinations.map(([key, label]) => <button type="button" key={key} onClick={() => onNavigate(key)}
          aria-current={current === key ? "page" : undefined}>{label}</button>)}
      </nav>
      <div className="moon-header-tools">
        <MoonThemeToggle theme={theme} onToggle={onToggleTheme}/>
        <button type="button" onClick={() => onUtility("settings")}>全局设置</button>
        <a href="/">官网 <span aria-hidden="true">↗</span></a>
      </div>
    </header>
    <main className="moon-content" id="moon-content" tabIndex={-1}>{children}</main>
    <footer className="moon-footer">
      <nav aria-label="剧场辅助功能">
        <a className="moon-mobile-site" href="/">官网</a>
        <a href="/#guide">观战指南</a>
        <button type="button" onClick={() => onUtility("rules")}>游戏规则</button>
        <button type="button" onClick={() => onUtility("config")}>模型接入</button>
        <button type="button" onClick={() => onUtility("data")}>数据管理</button>
      </nav>
      <a className="moon-legacy-link" href={legacyTheatreUrl}>旧版界面</a>
    </footer>
  </div>;
}
