import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view } from "../server/engine";
import { ROLE_NAMES } from "../shared/boards";
import { PlayerProfile } from "../client/src/PlayerProfile";

function render(game: Game, god = false, seeking = false) {
  const snapshot = view(game.s, god);
  const v = { ...snapshot, cursor: 0, frameCount: 1, running: false, inFlight: false,
    pending: false, error: null, liveId: snapshot.id };
  return renderToStaticMarkup(<PlayerProfile view={v} player={v.players[0]} god={god}
    seeking={seeking} replay={false}
    tasks={{}} renderEvent={e => e.text} />);
}

test("人物详情默认只列本席公开发言和遗言，保留模型角标", () => {
  const game = new Game();
  game.s.stage = "day";
  game.s.round = 1;
  game.add("speech", "本席公开台词", "public", "p1");
  game.add("speech", "其他席位台词", "public", "p2");
  game.add("speech", "隐藏信息哨兵", ["p1"], "p1");
  game.add("lastWords", "本席遗言", "public", "p1");
  const html = render(game);
  assert.match(html, /01 号位/);
  assert.match(html, /身份未公开/);
  assert.match(html, /model-badge/);
  assert.match(html, /2 段发言/);
  assert.match(html, /本席公开台词/);
  assert.match(html, /本席遗言/);
  assert.doesNotMatch(html, /其他席位台词|隐藏信息哨兵|局势判断|私密记录|\/cards\//);
  assert.doesNotMatch(render(game, true), /隐藏信息哨兵/);
  assert.doesNotMatch(render(game, false, true), /本席公开台词|本席遗言/);
});

test("档案夜间仍用常态立绘，身份与标签跟随当前视角和终局帧", () => {
  const game = new Game();
  game.s.stage = "night";
  const name = ROLE_NAMES[game.s.players[0].role];
  assert.match(render(game), /-idle-bust\.webp/);
  const god = render(game, true);
  assert.ok(god.includes(name));
  assert.match(god, /私密记录/);
  game.s.stage = "finished";
  const result = render(game);
  assert.ok(result.includes(name));
  assert.match(result, /局势判断/);
  assert.doesNotMatch(result, /私密记录/);
  game.s.stage = "day";
  assert.match(render(game), /身份未公开/);
});
