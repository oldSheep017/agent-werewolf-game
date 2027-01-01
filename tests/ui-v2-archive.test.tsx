import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view } from "../server/engine";
import { ArchivePanel, type RecordItem } from "../client/src/Recovery";
import { ArchiveCastPreview, ArchiveFeature, type ArchiveWorkspaceNav } from "../client/src/ui-v2/ArchiveWorkspace";
import { archiveActions, archiveArtwork, archiveCounts, archiveDate, archivePreviewPath, archiveResultLabel, defaultArchiveFilters, filterArchives, projectArchiveCast } from "../client/src/ui-v2/archive";

const noop = () => {};
const results = { good: "好人阵营获胜", wolves: "狼人阵营获胜", draw: "本局平局", aborted: "对局中止" };
const records: RecordItem[] = [
  { id: "a1b2c3d4-aaaa-aaaa-aaaa-aaaaaaaaaaaa", createdAt: "2026-12-29T12:00:00Z", mode: "model", round: 3, result: "good", frameCount: 31, source: "local" },
  { id: "b1c2d3e4-bbbb-bbbb-bbbb-bbbbbbbbbbbb", createdAt: "2026-12-30T12:00:00Z", mode: "demo", round: 2, result: null, frameCount: 6, source: "local" },
  { id: "c1d2e3f4-cccc-cccc-cccc-cccccccccccc", createdAt: "2026-12-31T12:00:00Z", mode: "model", round: 4, result: "wolves", frameCount: 45, source: "oss" },
  { id: "d1e2f3a4-dddd-dddd-dddd-dddddddddddd", createdAt: "bad date", mode: "model", round: 0, result: "unrecognized", frameCount: 1 },
];
const props = { records, results, busy: false, onReplay: noop, onResume: async () => {}, onConfig: noop };
const nav = (theme: ArchiveWorkspaceNav["theme"]): ArchiveWorkspaceNav => ({
  theme, active: true, returnLabel: "剧场大厅", onReturn: noop, onCharacters: noop, onStudio: noop, onSettings: noop,
});

test("馆藏状态、对局类型、局号、日期与结果检索准确，排序不修改原始档案", () => {
  const filter = (patch: Partial<typeof defaultArchiveFilters>) => filterArchives(records, { ...defaultArchiveFilters, ...patch }, results);
  assert.deepEqual(archiveCounts(records), { all: 4, finished: 3, unfinished: 1 });
  assert.deepEqual(filter({}).map(r => r.id), [records[2], records[1], records[0], records[3]].map(r => r.id));
  assert.deepEqual(filter({ order: "oldest" }).map(r => r.id), records.map(r => r.id));
  assert.deepEqual(filter({ status: "unfinished", mode: "demo" }), [records[1]]);
  assert.deepEqual(filter({ status: "unfinished", mode: "model" }), []);
  assert.deepEqual(filter({ query: "A1B2C3D4" }), [records[0]]);
  assert.deepEqual(filter({ query: "2026-12-30 演示局" }), [records[1]]);
  assert.deepEqual(filter({ query: "狼人胜利 云端备份" }), [records[2]]);
  assert.deepEqual(filter({ query: "不存在" }), []);
  assert.equal(records[0].result, "good");
  assert.equal(archiveDate("bad date").day, "日期未知");
  assert.equal(archiveResultLabel(records[3]), "已完结");
});

test("V2 档案工作台双主题、真实目录与筛选入口，云端阵容不自动读取", () => {
  for (const theme of ["day","night"] as const) {
    const html = renderToStaticMarkup(<ArchivePanel {...props} moon={nav(theme)}/>);
    assert.match(html, /moon-archive-workspace/);
    assert.match(html, new RegExp('data-material="' + (theme === "day" ? "velvet" : "baize") + '"'));
    assert.match(html, /aria-current="page">对局档案/);
    assert.match(html, /显示 4 \/ 4 场/);
    assert.match(html, /馆藏目录/);
    assert.match(html, /搜索档案/);
    assert.match(html, /排序方式/);
    assert.match(html, /回看结局/);
    assert.match(html, /制作视频/);
    assert.match(html, /读取阵容/);
    assert.doesNotMatch(html, /正在读取公开开局阵容/);
    assert.equal((html.match(/class="moon-archive-row"/g) || []).length, records.length);
    assert.equal((html.match(/data-selected="true"/g) || []).length, 1);
    for (const record of records) assert.ok(html.includes(record.id.slice(0,8).toUpperCase()));
  }
});

