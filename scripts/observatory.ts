import { listenLocal } from "./listen-local";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { openObservatory } from "../server/observatory";

const startPort = Number(process.env.ADMIN_PORT || 5197);
if (!Number.isInteger(startPort) || startPort < 1024 || startPort > 65535)
  throw Error("ADMIN_PORT 无效");
const db = openObservatory(resolve("data"));
const server = createServer(async (req, res) => {
  const host = req.headers.host;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
  );
  if (
    req.method !== "GET" ||
    ![`127.0.0.1:${port}`, `localhost:${port}`].includes(host ?? "") ||
    (req.headers.origin && req.headers.origin !== "http://" + host) ||
    req.headers["sec-fetch-site"] === "cross-site"
  ) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url?.split("?")[0] ?? "";
  if (path === "/api/overview") {
    try {
      const json = JSON.stringify(db.snapshot());
      res.writeHead(200, { "Content-Type": "application/json" }).end(json);
    } catch {
      res.writeHead(500).end();
    }
    return;
  }
  const file =
    path === "/"
      ? "admin/dist/index.html"
      : /^\/assets\/[\w.-]+\.(css|js)$/.test(path)
      ? "admin/dist" + path
      : /^\/cast\/[a-z]+-idle\.webp$/.test(path) || path === "/favicon.png"
      ? "client/public" + path
      : "";
  const type: Record<string, string> = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".html": "text/html; charset=utf-8",
    ".webp": "image/webp",
    ".png": "image/png",
  };
  try {
    if (!file) throw Error();
    const bytes = await readFile(file);
    res.writeHead(200, { "Content-Type": type[extname(file)] }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
server.on("close", () => db.close());
const port = await listenLocal(server, startPort);
console.log("月下疑局 · 观测台  http://127.0.0.1:" + port);
