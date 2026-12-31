import { rootCauseReport } from "./action-root-causes";
import { actionLabels } from "../shared/action-admission";
import { failureLabels, priorityKinds } from "../server/action-failures";

async function main() {
  const args=process.argv.slice(2);
  if (args.length && (args.length!==1 || args[0]!=="--json")) throw Error("args");
  const report=await rootCauseReport("data");
  if (args[0]==="--json") console.log(JSON.stringify(report,null,2));
  else {
    console.log("P0-S1.5 · 历史行动失败诊断",report.sources.games,"局");
    console.table(priorityKinds.map(kind=>{
      const r=report.history[kind];
      return {行动:actionLabels[kind],请求:r.attempts,采纳:r.accepted,失败:r.failed,旧审计:r.oldFailures,
        分布:Object.entries(r.reasons).map(([reason,n])=>failureLabels[reason as keyof typeof failureLabels]+" × "+n).join("、")};
    }));
    console.log("历史非法投票目标分类",report.history.vote.targets);
    console.log("原始协议重放（单列）",report.raw);
    console.log("历史审计只说明当时的失败原因，不能证明每个旧响应已被新版修复。调用模型 0 次，修改准入 0 次。");
    if(report.sources.unreadable || report.sources.skipped || report.sources.incompleteRaw) console.log("证据边界",report.sources);
  }
  if(report.sources.unreadable)process.exitCode=1;
}
main().catch(()=>{console.error("离线诊断失败。用法 npm run report:action-causes -- [--json]");process.exitCode=2;});
