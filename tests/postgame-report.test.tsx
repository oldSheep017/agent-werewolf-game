import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Game } from "../server/engine";
import { buildPostgameAnalysis } from "../server/analysis";
import { PostgameAnalysisReport } from "../client/src/PostgameAnalysis";

test("终局复盘保留不同结果、十二席头像、评分、遗言入口与逐日点评", () => {
  const game = new Game("model", undefined, undefined, 12, "wolfKing");
  game.s.round = 1;
  game.s.stage = "day";
  game.add("lastWords", "留意今天的票型。", "public", "p1");
  game.s.stage = "finished";
  for (const result of ["good", "wolves", "draw", "aborted"] as const) {
    game.s.result = result;
    const report = buildPostgameAnalysis(game.s);
    const html = renderToStaticMarkup(<PostgameAnalysisReport report={report} voices={{
      status: "ready", updatedAt: "", reviewer: null, overview: "",
      players: [{ id: "p1", commentary: "席位点评" }],
      days: [{ round: 1, commentary: "首日点评" }],
      remarks: [{ playerId: "p1", text: "下次见。" }],
    }} />);
    assert.ok(html.includes(report.resultLabel));
    assert.equal(html.match(/class="analysis-portrait"/g)?.length, 12);
    assert.equal(html.match(/aria-haspopup="dialog"/g)?.length, 12);
    assert.match(html, /aria-label="1 号 [^"]+ 遗言"/);
    assert.match(html, /首日点评/);
    assert.match(html, /席位点评/);
    assert.match(html, /下次见。/);
    for (const p of report.players) {
      assert.ok(html.includes(p.name + "的判断与发言"));
      assert.ok(html.includes("评分 " + p.score.toFixed(1) + "，称号 " + p.grade));
    }
  }
});
