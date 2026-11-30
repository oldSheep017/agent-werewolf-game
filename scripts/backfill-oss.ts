import { existsSync, readdirSync, statSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "node:process";
import { createOssMirror, ossSettings } from "../server/oss-mirror";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(resolve(root, ".env"))) loadEnvFile(resolve(root, ".env"));
const settings = ossSettings();
if (!settings) throw new Error("OSS 未启用：请先将 .env 中的 ARCHIVE_STORE 改为 oss");
const dir = resolve(root, "data");
const files = readdirSync(dir).filter((file) => file.endsWith(".json"));
const bytes = files.reduce((sum, file) => sum + statSync(join(dir, file)).size, 0);
console.log(`目标：oss://${settings.bucket}/${settings.prefix}/`);
console.log(`本地候选：${files.length} 份，${(bytes / 1024 / 1024).toFixed(1)} MiB`);
if (!process.argv.includes("--yes")) {
  console.log("当前为预演，未连接 OSS。确认后执行：npm run archive:backfill -- --yes");
  process.exit(0);
}
const mirror = createOssMirror(dir);
if (!mirror) throw new Error("OSS 未启用");
const { queued, skipped } = await mirror.backfillLocal();
console.log(`补传完成：成功 ${mirror.uploaded}，失败 ${mirror.failed}，跳过 ${skipped}，候选 ${queued}`);
if (mirror.failed) {
  console.error(`最后错误：${mirror.lastError ?? "未知错误"}`);
  process.exitCode = 1;
}
