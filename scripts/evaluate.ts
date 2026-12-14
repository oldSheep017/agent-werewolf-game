// 仅读本机已完赛的真实模型局。按板型、阵营和模型拆分，避免把演示或中止局混入。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildPostgameAnalysis } from "../server/analysis";
import { sumQuality, type Quality } from "../server/quality";
import type { State } from "../server/engine";

const dir = process.argv[2] ?? "data";
const groups = new Map<string, Quality[]>();
let games = 0;
for (const file of readdirSync(dir).sort()) {
  if (!/^[a-f0-9-]{36}\.json$/i.test(file)) continue;
  try {
    const archive = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const state: State | undefined = archive.frames?.at(-1);
    if (archive.schemaVersion !== 1 || !state) throw new Error("存档版本或内容不完整");
    if (state.mode !== "model" || state.stage !== "finished" || !state.result || state.result === "aborted") continue;
    const report = buildPostgameAnalysis(state);
    for (const player of report.players) {
      const model = state.players.find(p => p.id === player.id)?.agent?.modelId;
      if (!model) continue;
      const key = JSON.stringify([state.players.length, state.board ?? "standard", player.camp, model]);
      const rows = groups.get(key) ?? [];
      rows.push(player.quality);
      groups.set(key, rows);
    }
    games++;
  } catch (e) {
    console.error(`跳过 ${file}，${(e as Error).message}`);
    process.exitCode = 1;
  }
}
const results = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => {
  const [size, board, camp, model] = JSON.parse(key);
  return { size, board, camp, model, seats: rows.length, ...sumQuality(rows) };
});
console.log(JSON.stringify({ games, results }, null, 2));
