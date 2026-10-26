import React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Game, view } from "../server/engine";
import {
  RoleCard,
  RoleBadge,
  cardImage,
  IDENTITY_ORDER,
  IDENTITY_CARDS,
} from "../client/src/IdentityCards";

test("all eight generated identity images are real portrait PNGs, with both variants available", () => {
  for (const role of IDENTITY_ORDER)
    for (const variant of ["flat", "anime"] as const) {
      const data = readFileSync("client/public" + cardImage(role, variant));
      assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.ok(data.readUInt32BE(16) < data.readUInt32BE(20));
      const html = renderToStaticMarkup(
        <RoleCard role={role} variant={variant} />,
      );
      assert.ok(html.includes(cardImage(role, variant)));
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
test("new player names, legal request rosters and teammate names match the assigned models", () => {
  const g = new Game();
  assert.equal(new Set(g.s.players.map((p) => p.name)).size, 6);
  g.begin();
  for (const p of g.s.players) {
    assert.equal(p.name, p.agent!.label);
    assert.equal(g.name(p.id), p.agent!.label);
    const packet = g.packet({ kind: "speak", playerId: p.id });
    assert.equal(packet.player.name, p.agent!.label);
    for (const r of packet.roster)
      assert.equal(
        r.name,
        g.s.players.find((x) => x.id === r.id)!.agent!.label,
      );
    for (const mate of packet.teammates ?? [])
      assert.equal(
        mate.name,
        g.s.players.find((x) => x.id === mate.id)!.agent!.label,
      );
  }
});
