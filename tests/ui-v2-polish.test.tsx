import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { moonViewport } from "../client/src/ui-v2/viewport";
import { MoonWorkspaceHeader, MoonThemeToggle } from "../client/src/ui-v2/Shell";
import { CharacterWorkspaceHeader } from "../client/src/ui-v2/CharacterWorkspace";
import { ArchiveFrame, ArchiveWorkspace } from "../client/src/ui-v2/ArchiveWorkspace";

const noop = () => {};
const has = (w: number, h: number, zoom: number, token: string) => moonViewport(w,h,zoom).tokens.includes(token);

test("Phase 6: desktop and mobile breakpoints follow effective CSS viewport at each zoom", () => {
  assert.deepEqual([moonViewport(1280,800,125).width, moonViewport(1280,800,125).height], [1024,640]);
  assert.ok(has(1280,800,125,"w-min-1001"));
  assert.ok(has(1280,800,125,"h-max-679"));
  assert.equal(has(1280,800,125,"h-min-680"), false);
  assert.ok(has(1200,800,125,"w-max-1000"));
  // The actual preferences expose 90 / 100 / 110 / 120%.
  assert.equal(moonViewport(1080,720,90).width,1200);
  assert.ok(has(1100,740,110,"w-max-1000"));
  assert.ok(has(1200,780,120,"w-max-1000"));
  assert.ok(has(1200,780,120,"h-max-679"));
  assert.equal(has(1200,800,125,"w-min-1001"), false);
  assert.ok(has(390,844,125,"w-max-520"));
  assert.ok(has(390,844,100,"portrait"));
  assert.ok(has(900,700,100,"w-max-900"));
  assert.ok(has(1001,680,100,"w-min-1001"));
  assert.ok(has(1001,680,100,"h-min-680"));
  assert.equal(moonViewport(1280,800,NaN).width,1280);
});

test("Phase 6: all converted CSS breakpoints are supported by the viewport helper", () => {
  const files = ["moon","setup","theatre","theatre-material","theatre-decision","review-workspace","character-workspace","archive-workspace","polish"];
  const all = new Set([...moonViewport(320,400,125).tokens, ...moonViewport(1920,1080,100).tokens]);
  for (const file of files) {
    const css = readFileSync(`client/src/ui-v2/${file}.css`,"utf8");
    for (const [,token] of css.matchAll(/data-moon-viewport~="([^"]+)"/g)) assert.ok(all.has(token), `${file}: unknown breakpoint ${token}`);
  }
  const css = readFileSync("client/src/ui-v2/polish.css","utf8");
  assert.match(css,/zoom:var\(--ui-zoom,1\)/);
  assert.match(css,/height:var\(--moon-viewport-height\)/);
  assert.match(css,/\.moon-workspace-header button:focus-visible/);
  assert.match(css,/prefers-reduced-motion:reduce/);
});

test("Phase 6: catalogue navigation has the same destination order, explicit current page and theme switch", () => {
  const common = { theme:"night" as const, onReturn:noop, onArchive:noop, onCharacters:noop, onStudio:noop, onSettings:noop, onToggleTheme:noop };
  const character = renderToStaticMarkup(<CharacterWorkspaceHeader nav={common}/>);
  const archive = renderToStaticMarkup(<ArchiveFrame nav={{...common,active:true,returnLabel:"剧场大厅"}} busy={false}><div/></ArchiveFrame>);
  for (const html of [character,archive]) {
    const nav = html.match(/<nav[^>]*>(.*?)<\/nav>/)?.[1] ?? "";
    assert.ok(nav.indexOf("剧场大厅") < nav.indexOf("对局档案"));
    assert.ok(nav.indexOf("对局档案") < nav.indexOf("人物志"));
    assert.ok(nav.indexOf("人物志") < nav.indexOf("制作室"));
    assert.match(html,/aria-label="切换到白天主题"/);
    assert.match(html,/全局设置/);
  }
  assert.match(character,/aria-current="page">人物志/);
  assert.match(archive,/aria-current="page">对局档案/);
  const live = renderToStaticMarkup(<MoonWorkspaceHeader theme="day" current="archive" returnLabel="返回剧场" onReturn={noop} onSettings={noop} onToggleTheme={noop} busy/>);
  assert.doesNotMatch(live,/人物志|制作室/);
  assert.match(live,/disabled=""/);
  assert.match(renderToStaticMarkup(<MoonThemeToggle theme="day" onToggle={noop}/>),/切换到夜晚主题/);
});

test("Phase 6: archive loading and failure are distinct from a genuine empty catalogue", () => {
  const props = { records:[], results:{}, busy:false, active:true, onReplay:noop,onResume:noop,onVideo:noop,onReturn:noop,onRetry:noop };
  const loading = renderToStaticMarkup(<ArchiveWorkspace {...props} loadState="loading"/>);
  const error = renderToStaticMarkup(<ArchiveWorkspace {...props} loadState="error"/>);
  const empty = renderToStaticMarkup(<ArchiveWorkspace {...props}/>);
  assert.match(loading,/aria-busy="true"/);
  assert.match(loading,/正在打开档案馆/);
  assert.match(error,/role="alert"/);
  assert.match(error,/重新读取/);
  assert.doesNotMatch(loading+error,/剧场尚未留下档案|暂无对局记录|播放对局/);
  assert.match(empty,/剧场尚未留下档案/);
  assert.doesNotMatch(empty,/重新读取/);
});

test("Phase 6B: phone playback dock stays reachable without occupying short landscape screens", () => {
  for (const zoom of [90,100,110,120]) {
    assert.ok(has(390,844,zoom,"w-max-600"));
    assert.ok(has(390,844,zoom,"h-min-680"));
    assert.equal(has(844,390,zoom,"h-min-680"),false);
  }
  const css = readFileSync("client/src/ui-v2/polish.css","utf8");
  assert.match(css,/\[data-moon-viewport~="w-max-600"\]\[data-moon-viewport~="h-min-680"\][^\n]+\.moon-v2-theatre\[data-material\]\[data-scene\]>\.control-bar\s*\{\s*position:sticky;top:auto;bottom:0;/);
});
