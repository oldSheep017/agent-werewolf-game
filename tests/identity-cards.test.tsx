import React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { CAST, Game, view } from "../server/engine";
import {
  RoleCard,
  RoleGallery,
  RoleBadge,
  cardImage,
  IDENTITY_ORDER,
  IDENTITY_CARDS,
} from "../client/src/IdentityCards";

test("八种身份共用一套 2:3 赛璐璐牌面，图鉴按本局显示席位", () => {
  const html = renderToStaticMarkup(<RoleGallery counts={{ wolf: 2, villager: 2, witch: 1, seer: 1 }} />);
  assert.equal(IDENTITY_ORDER.length, 8);
  assert.equal(html.match(/本局未启用/g)?.length, 4);
  assert.deepEqual(readdirSync("client/public/cards").filter(f => /\.(png|jpg|webp)$/.test(f)).sort(),
    IDENTITY_ORDER.map(role => role + ".webp").sort());
  for (const role of IDENTITY_ORDER) {
    const data = readFileSync("client/public" + cardImage(role));
    assert.equal(data.toString("ascii", 8, 16), "WEBPVP8 ");
    assert.equal(data.readUInt16LE(26), 504);
    assert.equal(data.readUInt16LE(28), 756);
    assert.ok(html.includes(cardImage(role)));
    assert.ok(html.includes(IDENTITY_CARDS[role].name));
  }
});
test("ordinary player identity cards have no role image or role colour before reveal", () => {
  const g = new Game();
  g.begin();
  const publicView = view(g.s),
    god = view(g.s, true);
  for (const p of publicView.players) {
    const html = renderToStaticMarkup(
      <>
        <RoleCard role={p.role} />
        <RoleBadge role={p.role} />
      </>,
    );
    assert.ok(html.includes("身份未公开"));
    assert.ok(!html.includes("/cards/"));
    for (const role of IDENTITY_ORDER)
      assert.ok(!html.includes("role-" + role));
  }
  for (const p of god.players) {
    const html = renderToStaticMarkup(<RoleCard role={p.role} />);
    assert.ok(html.includes(cardImage(p.role!)));
  }
  g.finish("aborted");
  for (const p of view(g.s).players)
    assert.ok(
      renderToStaticMarkup(<RoleCard role={p.role} />).includes(
        cardImage(p.role!),
      ),
    );
});
test("player names stay on the cast personas while model labels stay on the agent", () => {
  const g = new Game();
  assert.equal(new Set(g.s.players.map((p) => p.name)).size, 6);
  g.begin();
  for (const p of g.s.players) {
    const persona = CAST.find((item) => item.style === p.style)!;
    assert.equal(p.name, persona.name);
    assert.notEqual(p.name, p.agent!.label);
    assert.equal(g.name(p.id), persona.name);
    const packet = g.packet({ kind: "speak", playerId: p.id });
    assert.equal(packet.player.name, persona.name);
    for (const r of packet.roster)
      assert.equal(r.name, g.name(r.id));
    for (const mate of packet.teammates ?? [])
      assert.equal(mate.name, g.name(mate.id));
  }
});
