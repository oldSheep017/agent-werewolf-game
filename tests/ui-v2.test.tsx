import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { isMoonV2, moonPalette, moonThemeStyle, wantsLobbyAtStartup } from "../client/src/ui-v2/tokens";
import { archiveCover, LobbyV2, LobbyV2View, lobbyArt, recentMatches, type LobbyV2Props } from "../client/src/ui-v2/Lobby";
import { ArchivePanel, type RecordItem } from "../client/src/Recovery";
import { lobbyDemoSetup, lobbyMatch, lobbyMatchPhase, lobbyMatchTitle } from "../client/src/ui-v2/match";
import { defaults as preferences } from "../client/src/preferences";

function luminance(hex: string) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
    .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
}
function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
}

test("UI 2.0 is the default theatre entry; explicit legacy fallback remains", () => {
  for (const value of ["", "?theater", "?theater&ui=v2", "?theater&ui=v20", "?theater&lobby"]) assert.equal(isMoonV2(value), true);
  for (const value of ["?theater&ui=legacy", "?theater&ui=v1", "?theater&ui=legacy&lobby"]) assert.equal(isMoonV2(value), false);
  assert.equal(wantsLobbyAtStartup("?theater&lobby"), true);
  assert.equal(wantsLobbyAtStartup("?theater&ui=legacy&lobby"), true);
  assert.equal(wantsLobbyAtStartup("?theater"), false);
});

test("day and night semantic tokens carry sufficient normal-text contrast", () => {
  for (const [theme, p] of Object.entries(moonPalette)) {
    for (const [fg, bg] of [[p.ink, p.ground], [p.muted, p.ground], [p.ink, p.surface], [p.muted, p.surface], [p.onAction, p.action], [p.accent, p.ground], [p.good, p.surface], [p.wolf, p.surface], [p.danger, p.surface], [p.private, p.surface]]) {
      assert.ok(contrast(fg, bg) >= 4.5, `${theme}: ${fg}/${bg} has contrast ${contrast(fg, bg).toFixed(2)}`);
    }
  }
  assert.equal(moonThemeStyle("day").colorScheme, "light");
  assert.equal(moonThemeStyle("night").colorScheme, "dark");
});

const noop = () => {};
const defaults: LobbyV2Props = { theme: "day", motion: "off", modal: null, busy: false, quickMode: "demo", onToggleTheme: noop, onModal: noop, onStart: noop, onStartDemo: noop, onOpenArchive: noop, onOpenStudio: noop, onOpenRecord: noop };

test("V2 lobby exposes actual entry points and makes model mode distinct from demo", () => {
  const html = renderToStaticMarkup(<LobbyV2 {...defaults} />);
  assert.match(html, /data-moon-theme="day"/);
  assert.match(html, /剧场大厅/);
  assert.match(html, /人物志/);
  assert.match(html, /对局档案/);
  assert.match(html, /制作室/);
  assert.match(html, /模型接入/);
  assert.match(html, /数据管理/);
  assert.match(html, /全局设置/);
  assert.match(html, /游戏规则/);
  assert.match(html, /观看演示局/);
  assert.match(html, /不调用模型接口/);
  assert.match(html, /配置新对局/);
  assert.match(html, /正在读取本机档案/);
  assert.match(html, /href="\/\?theater&amp;ui=legacy&amp;lobby"/);
  const live = renderToStaticMarkup(<LobbyV2 {...defaults} theme="night" modal="characters" busy onReturnLive={noop} quickMode="model" />);
  assert.match(live, /data-moon-theme="night"/);
  assert.match(live, /正在入席/);
  assert.match(live, /使用已配置模型/);
  assert.match(live, /快速 AI 对局/);
  assert.match(live, /配置新对局/);
  assert.match(live, /aria-current="page">人物志/);
  assert.match(live, /disabled=""/);
  assert.match(live, /演示局 · 6 人入门局 · 不调用模型接口/);
});

test("recent match selector sorts a copy and never fabricates extra archive entries", () => {
  const records: RecordItem[] = [3, 1, 4, 2].map(i => ({ id: String(i), createdAt: `2026-12-0${i}T00:00:00Z`, round: i, mode: "demo", result: null, frameCount: 1 }));
  assert.deepEqual(recentMatches(records).map(r => r.id), ["4", "3", "2"]);
  assert.deepEqual(records.map(r => r.id), ["3", "1", "4", "2"]);
  assert.deepEqual(recentMatches([]), []);
});

