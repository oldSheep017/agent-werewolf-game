import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stabilityReport, type Sample } from "./p0-stability-report";

function main() {
  const args = process.argv.slice(2);
  const release = args[0] === "--release";
  if (release) args.shift();
  const json = args.at(-1) === "--json";
  if (json) args.pop();
  if (
    args[0] !== "--batch" ||
    args.length !== 2 ||
    !/^[a-z0-9-]{1,32}$/.test(args[1])
  )
    throw new Error("用法：[--release] --batch 批次名 [--json]");
  const dir = join("data", (release ? "p0-stability-" : "p01-six-") + args[1]);
  const samples: Sample[] = [];
  for (let i = 1; i <= 3; i++) {
    const path = join(dir, "game-" + i + ".json");
    if (!existsSync(path)) continue;
    const saved = JSON.parse(readFileSync(path, "utf8"));
    samples.push({
      state: saved.frames.at(-1),
      stability: release ? saved.stability : undefined,
    });
  }
  const report = stabilityReport(samples);
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(
      "模型调用稳定性 ·",
      dir,
      release
        ? report.pass
          ? "P0 通过"
          : "P0 未通过"
        : "历史对照，不作为上线凭证"
    );
    if (report.games.length)
      console.table(
        report.games.map((g) => ({
          对局: g.id,
          结果: g.result,
          请求: g.calls,
          采纳: g.accepted,
          自动补发: g.automaticRequests,
          连接恢复: g.transportRecoveries,
          手动重试: g.resumedRequests,
          续跑: g.restarts,
          用量未知: g.unknownUsage,
          行动P95毫秒: g.actionP95Ms,
        }))
      );
    if (report.models.length)
      console.table(
        report.models.map((m) => ({
          模型: m.model,
          请求: m.requests,
          超时或旧版取消: m.timeoutsOrLegacyCancellations,
          其他临时故障: m.interruptions,
          自动补发: m.automaticRequests,
          手动重试: m.resumedRequests,
          请求P95毫秒: m.requestP95Ms,
          行动P95毫秒: m.actionP95Ms,
        }))
      );
    console.log(
      "null 表示缺少记录。行动 P95 含重试和等待，单位毫秒。旧版流式取消与超时合并统计。"
    );
    console.log(
      "全批已采纳行动 P95",
      report.total.actionP95Ms === null
        ? "待补充"
        : report.total.actionP95Ms + " 毫秒"
    );
    for (const reason of report.reasons) console.log("-", reason);
  }
  if (!samples.length || (release && !report.pass)) process.exitCode = 1;
}
try {
  main();
} catch {
  console.error(
    "无法读取验收存档。请检查批次和文件完整性，用法为 [--release] --batch 批次名 [--json]"
  );
  process.exitCode = 2;
}
