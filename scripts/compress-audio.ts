/**
 * 把 assets/audio-wav/ 里的原始 WAV 压成浏览器可循环播放的 FLAC，输出到 client/public/audio/。
 * 用法：tsx scripts/compress-audio.ts          无损 FLAC（默认，循环无接缝）
 *       tsx scripts/compress-audio.ts --aac    有损 AAC/M4A（更小，但有编码器延迟，循环可能有微小间隙）
 * 依赖 macOS 自带的 afconvert；其他平台请先安装 ffmpeg 并改写命令。
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = resolve(root, "assets/audio-wav");
const outDir = resolve(root, "client/public/audio");
const aac = process.argv.includes("--aac");
const tracks = ["day-discussion-sampled-v2", "night-moonlight-v1"];

const hasAfconvert = (process.env.PATH ?? "")
  .split(":")
  .some((dir) => existsSync(resolve(dir, "afconvert")));
if (!hasAfconvert)
  throw new Error("未找到 afconvert：本脚本需要 macOS；其他平台请改用 ffmpeg 转码。");
mkdirSync(outDir, { recursive: true });
for (const name of tracks) {
  const input = resolve(sourceDir, `${name}.wav`);
  if (!existsSync(input)) throw new Error(`缺少原始音轨：${input}`);
  const output = resolve(outDir, aac ? `${name}.m4a` : `${name}.flac`);
  execFileSync(
    "afconvert",
    aac
      ? ["-f", "m4af", "-d", "aac ", "-b", "64000", "-o", output, input]
      : ["-f", "flac", "-d", "flac", "-o", output, input],
  );
  const before = statSync(input).size, after = statSync(output).size;
  console.log(
    `${name}: ${(before / 1024 / 1024).toFixed(2)} MB → ${(after / 1024).toFixed(0)} KB ` +
      `(${(100 - (after / before) * 100).toFixed(1)}% 缩减)`,
  );
}
console.log(
  aac
    ? "AAC 模式：前端需把 TheatreMusic.tsx 的扩展名改为 .m4a，并在 dev.ts 提供 audio/mp4。"
    : "FLAC 模式：无损，采样与源一致，循环无接缝。",
);
