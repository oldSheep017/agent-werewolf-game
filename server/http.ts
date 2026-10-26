import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Session } from "./session";
import { RULES, view, type State } from "./engine";
import { config } from "./provider";
import { modelPool } from "./catalog";
const validId = (id: string) => /^[a-f0-9-]{36}$/.test(id);
export function createApi(dataDir: string) {
  mkdirSync(dataDir, { recursive: true });
  function persist(s: Session) {
    if (s.closed) return;
    const file = join(dataDir, `${s.game.s.id}.json`);
    writeFileSync(
      file + ".tmp",
      JSON.stringify({ schemaVersion: 1, frames: s.frames }),
      { mode: 0o600 },
    );
    renameSync(file + ".tmp", file);
  }
  const defaultMode =
    config().ready && modelPool().length >= 6 ? "model" : "demo";
  let session = new Session(
    defaultMode,
    { rounds: 8, calls: 120 },
    undefined,
    persist,
    defaultMode === "model" ? modelPool() : undefined,
  );
  const send = (res: ServerResponse, status: number, data: unknown) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(data));
  };
  function record(id: string): State[] {
    if (!validId(id)) throw new Error("记录编号不合法");
    const data = JSON.parse(readFileSync(join(dataDir, id + ".json"), "utf8"));
    if (data.schemaVersion !== 1 || !Array.isArray(data.frames))
      throw new Error("记录版本不支持");
    return data.frames;
  }
  function frames(id: string | null) {
    return !id || id === session.game.s.id ? session.frames : record(id);
  }
  async function body(req: IncomingMessage) {
    let result = "";
    for await (const chunk of req) {
      result += chunk;
      if (Buffer.byteLength(result) > 8192) throw new Error("请求内容过大");
    }
    return JSON.parse(result || "{}") as Record<string, unknown>;
  }
  return async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> => {
    const host = req.headers.host ?? "";
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) {
      send(res, 403, { error: "只允许本机访问" });
      return true;
    }
    const url = new URL(req.url ?? "/", `http://${host}`);
    if (!url.pathname.startsWith("/api/")) return false;
    const origin = req.headers.origin;
    if (origin && origin !== `http://${host}`) {
      send(res, 403, { error: "拒绝跨来源请求" });
      return true;
    }
    try {
      if (req.method === "GET" && url.pathname === "/api/config") {
        send(res, 200, { ...config(), rules: RULES });
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/state") {
        const id = url.searchParams.get("id"),
          god = url.searchParams.get("god") === "true",
          raw = url.searchParams.get("cursor");
        const cursor = raw === null ? undefined : Number(raw);
        if (cursor !== undefined && !Number.isInteger(cursor))
          throw new Error("回放位置无效");
        if (!id || id === session.game.s.id)
          send(res, 200, session.inspect(god, cursor));
        else {
          const fs = record(id);
          const i = Math.min(
            Math.max(cursor ?? fs.length - 1, 0),
            fs.length - 1,
          );
          send(res, 200, {
            ...view(fs[i], god),
            cursor: i,
            frameCount: fs.length,
            running: false,
            inFlight: false,
            pending: false,
            error: null,
            liveId: session.game.s.id,
          });
        }
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/records") {
        const records = readdirSync(dataDir)
          .filter((f) => f.endsWith(".json") && validId(f.slice(0, -5)))
          .flatMap((file) => {
            try {
              const f = record(file.slice(0, -5)),
                s = f.at(-1)!;
              return [
                {
                  id: s.id,
                  createdAt: s.createdAt,
                  mode: s.mode,
                  round: s.round,
                  result: s.result,
                  frameCount: f.length,
                },
              ];
            } catch {
              return [];
            }
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        send(res, 200, records);
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/export") {
        const god = url.searchParams.get("god") === "true";
        send(res, 200, {
          schemaVersion: 1,
          viewpoint: god ? "god" : "public",
          exportedAt: new Date().toISOString(),
          frames: frames(url.searchParams.get("id")).map((s) => view(s, god)),
        });
        return true;
      }
      if (req.method !== "POST") {
        send(res, 404, { error: "接口不存在" });
        return true;
      }
      if (!req.headers["content-type"]?.startsWith("application/json"))
        throw new Error("需要 JSON 请求");
      const b = await body(req);
      if (url.pathname === "/api/new") {
        if (b.mode !== "demo" && b.mode !== "model")
          throw new Error("请选择演示或真实模型模式");
        if (b.mode === "model" && !config().ready)
          throw new Error("真实模型未配置，请先填写本机 .env 并重启");
        const rounds = Number(b.rounds ?? 8),
          calls = Number(b.calls ?? 120);
        if (
          !Number.isInteger(rounds) ||
          rounds < 1 ||
          rounds > 12 ||
          !Number.isInteger(calls) ||
          calls < 1 ||
          calls > 200
        )
          throw new Error("轮数范围 1—12，请求预算范围 1—200");
        const pool = b.mode === "model" ? modelPool() : undefined;
        if (b.mode === "model" && (!pool || pool.length < 6))
          throw new Error("真实模式需要至少六个不同模型，请检查 models.json");
        const next = new Session(
          b.mode,
          { rounds, calls },
          undefined,
          persist,
          pool,
        );
        session.close();
        session = next;
        send(res, 200, { id: session.game.s.id });
        return true;
      }
      if (b.id !== session.game.s.id)
        throw new Error("这不是当前对局，请返回现场");
      if (url.pathname === "/api/pause") {
        session.pause();
        send(res, 200, { ok: true });
        return true;
      }
      if (url.pathname === "/api/run") {
        session.run();
        send(res, 200, { ok: true });
        return true;
      }
      if (url.pathname === "/api/step") {
        const active = session;
        void active.step().catch((e) => {
          active.error = e.message;
        });
        send(res, 200, { ok: true });
        return true;
      }
      send(res, 404, { error: "接口不存在" });
      return true;
    } catch (e) {
      send(res, 400, { error: e instanceof Error ? e.message : "请求失败" });
      return true;
    }
  };
}
