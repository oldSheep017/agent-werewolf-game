import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { CAST, Game, view } from "../server/engine";
import { BRANDS } from "../shared/agents";
import { curvedArrow } from "../client/src/vote-flow";
import { SEAT_POSITIONS, TableSeats } from "../client/src/TableSeats";
import { SpeechCaption } from "../client/src/SpeechCaption";
import { readFileSync } from "node:fs";
import { portraitUrl } from "../client/src/portraits";
import { Avatar, seatMentions } from "../client/src/Avatar";

for (const size of [6, 9, 12] as const) {
  test(size + " 人局保留发言和点名标记，公开座位不展示身份", () => {
    const game = new Game("demo", undefined, undefined, size);
    const v = view(game.s);
    const [speaker, other] = v.players;
    const html = renderToStaticMarkup(
      <TableSeats v={v} balloting={false} previous={false}
        speakerId={speaker.id} namedIds={new Set([other.id])} runoffIds={new Set()}
        bombFx={null} onSelect={() => {}} />
    );
    assert.equal(html.match(/data-role="hidden"/g)?.length, size);
    assert.doesNotMatch(html, /player-role-card/);
    assert.equal(html.match(/is-speaking/g)?.length, 1);
    assert.equal(html.match(/is-named/g)?.length, 1);
    const buttons = html.split("</button>");
    v.players.forEach((p, i) => {
      assert.ok(buttons[i].includes("/icons/brands/" + BRANDS[p.agent!.brand].icon + ".svg"));
    });
  });
}

test("字幕区分回放遗言与刚才发言，保留座位引用和长文本", () => {
  const { players } = view(new Game().s);
  const text = "我信2号，" + "再听一轮。".repeat(95) + "说完了。";
  const caption = (replay: boolean) => renderToStaticMarkup(
    <SpeechCaption player={players[0]} index={0} seats={seatMentions(players)} replay={replay}
      speech={{ kind: replay ? "lastWords" : "speech", text, live: false, previous: !replay }}
      onSelect={() => {}} />
  );
  const html = caption(true);
  assert.match(html, /回放遗言/);
  assert.match(html, /<button type="button" class="seat-mention" aria-label="查看2号的身份卡与记录"/);
  assert.match(html, />@2号</);
  assert.match(html, /说完了/);
  assert.match(caption(false), /刚才发言/);
});

test("十二人三种表情资源各自独立，未知人物回退到模型图标", () => {
  const paths = new Set<string>();
  for (const { name } of CAST) {
    for (const expression of ["idle", "speaking", "night"] as const) {
      const url = portraitUrl(name, expression);
      assert.ok(url);
      const bytes = readFileSync("client/public" + url);
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
      paths.add(url);
    }
  }
  assert.equal(paths.size, 36);
  const legacy = renderToStaticMarkup(<Avatar name="旧档玩家" index={0} color="#fff" />);
  assert.match(legacy, /icons\/brands/);
  assert.doesNotMatch(legacy, /\/cast\//);
});

test("肖像随人物移动，发言切换表情，夜间统一闭眼", () => {
  const game = new Game("demo", undefined, undefined, 12);
  const v = view(game.s);
  const sean = v.players.find(p => p.name === "肖恩")!;
  const other = v.players.find(p => p !== sean)!;
  [sean.name, other.name] = [other.name, sean.name];
  const render = (stage: "day" | "night", previous = false) => renderToStaticMarkup(
    <TableSeats v={{ ...v, stage }} balloting={false} previous={previous}
      speakerId={other.id} namedIds={new Set()} runoffIds={new Set()} bombFx={null} onSelect={() => {}} />
  );
  const day = render("day");
  assert.match(day, /class="cast-face" src="\/cast\/sean-speaking.webp"/);
  assert.equal(day.match(/class="cast-face" src="[^"]+-idle.webp"/g)?.length, 11);
  assert.match(render("day", true), /sean-idle.webp/);
  const night = render("night");
  assert.equal(night.match(/class="cast-face" src="[^"]+-night.webp"/g)?.length, 12);
  assert.doesNotMatch(night, /-speaking.webp/);
  assert.equal(seatMentions(v.players).find(p => p.id === other.id)?.icon, "/cast/sean-idle.webp");
});

test("不同屏幕下的相邻座位投票线停在头像边缘之外", () => {
  for (const [width, height] of [[320, 400], [390, 400], [720, 390], [1040, 520], [1440, 720]]) {
    const radius = Math.max(46, Math.min(.11 * width, .19 * height, 152)) / 2;
    for (const layout of Object.values(SEAT_POSITIONS)) {
      const points = layout.map(([x, y]) => ({ x: width * x / 100, y: height * y / 100 }));
      points.forEach((from, i) => {
        const to = points[(i + 1) % points.length];
        assert.ok(Math.hypot(to.x - from.x, to.y - from.y) > radius * 2);
        const arrow = curvedArrow(from, to, { x: width / 2, y: height / 2 }, 0, 1, false, radius);
        assert.ok(arrow, `${width}px / ${points.length} 人局 / ${i + 1} 号位`);
        assert.ok(Math.hypot(arrow.tip.x - to.x, arrow.tip.y - to.y) > radius);
      });
    }
  }
});

test("当前与刚才发言分别使用开口与常态立绘，十二人均有透明图，旧档保留模型入口", () => {
  const { players } = view(new Game().s);
  const render = (name: string, previous = false) => renderToStaticMarkup(
    <SpeechCaption player={{ ...players[0], name }} index={0} seats={[]} replay={false}
      speech={{ kind: "speech", text: "我先说。", live: !previous, previous }} onSelect={() => {}} />
  );
  const paths = new Set<string>();
  for (const { name } of CAST) {
    for (const previous of [false, true]) {
      const url = portraitUrl(name, previous ? "idle-bust" : "bust");
      assert.ok(url);
      const html = render(name, previous);
      assert.ok(html.includes('src="' + url + '"'));
      assert.ok(html.includes(name + "的身份卡与记录"));
      const bytes = readFileSync("client/public" + url);
      assert.equal(bytes.toString("ascii", 12, 16), "VP8X");
      assert.ok(bytes[20] & 0x10);
      paths.add(url);
    }
  }
  assert.equal(paths.size, 24);
  const legacy = render("旧档玩家");
  assert.match(legacy, /icons\/brands/);
  assert.doesNotMatch(legacy, /has-bust/);
});
