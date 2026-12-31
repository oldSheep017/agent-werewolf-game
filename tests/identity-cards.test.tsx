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

test("图鉴和详情卡说明同守同救、猎人开枪条件及白痴的一次性免放逐", () => {
  for (const role of ["guard", "witch", "hunter", "fool"] as const) {
    const text = IDENTITY_CARDS[role].summary;
    assert.ok(renderToStaticMarkup(<RoleCard role={role} detail />).includes(text));
    if (role === "fool") {
      assert.match(text, /首次.*失去投票权.*再次.*出局/);
    } else if (role === "hunter") {
      assert.match(text, /未分胜负.*开枪/);
      assert.match(text, /毒.*奶穿.*白狼王.*不能开枪/);
    } else {
      assert.match(text, /同守同救.*奶穿.*死亡/);
    }
  }
});
