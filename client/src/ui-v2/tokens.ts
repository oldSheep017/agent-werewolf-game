import type { CSSProperties } from "react";

/** UI 2.0 tokens are deliberately isolated from the live theatre's legacy palette. */
export const moonPalette = {
  day: {
    ground: "#F5EBD9", surface: "#FFFAF0", inset: "#EDE0C9", ink: "#17352F",
    muted: "#51645B", edge: "#D4C6AD", accent: "#805B2B", accentSoft: "#E8D6B2",
    action: "#173F39", onAction: "#FFFAEF", focus: "#126F65", good: "#236649",
    wolf: "#963F42", danger: "#9A302C", private: "#615078", scrim: "#F5EBD9",
  },
  night: {
    ground: "#101B24", surface: "#192B32", inset: "#233940", ink: "#F5EBD9",
    muted: "#C0C9C3", edge: "#425354", accent: "#E0C08B", accentSoft: "#493D2D",
    action: "#E4C48D", onAction: "#182C2D", focus: "#F4D9A6", good: "#84D5A8",
    wolf: "#F2A3A6", danger: "#FFB6AD", private: "#D5C2ED", scrim: "#101B24",
  },
} as const;

export type MoonTheme = keyof typeof moonPalette;
export const moonTypography = {
  body: '"Manrope Variable", "Noto Sans SC Variable", "PingFang SC", "Microsoft YaHei", sans-serif',
  display: '"Noto Serif SC Variable", "Songti SC", "ZCOOL XiaoWei", SimSun, serif',
} as const;

/** Scoped inline properties travel with each future V2 page instead of recolouring V1. */
export function moonThemeStyle(theme: MoonTheme): CSSProperties {
  const palette = moonPalette[theme];
  return {
    ...Object.fromEntries(Object.entries(palette).map(([key, value]) => [`--moon-${key}`, value])),
    "--moon-font-body": moonTypography.body,
    "--moon-font-display": moonTypography.display,
    colorScheme: theme === "day" ? "light" : "dark",
  } as CSSProperties;
}

/** V2 is the default theatre UI; the explicit legacy links remain available. */
export function isMoonV2(search: string): boolean {
  const ui = new URLSearchParams(search).get("ui");
  return ui !== "legacy" && ui !== "v1";
}

/** An explicit direct-to-lobby link suppresses auto-resume without changing preferences. */
export function wantsLobbyAtStartup(search: string): boolean {
  return new URLSearchParams(search).has("lobby");
}

export const legacyTheatreUrl = "/?theater&ui=legacy&lobby";
export const moonTheatreUrl = "/?theater&lobby";

/** Night scene uses the concept's midnight navy and lavender; forced light stays light. */
export function moonNightThemeStyle(theme: MoonTheme): CSSProperties {
  return theme === "day" ? moonThemeStyle(theme) : {
    ...moonThemeStyle(theme),
    "--moon-ground":"#101827", "--moon-surface":"#172235", "--moon-inset":"#111b2c",
    "--moon-edge":"#344258", "--moon-ink":"#f0e9dc", "--moon-muted":"#a9b5ca",
    "--moon-focus":"#d6c1ef", "--moon-private":"#d6c1ef", "--moon-action":"#55476d",
    "--moon-onAction":"#fff7ec", "--moon-wolf":"#eea5ae",
  } as CSSProperties;
}

/** Phase 4C uses the effective UI theme (including explicit light/dark settings),
 * not the game phase, for the upholstery. The stage artwork still follows the
 * actual game phase; lobby, setup, V1 and immersive layouts are unaffected. */
export const theatreMaterials = {
  day: {
    material: "velvet",
    texture: "/ui-v2/materials/velvet.webp",
    cloth: "#174b35", frame: "#306749", recess: "#102f24", ledge: "#25563c",
    console: "#133d2c", ink: "#fff6e4", muted: "#d9e4d4", seam: "#80a68c",
    glint: "#f4e0a7", focus: "#ffe1a3",
    paper: "#f8f0df", paperEdge: "#cfc5ad", paperInk: "#23372f",
  },
  night: {
    material: "baize",
    texture: "/ui-v2/materials/baize.webp",
    cloth: "#172337", frame: "#29394b", recess: "#101b2b", ledge: "#25354b",
    console: "#142033", ink: "#f4eddf", muted: "#c0cada", seam: "#62718a",
    glint: "#b8c9ec", focus: "#e2c8f4",
    paper: "#202b3d", paperEdge: "#3b4a60", paperInk: "#f5eddf",
  },
} as const;

export function moonTheatreThemeStyle(theme: MoonTheme): CSSProperties {
  const m=theatreMaterials[theme];
  return {
    ...moonNightThemeStyle(theme),
    "--moon-cloth-texture": `url("${m.texture}")`,
    "--moon-cloth":m.cloth, "--moon-cloth-frame":m.frame,
    "--moon-cloth-recess":m.recess, "--moon-cloth-ledge":m.ledge,
    "--moon-cloth-console":m.console, "--moon-cloth-ink":m.ink, "--moon-cloth-muted":m.muted,
    "--moon-cloth-seam":m.seam, "--moon-cloth-glint":m.glint, "--moon-cloth-focus":m.focus,
    "--moon-surface":m.paper, "--moon-edge":m.paperEdge, "--moon-ink":m.paperInk,
  } as CSSProperties;
}
