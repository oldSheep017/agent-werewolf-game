import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "node:process";
import { createServer as createViteServer } from "vite";
import { createApi } from "../server/http";
import { createArchiveStore } from "../server/archive-store";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(resolve(root, ".env"))) loadEnvFile(resolve(root, ".env"));
const production = process.argv.includes("--production");
const archiveStore = createArchiveStore(resolve(root, "data"));
const api = createApi(resolve(root, "data"), archiveStore);
const server = createServer(async (req, res) => {
  try {
    if (await api(req, res)) return;
    if (!production) {
      vite!.middlewares(req, res, () => {
        res.statusCode = 404;
        res.end("Not found");
      });
      return;
    }
    let path = decodeURIComponent(
      new URL(req.url ?? "/", "http://localhost").pathname,
    );
    if (path === "/") path = "/index.html";
    const file = resolve(root, "dist", "." + path),
      dist = resolve(root, "dist");
    if (!file.startsWith(dist + "/") || !existsSync(file)) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    res.setHeader(
      "Content-Type",
      (
        {
          ".html": "text/html; charset=utf-8",
          ".js": "text/javascript",
          ".css": "text/css",
          ".svg": "image/svg+xml",
          ".ico": "image/x-icon",
          ".png": "image/png",
          ".webp": "image/webp",
          ".wav": "audio/wav",
          ".flac": "audio/flac",
          ".mp3": "audio/mpeg",
          ".m4a": "audio/mp4",
        } as Record<string, string>
      )[extname(file)] ?? "application/octet-stream",
    );
    res.end(readFileSync(file));
  } catch {
    res.statusCode = 500;
    res.end("Local server error");
  }
});
const vite = production
  ? null
  : await createViteServer({
      configFile: resolve(root, "vite.config.ts"),
      server: { middlewareMode: true, hmr: { server } },
      appType: "spa",
    });
let port = Number(process.env.PORT ?? 5196);
if (!Number.isInteger(port) || port < 1024 || port > 65500) port = 5196;
async function listen() {
  for (let n = 0; n < 100; n++, port++) {
    try {
      await new Promise<void>((ok, fail) => {
        const onError = (e: Error) => {
          server.off("listening", onListen);
          fail(e);
        };
        const onListen = () => {
          server.off("error", onError);
          ok();
        };
        server.once("error", onError);
        server.once("listening", onListen);
        server.listen(port, "127.0.0.1");
      });
      console.log(
        `\n  月下疑局 · 智能体狼人杀剧场\n  Local: http://127.0.0.1:${port}\n  ${production ? "本地生产预览" : "React 开发模式"} · 仅监听本机\n`,
      );
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
    }
  }
  throw new Error("没有可用的本地端口");
}
await listen();
// 退出前把仍在节流队列里的存档传完，最多等 15 秒，避免网络阻塞关停。
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void Promise.race([
      archiveStore.flush().catch(() => {}),
      new Promise<void>((done) => setTimeout(done, 15000)),
    ]).finally(() => process.exit(0));
  });
}
