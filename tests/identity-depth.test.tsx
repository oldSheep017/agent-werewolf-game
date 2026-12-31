import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { IdentityAtlas } from "../client/src/home/IdentityAtlas";
import {
  IDENTITY_ORDER,
  IDENTITY_CARDS,
  cardImage,
} from "../client/src/IdentityCards";
import { atlasDepth, drawCard, seats } from "../client/src/home/identity-depth";

test("八张身份牌共用对局原画，静态模式也能选择全部身份", () => {
  const html = renderToStaticMarkup(<IdentityAtlas still />);
  assert.match(html, /data-still/);
  assert.equal(seats.length, IDENTITY_ORDER.length);
  for (const key of IDENTITY_ORDER) {
    assert.ok(html.includes(cardImage(key)));
    assert.ok(html.includes("抽取" + IDENTITY_CARDS[key].name + "身份牌"));
  }
});

test("连续抽牌只交换主牌与目标位置，重复点击不洗牌", () => {
  let deck = seats;
  for (const index of [7, 2, 2, 4, 6, 1, 3, 5, 0]) {
    const previous = deck.indexOf(0);
    const next = drawCard(deck, index);
    assert.equal(next[index], 0);
    assert.equal(next[previous], deck[index]);
    assert.deepEqual(new Set(next), new Set(seats));
    deck.forEach((seat, i) => {
      if (i !== index && i !== previous) assert.equal(next[i], seat);
    });
    deck = next;
  }
});
test("先展牌再翻开，阅读区保持正面，两个方向都能回收", () => {
  const at = (y: number) => atlasDepth(y, y + 900, 1000);
  assert.equal(at(1000).spread, 0);
  assert.ok(at(680).spread > 0.7);
  assert.equal(at(680).flip, 0);
  assert.equal(at(200).flip, 1);
  assert.equal(at(-200).flip, 1);
  assert.ok(at(200).depth < at(-200).depth);
  assert.equal(at(-900).spread, 0);
  for (let y = 1000; y >= -900; y -= 10) {
    const { flip, spread } = at(y);
    assert.ok(flip >= 0 && flip <= 1 && spread >= 0 && spread <= 1);
  }
});
