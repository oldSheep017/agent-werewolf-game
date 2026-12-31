import { actionKinds, actionLabels, admissionLabels } from "../shared/action-admission";
import { offlineMatrix } from "./action-matrix";

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  if (json) args.splice(args.indexOf("--json"),1);
  if (args.length && (args.length !== 2 || args[0] !== "--model" || !args[1] || args[1].startsWith("-")))
    throw Error("arguments");
  const report = await offlineMatrix("data", args[1]);
  const {sources,simulated,rawResults} = report;
  if (json) console.log(JSON.stringify(report,null,2));
  else {
    console.log("P0-S1.2 · 离线行动协议矩阵",args[1] ?? "全部模型");
    console.log("有行动的模型局存档",sources.games,"份，模型标识",Object.keys(report.models).length,
      "个，原始响应",rawResults.length,"份，未完成或不可读的采集",sources.incompleteCaptures,"份。");
    if (args[1] && !Object.keys(report.models).length) console.warn("未找到该模型的历史记录或原始响应。");
    console.table(simulated.map(({kind,counts,failures})=>{
      const r = report.total[kind];
      const cases = counts.strict + counts.compatible + counts.blocked;
      const raw = Object.entries(r.raw).filter(([,n])=>n)
        .map(([key,n])=>admissionLabels[key as keyof typeof admissionLabels]+" × "+n);
      return { 行动:actionLabels[kind], 历史对象通过:r.accepted ? r.valid+"/"+r.accepted : "无样本",
        不符:r.incompatible, 资料不足:r.unavailable, 未采纳:r.unaccepted,
        原始响应:raw.join("、") || "未验证", 模拟符合预期:(cases-failures.length)+"/"+cases };
    }));
    const totals = Object.values(report.total);
    const sum = (key:"accepted"|"valid"|"unaccepted") => totals.reduce((n,r)=>n+r[key],0);
    const reason = (key:string) => totals.reduce((n,r)=>n+(r.reasons[key]??0),0);
    console.log("历史已采纳",sum("accepted"),"条，符合当前协议",sum("valid"),"条，缺少判断快照",reason("missing-assessment"),
      "条，发言长度不符",reason("speech-length"),"条。另有未采纳记录",sum("unaccepted"),"条。");
    console.log("只按原始响应分级。已采纳对象可能经过整理，未采纳记录不用于推断协议等级。");
    console.log("模拟覆盖",actionKinds.length,"种行动。模型请求 0 次，准入写入 0 次。");
    for (const r of simulated) if (r.failures.length) console.error(actionLabels[r.kind],r.failures);
    if (sources.unreadable || sources.unknownActions) console.warn("不可读存档",sources.unreadable,"未知行动",sources.unknownActions);
  }
  if (args[1] && !Object.keys(report.models).length) process.exitCode=2;
  else if (simulated.some(r => r.failures.length) || rawResults.some(r=>!r.pass) ||
    sources.unreadable || sources.unknownActions) process.exitCode=1;
}
main().catch(()=>{console.error("离线矩阵无法运行。用法 npm run verify:actions -- [--model 模型ID] [--json]");process.exitCode=2;});
