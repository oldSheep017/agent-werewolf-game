import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { originalCast } from "../server/characters";
import { CharacterGallery, CharacterPages } from "../client/src/CharacterGallery";
import { CharacterHero, CharacterRail, CharacterRelationshipPreview, type CharacterWorkspaceNav } from "../client/src/ui-v2/CharacterWorkspace";
import { galleryPortrait, portraitUrl } from "../client/src/portraits";
import type { History, Relationship } from "../shared/character-history";
import type { Character } from "../shared/characters";

const noop = () => {};
const nav = (theme: CharacterWorkspaceNav["theme"]): CharacterWorkspaceNav => ({
  theme, onReturn: noop, onArchive: noop, onSettings: noop,
});
const initial = { revision: 0, people: originalCast };

test("V2 人物志双主题：十二人真实名册、中央场景立绘、档案和完整入口", () => {
  for (const theme of ["day", "night"] as const) {
    const html = renderToStaticMarkup(<CharacterPages initial={initial} moon={nav(theme)}/>);
    assert.match(html, /moon-character-workspace/);
    assert.match(html, new RegExp('data-moon-theme="' + theme + '"'));
    assert.match(html, new RegExp('data-material="' + (theme === "day" ? "velvet" : "baize") + '"'));
    assert.match(html, /aria-current="page">人物志/);
    const rail = html.split('aria-label="选择人物"')[1].split("</nav>")[0];
    assert.equal((rail.match(/aria-pressed="/g) || []).length, 12);
    assert.equal((rail.match(/aria-pressed="true"/g) || []).length, 1);
    for (const p of originalCast) {
      const bust = portraitUrl(p.portrait, "idle-bust")!;
      assert.ok(existsSync("client/public" + bust));
      assert.ok(rail.includes(bust));
      assert.ok(rail.includes(p.name));
    }
    const p = originalCast[0];
    assert.ok(html.includes(galleryPortrait(p.portrait)!));
    for (const value of [p.name, p.tag, p.style, p.story, p.quote, p.likes, p.dislikes, p.habit, p.voice, "编辑档案", "新增人物", "人物资料", "人际关系", "记忆手札", "对局人格", "全局设置", "对局档案"]) {
      assert.ok(html.includes(value), value);
    }
    assert.doesNotMatch(html, /理性的对手|默契的伙伴|偶尔照顾的朋友/);
  }
});

test("旧版人物志继续使用原版场景名册，不受 V2 配色与布局影响", () => {
  const html = renderToStaticMarkup(<CharacterPages initial={initial}/>);
  assert.doesNotMatch(html, /moon-character-workspace|moon-character-roster/);
  assert.match(html, /class="cast-book"/);
  for (const person of originalCast) assert.ok(html.includes(galleryPortrait(person.portrait)!));
});

test("新增、自定义立绘与没有立绘的角色均可进入名册，编辑期间关闭切换", () => {
  const custom: Character = { ...originalCast[0], id: "custom", name: "新居民", portrait: "a".repeat(64) };
  const blank: Character = { ...custom, id: "blank", name: "无立绘", portrait: "" };
  const people = [...originalCast, custom, blank];
  const html = renderToStaticMarkup(<CharacterRail people={people} selected={custom.id} editing={false} onSelect={noop} onAdd={noop}/>);
  assert.equal((html.match(/aria-pressed="/g) || []).length, 14);
  assert.match(html, new RegExp("/api/portraits/" + custom.portrait));
  assert.match(html, /<i aria-hidden="true">无<\/i>/);
  const editing = renderToStaticMarkup(<CharacterRail people={people} selected={custom.id} editing={true} onSelect={noop} onAdd={noop}/>);
  assert.equal((editing.match(/disabled=""/g) || []).length, 15);
  const hero = renderToStaticMarkup(<CharacterHero person={blank} editing={true} onError={noop}/>);
  assert.match(hero, /moon-character-fallback/);
  assert.doesNotMatch(hero, /<blockquote/);
});

test("人物关系图仅展示实际历史记录，未知人物和零场次均有诚实退化", () => {
  const [owner, ...peers] = originalCast;
  const relationships: Relationship[] = [peers[0].id, peers[1].id, "old", peers[2].id].map((peer, i) => ({
    peer, shared: 8 - i, aligned: 1, opposed: 2, supported: 0, affinity: 16, trust: 49, vigilance: 6,
  }));
  const history: History = { characterId: owner.id, encounters: 8, relationships, memories: [], peerNames: { old: "退场旧识" } };
  const render = (h: History) => renderToStaticMarkup(<CharacterRelationshipPreview history={h} people={originalCast} onSelect={noop} onRead={noop}/>);
  const html = render(history);
  assert.match(html, /同场 8 次 · 信任 49/);
  assert.match(html, /退场旧识/);
  assert.match(html, /查看全部关系（4）/);
  assert.ok(!html.includes(peers[2].name));
  assert.equal((html.match(/class="moon-character-peer"/g) || []).length, 3);
  assert.match(render({ ...history, encounters: 0, relationships: [] }), /故事还没开始/);
  assert.match(render({ ...history, relationships: [] }), /暂无关系记录/);
});

test("加载中也保留返回、档案和设置入口；响应式工作台保留独立阅读与窄屏布局", () => {
  const html = renderToStaticMarkup(<CharacterGallery moon={nav("night")}/>);
  assert.match(html, /正在翻开人物志/);
  assert.match(html, /返回剧场大厅/);
  assert.match(html, /全局设置/);
  const css = readFileSync("client/src/ui-v2/character-workspace.css", "utf8");
  assert.match(css, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /\.moon-character-reading\s*\{[^}]+overflow:auto/);
  assert.match(css, /data-moon-viewport~="w-max-1000"/);
  assert.match(css, /data-moon-viewport~="w-max-660"/);
});
