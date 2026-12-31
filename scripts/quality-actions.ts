import { existsSync, readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { ActionStore, captureId, capturePolicy } from "../server/action-capture";
import { actionKinds, actionLabels, type ActionKind } from "../shared/action-admission";
import { actionQuality } from "./action-quality";

async function main() {
  const {values:v} = parseArgs({options:{
    json:{type:"boolean"},model:{type:"string"},kind:{type:"string"},game:{type:"string"},
    replay:{type:"string"},list:{type:"boolean"},cleanup:{type:"boolean"},purge:{type:"boolean"},apply:{type:"boolean"},
  }});
  const kind = v.kind as ActionKind | undefined;
  const managing = v.cleanup || v.purge;
  if ((v.cleanup && v.purge) || (v.apply && !managing) ||
      (managing && (v.list || v.replay !== undefined || v.kind !== undefined || v.game !== undefined || v.model !== undefined)) ||
      (kind !== undefined && !actionKinds.includes(kind)) || v.model === "" ||
      (v.replay !== undefined && !captureId.test(v.replay)) ||
      (v.game !== undefined && !/^[a-f0-9]{16}$/.test(v.game))) throw Error();
  if (managing) {
    const local = existsSync(".env") ? parseEnv(readFileSync(".env","utf8")) : {};
    const store = new ActionStore("data",capturePolicy({...local,...process.env}));
    const result = store.cleanup(!!v.apply,!!v.purge);
    if (v.json) console.log(JSON.stringify(result));
    else console.log(result.apply ? "已删除" : "预览，未删除。预计清理",result.removed,"条，释放",result.freed,
      "字节，保留",result.kept,"条，共",result.bytes,"字节。");
    return;
  }
  const report = await actionQuality(new ActionStore("data"), {model:v.model,kind,id:v.replay,game:v.game});
  const {samples,total,breakdown,unreadable} = report;
  if (v.json) console.log(JSON.stringify(report,null,2));
  else {
    console.log("P0-S1.3 · 离线重放",total.attempts,"条，完整协议可判定",total.graded,
      "条，简化选票合规",total.repairValid,"/",total.repairValid+total.repairInvalid,
      "条，证据不足",total.unavailable,"条，无法读取",unreadable,"条。");
    const origins = {initial:"首次",automatic:"自动重试",resume:"续跑"};
    if (samples.length) {
      console.table(breakdown.map(r=>({模型:r.model,行动:actionLabels[r.kind],来源:origins[r.origin],
        请求:r.attempts,严格:r.strict,兼容:r.compatible,拒绝:r.blocked,
        协议通过率:r.passRate===null ? "—" : (100*r.passRate).toFixed(1)+"%",
        简票通过:r.repairValid,简票失败:r.repairInvalid,证据不足:r.unavailable})));
      const retry = report.retries;
      console.log("有首次记录的重试行动",retry.retried,"次，后续完整协议通过",retry.fullPass,
        "次，仅简票通过",retry.repairPass,"次，均未通过",retry.failed,
        "次，证据不足",retry.unavailable,"次。另有",retry.missingInitial,"组无法匹配唯一首次记录。");
      console.log("原因分布",total.reasons);
      if (v.list || v.replay) console.table(samples.map(r=>({编号:r.id,局:r.game,序号:r.request,座位:r.seat,
        行动:r.kind,来源:r.origin,协议:r.format,结果:r.status ?? r.reason,原因:r.reason,HTTP:r.http,字节:r.bytes})));
    }
    console.log("仅统计本机采集，简化选票单列。模型请求 0 次，准入写入 0 次。");
  }
  if (unreadable || (!samples.length && (v.replay || v.model || kind || v.game))) process.exitCode=2;
}
main().catch(()=>{
  console.error("离线操作失败，请检查目录权限或参数。可用 --model ID、--kind 行动、--game 局、--replay 编号、--list、--json。清理用 --cleanup 或 --purge，附加 --apply 才执行。");
  process.exitCode=2;
});
