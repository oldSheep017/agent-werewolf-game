import { randomUUID } from "node:crypto";
import { mkdir, open, rename, unlink } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";

// Accept only generated movie containers. Never use a client path or replace a previous cut.
export async function saveStudioExport(req: IncomingMessage, dataDir: string, name: string) {
  const mime = req.headers["content-type"];
  const ext = mime === "video/mp4" ? "mp4" : mime === "video/webm" ? "webm" : null;
  if (!ext || !name.endsWith("." + ext)) throw new Error("仅支持 MP4 和 WebM 成片。");
  const size = Number(req.headers["content-length"]);
  if (!Number.isSafeInteger(size) || size < 12 || size > 8 * 1024 ** 3)
    throw new Error("成片大小无效或超过 8 GB，请分段保存。");
  const title = Array.from(name.slice(0, -ext.length - 1).replace(/[^\p{L}\p{N} _-]/gu, "-").trim())
    .slice(0, 52).join("") || "月下疑局";
  const dir = join(dataDir,"exports");
  await mkdir(dir,{recursive:true});
  const path = join(dir, title + "-" + randomUUID().slice(0,12) + "." + ext);
  const temp = path + ".part";
  const file = await open(temp,"wx",0o600);
  try {
    try {
      let bytes = 0;
      const header = Buffer.alloc(12);
      for await (const chunk of req) {
        if (bytes < header.length) chunk.copy(header,bytes,0,header.length-bytes);
        bytes += chunk.length;
        if (bytes > size) throw new Error("成片大小异常。");
        await file.writeFile(chunk);
      }
      if (bytes !== size || (ext === "mp4" ? header.toString("ascii",4,8) !== "ftyp" : header.readUInt32BE() !== 0x1a45dfa3))
        throw new Error("成片不完整或格式有误。");
      await file.sync();
    } finally { await file.close(); }
    await rename(temp,path);
    return {path,size};
  } catch (error) {
    await unlink(temp).catch(()=>{});
    throw error;
  }
}