test("本机阵容预览只读取公开开局帧，投影不携带身份、事件、模型或独白", () => {
  const path = archivePreviewPath("match&god=true");
  const query = new URLSearchParams(path.split("?")[1]);
  assert.equal(query.get("id"), "match&god=true");
  assert.equal(query.get("god"), "false");
  assert.equal(query.get("cursor"), "0");
  for (const size of [6,9,12] as const) {
    const game = new Game("demo", undefined, undefined, size, size === 12 ? "wolfKing" : "standard");
    const source = { ...view(game.s, true), cursor: 0 };
    // Deliberately pass a god view to verify that the projection is still a whitelist.
    const data = projectArchiveCast(source, game.s.id);
    assert.equal(data.cast.length, size);
    assert.deepEqual(data.cast.map(p => p.seat), [...Array(size)].map((_,i) => i+1));
    assert.ok(data.cast.every(p => Object.keys(p).every(key => ["id","name","seat","portrait"].includes(key))));
    assert.doesNotMatch(JSON.stringify(data), /"role"|"events"|"privateState"|"agent"|"monologues"/);
    const html = renderToStaticMarkup(<ArchiveCastPreview preview={{ state: "ready", data }} onRead={noop}/>);
    assert.equal((html.match(/class="moon-archive-seat"/g) || []).length, size);
    assert.match(html, new RegExp(size + " 人"));
    if (size === 12) assert.match(html, /白狼王板/);
    assert.throws(() => projectArchiveCast({...source,cursor:1}, game.s.id), /无法读取/);
    assert.throws(() => projectArchiveCast(source, "other"), /无法读取/);
  }
});

test("回放、终局快捷入口、续局和制作资格与原规则一致", () => {
  assert.deepEqual(archiveActions(records[0], false, false), { replay: true, ending: true, resume: false, video: true, videoReason: "从公开记录制作视频" });
  assert.equal(archiveActions(records[1], false, false).resume, true);
  assert.equal(archiveActions(records[1], false, false).ending, false);
  assert.equal(archiveActions(records[0], false, true).video, false);
  assert.equal(archiveActions(records[3], false, false).video, false);
  assert.equal(archiveActions(records[0], true, false).replay, false);
  const render = (record: RecordItem, running: boolean) => renderToStaticMarkup(<ArchiveFeature record={record} results={results} busy={false} running={running} onReplay={noop} onVideo={noop} onResume={noop} preview={{state:"idle"}} onRead={noop}/>);
  assert.match(render(records[1], false), /断点续局/);
  assert.doesNotMatch(render(records[1], false), /回看结局/);
  assert.doesNotMatch(render(records[0], false), /断点续局/);
  assert.match(render(records[0], true), /暂停现场后即可制作视频/);
  assert.match(render(records[0], true), /disabled="" title="请先暂停现场"/);
  assert.match(render(records[3], false), /disabled="" title="开始对局后即可制作"/);
});

test("真实主题封面使用现有插画，空档案与读取失败有明确状态", () => {
  for (const r of records) assert.ok(existsSync("client/public" + archiveArtwork(r)));
  assert.equal(archiveArtwork(records[0]), "/stage/day.webp");
  assert.equal(archiveArtwork(records[2]), "/stage/night.webp");
  const empty = renderToStaticMarkup(<ArchivePanel {...props} records={[]} moon={nav("day")}/>);
  assert.match(empty, /剧场尚未留下档案/);
  assert.match(empty, /显示 0 \/ 0 场/);
  assert.doesNotMatch(empty, /回放对局|断点续局|制作视频/);
  const failure = renderToStaticMarkup(<ArchiveCastPreview preview={{state:"error"}} onRead={noop}/>);
  assert.match(failure, /暂时无法读取开局阵容/);
  assert.match(failure, /重试/);
});

test("旧版与制作室入口仍用原列表，直接更换席位模型仍走原 Recovery", () => {
  const legacy = renderToStaticMarkup(<ArchivePanel {...props}/>);
  assert.doesNotMatch(legacy, /moon-archive-workspace/);
  assert.equal((legacy.match(/>回放</g) || []).length,4);
  assert.equal((legacy.match(/>续局</g) || []).length,1);
  const studio = renderToStaticMarkup(<ArchivePanel {...props} studio running moon={nav("day")}/>);
  assert.doesNotMatch(studio, /moon-archive-workspace|>回放<|>续局</);
  assert.match(studio, /暂停现场后即可制作视频/);
  const direct = renderToStaticMarkup(<ArchivePanel {...props} direct={records[0].id} moon={nav("day")}/>);
  assert.match(direct, /更换席位模型/);
  assert.doesNotMatch(direct, /moon-archive-workspace/);
  const css = readFileSync("client/src/ui-v2/archive-workspace.css","utf8");
  assert.match(css, /\.moon-archive-list\s*\{[^}]+overflow:auto/);
  assert.match(css, /data-moon-viewport~="w-max-900"/);
  assert.match(css, /data-moon-viewport~="w-max-660"/);
});