test("the presentation renders genuine archive results, empty and error states without making requests", () => {
  const record: RecordItem = { id: "actual-id", createdAt: "2026-12-31T00:00:00Z", round: 4, mode: "model", result: "good", frameCount: 42 };
  const render = (recent: Parameters<typeof LobbyV2View>[0]["recent"]) => renderToStaticMarkup(<LobbyV2View {...defaults} recent={recent} onRetry={noop} />);
  const loaded = render({ state: "ready", records: [record] });
  assert.match(loaded, /模型局 · 第 4 轮/);
  assert.match(loaded, /好人胜利/);
  assert.match(loaded, /moon-record-cover/);
  assert.doesNotMatch(loaded, /正在读取本机档案/);
  assert.match(render({ state: "ready", records: [] }), /还没有对局档案/);
  assert.match(render({ state: "error" }), /暂时无法读取档案/);
});

test("lobby live match is derived only from public metadata, including board and night/day labels", () => {
  const players = Array.from({ length: 12 }, () => ({ role: "wolf", privateNote: "must not be exposed" }));
  const match = lobbyMatch({ players, board: "standard", round: 2, stage: "night", mode: "model", running: true });
  assert.equal(lobbyMatchTitle(match), "十二人标准局");
  assert.equal(lobbyMatchPhase(match), "第 2 夜 · 夜间行动");
  assert.deepEqual(Object.keys(match), ["size", "board", "round", "stage", "running", "mode"]);
  assert.equal(lobbyMatchTitle({ ...match, board: "wolfKing" }), "十二人白狼王局");
  assert.equal(lobbyMatchPhase({ ...match, stage: "day" }), "第 2 天 · 白昼议事");
  const html = renderToStaticMarkup(<LobbyV2 {...defaults} onReturnLive={noop} liveMatch={match} />);
  assert.match(html, /十二人标准局/);
  assert.match(html, /第 2 夜 · 夜间行动/);
  assert.match(html, /返回现场/);
  assert.doesNotMatch(html, /privateNote|must not be exposed/);
});

test("the lobby's demo action stays demonstrative even when the user's normal preference is auto", () => {
  const setup = lobbyDemoSetup({ ...preferences, defaultBoard: "wolfKing", defaultMode: "auto" });
  assert.equal(setup.mode, "demo");
  assert.equal(setup.size, 6);
  assert.equal(setup.board, "standard");
  assert.ok(setup.seats.every(s => !s.model));
});

test("both dedicated scene assets are present and the scene carries matched day/night layers", () => {
  for (const path of Object.values(lobbyArt)) {
    const bytes = readFileSync("client/public" + path);
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    assert.ok(bytes.length < 800_000);
  }
  const day = renderToStaticMarkup(<LobbyV2 {...defaults} />);
  const night = renderToStaticMarkup(<LobbyV2 {...defaults} theme="night" />);
  assert.match(day, /moon-scene-day" data-active="true"/);
  assert.match(night, /moon-scene-night" data-active="true"/);
  const record: RecordItem = { id: "x", createdAt: "2026-12-31", round: 1, mode: "demo", result: "good", frameCount: 5 };
  assert.equal(archiveCover(record, "night"), lobbyArt.day);
  assert.equal(archiveCover({ ...record, result: "wolves" }, "day"), lobbyArt.night);
});

test("the studio navigation exposes real record selection and respects existing running-game restrictions", () => {
  const record: RecordItem = { id: "x", createdAt: "2026-12-31", round: 2, mode: "demo", result: null, frameCount: 5 };
  const html = renderToStaticMarkup(<ArchivePanel studio records={[record]} results={{}} running busy={false} onReplay={noop} onResume={async () => {}} onConfig={noop}/>);
  assert.match(html, /制作室/);
  assert.match(html, /disabled="" title="请先暂停现场"/);
  assert.match(html, /制作视频/);
  assert.doesNotMatch(html, />续局<|>回放</);
});
