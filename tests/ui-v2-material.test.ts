import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { nightTheme } from "../client/src/stage-theme";
import { theatreMaterials, moonTheatreThemeStyle, moonThemeStyle, moonNightThemeStyle, type MoonTheme } from "../client/src/ui-v2/tokens";

function luminance(hex: string) {
  return [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255)
    .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
    .reduce((sum,n,i) => sum + n * [.2126,.7152,.0722][i],0);
}
function contrast(a: string,b: string) {
  const [light,dark]=[luminance(a),luminance(b)].sort((x,y)=>y-x);
  return (light+.05)/(dark+.05);
}

test("theatre material follows effective settings, not an unconditional night phase override", () => {
  const material=(preference: string, phase: string) => theatreMaterials[nightTheme(preference,phase)?"night":"day"].material;
  assert.equal(material("auto","day"),"velvet");
  assert.equal(material("auto","night"),"baize");
  assert.equal(material("light","night"),"velvet");
  assert.equal(material("dark","day"),"baize");
});

test("velvet and baize are distinct, local, bounded-size WebP assets", () => {
  const assets=Object.values(theatreMaterials).map(m => {
    const url=new URL("../client/public"+m.texture,import.meta.url);
    const bytes=readFileSync(url);
    assert.equal(bytes.toString("ascii",0,4),"RIFF");
    assert.equal(bytes.toString("ascii",8,12),"WEBP");
    assert.ok(bytes.length<350*1024);
    return bytes;
  });
  assert.notDeepEqual(assets[0],assets[1]);
});

test("theatre materials keep reading and cloth contrast and do not change shared palette tokens", () => {
  for (const theme of ["day","night"] as const satisfies readonly MoonTheme[]) {
    const m=theatreMaterials[theme];
    const style=moonTheatreThemeStyle(theme) as Record<string,string>;
    const shared=moonThemeStyle(theme) as Record<string,string>;
    const previous=moonNightThemeStyle(theme) as Record<string,string>;
    assert.equal(style["--moon-cloth-texture"],`url("${m.texture}")`);
    assert.equal(style["--moon-surface"],m.paper);
    assert.equal(style["--moon-ink"],m.paperInk);
    assert.equal(style["--moon-private"],previous["--moon-private"]);
    assert.equal(style["--moon-wolf"],previous["--moon-wolf"]);
    assert.equal(style.colorScheme,shared.colorScheme);
    assert.ok(!("--moon-cloth-texture" in shared));
    assert.ok(!("--moon-cloth-texture" in previous));
    for (const [fg,bg] of [[m.paperInk,m.paper],[m.ink,m.cloth],[m.ink,m.recess],[m.ink,m.console],[m.muted,m.console]]) {
      assert.ok(contrast(fg,bg)>=4.5,`${theme}: ${fg}/${bg} contrast ${contrast(fg,bg).toFixed(2)}`);
    }
  }
});
