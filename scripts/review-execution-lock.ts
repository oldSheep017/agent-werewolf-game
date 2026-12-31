// Offline operator action: never invokes a model, never modifies the archive.
import { reviewStaleExecutionLock, gameLockPath } from "../server/execution-lock";
import { join } from "node:path";
const [kind,id,confirm,...rest]=process.argv.slice(2);
if (rest.length || confirm!=="--reviewed" || !id ||
    (kind!=="--game" && kind!=="--batch")) {
  console.error("用法：npm run review:lock -- --game <存档ID> --reviewed 或 --batch <实际批次目录名> --reviewed");
  process.exitCode=2;
} else {
  try {
    const file=kind==="--game"?gameLockPath("data",id):
      /^(p01-six|p0-stability)(-[a-z0-9-]{1,32})?$/.test(id)?join("data",id,".request-budget.lock"):(()=>{throw Error("批次名不合法");})();
    const owner=reviewStaleExecutionLock(file,true);
    console.log("旧进程执行锁已解除（PID",owner.pid,"），存档和预算占用均未修改。模型请求 0 次。");
  } catch(e) {console.error(e instanceof Error?e.message:"解除执行锁失败");process.exitCode=1;}
}
