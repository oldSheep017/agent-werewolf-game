// Local, read-only verification by default. No project modules, env loading or network.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, lstatSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifestPath = join(root, "docs/p0-s1-baseline.json");
const directories = ["admin", "client/src", "scripts", "server", "shared", "tests"];
const files = [
  ".env.example", ".gitignore", "README.md", "client/index.html",
  "docs/p0-s1.7-acceptance.md", "docs/p0-s1-baseline.md",
  "docs/p0-s1-real-model-acceptance.md", "package.json", "package-lock.json",
  "tsconfig.json", "vite.config.ts",
];
function snapshot() {
  const entries = [];
  function visit(relative) {
    const path = join(root, relative);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw Error("基线范围内不允许符号链接：" + relative);
    if (stat.isDirectory()) {
      for (const n of readdirSync(path).sort()) {
        // Hidden/local configuration and generated dependency directories are not source.
        if (n.startsWith(".") || n === "node_modules" || n === "dist") continue;
        visit(relative + "/" + n);
      }
    } else if (stat.isFile()) {
      entries.push({ path: relative, sha256: createHash("sha256").update(readFileSync(path)).digest("hex") });
    } else throw Error("不支持的文件类型：" + relative);
  }
  for (const path of [...directories, ...files]) visit(path);
  return entries.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
function main() {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 1 && ["--check", "--freeze"].includes(args[0])))
    throw Error("用法：node scripts/p0-s1-baseline.mjs [--check | --freeze]");
  if (args[0] === "--freeze") {
    const manifest = {
      schemaVersion: 1,
      id: "p0-s1-20261231-rc1-offline",
      date: "2026-12-31",
      status: "offline-engineering-pass-real-model-pending",
      headRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
      dirtyWorktreeAtFreeze: Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()),
      scope: { directories, files },
      entries: snapshot(),
    };
    // Never silently overwrite the frozen baseline.
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    console.log("已固化离线工程基线", manifest.id, manifest.entries.length, "份文件");
    return;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.schemaVersion !== 1 || manifest.id !== "p0-s1-20261231-rc1-offline" ||
      JSON.stringify(manifest.scope) !== JSON.stringify({ directories, files }) ||
      !Array.isArray(manifest.entries) || !manifest.entries.length ||
      manifest.entries.some(e => typeof e.path !== "string" || !/^[0-9a-f]{64}$/.test(e.sha256)) ||
      new Set(manifest.entries.map(e => e.path)).size !== manifest.entries.length)
    throw Error("基线清单无效");
  const expected = new Map(manifest.entries.map(e => [e.path, e.sha256]));
  const current = new Map(snapshot().map(e => [e.path, e.sha256]));
  const changes = [
    ...[...expected].filter(([path, sha]) => current.get(path) !== sha)
      .map(([path]) => [current.has(path) ? "变更" : "缺失", path]),
    ...[...current.keys()].filter(path => !expected.has(path)).map(path => ["新增", path]),
  ];
  if (changes.length) {
    for (const [kind, path] of changes) console.error(kind, path);
    console.error("基线不一致：", changes.length, "处差异；需重新验证，不自动更新基线。");
    process.exitCode = 1;
  } else {
    console.log("基线一致", manifest.id, current.size + "/" + expected.size, "份文件；未运行模型。");
  }
}
try { main(); } catch (e) {
  console.error("基线核验/固化失败：", e.message);
  process.exitCode = 2;
}
