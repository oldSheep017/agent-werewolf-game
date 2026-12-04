import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Session } from "./session";
import { RULES, replayChapters, view, type GameSize, type State } from "./engine";
import { config } from "./provider";
import { modelPool } from "./catalog";
import { createArchiveStore, validId, type ArchiveStore } from "./archive-store";
import { buildPostgameAnalysis } from "./analysis";
import { beginVoiceReview, voiceSnapshot } from "./review-voices";
export function createApi(
  dataDir: string,
  store: ArchiveStore = createArchiveStore(dataDir),
) {
  function persist(s: Session) {
    if (s.closed) return;
    const last = s.frames.at(-1)!;
    store.save(
      s.game.s.id,
      JSON.stringify({ schemaVersion: 1, frames: s.frames }),
      {
        createdAt: last.createdAt,
        mode: last.mode,
        round: last.round,
        result: last.result,
        frameCount: s.frames.length,
      },
    );
    if (last.result && last.mode === "model") void beginVoiceReview(last, dataDir);
  }
  const defaultMode =
    config().ready && modelPool().length >= 6 ? "model" : "demo";
  const restoreId = process.env.WEREWOLF_RESTORE_ID;
  let restoredFrames: State[] | undefined;
  if (restoreId) {
    if (!validId(restoreId)) throw new Error("恢复存档编号不合法");
    const saved = JSON.parse(readFileSync(join(dataDir, restoreId + ".json"), "utf8"));
    if (saved.schemaVersion !== 1 || !Array.isArray(saved.frames) || !saved.frames.length || saved.frames.at(-1)?.id !== restoreId)
      throw new Error("恢复存档无效");
    restoredFrames = saved.frames;
  }
  // 未入席前不建局、不写存档。只有恢复指定对局时才直接回到现场。
  let session: Session | null = null;
  if (restoredFrames) {
    session = new Session(
      defaultMode,
      { rounds: 8, calls: 120 },
      undefined,
      persist,
      defaultMode === "model" ? modelPool() : undefined,
      undefined,
      restoredFrames,
    );
  }
  const draftListeners = new Set<() => void>();
  const broadcastDraft = () => { for (const notify of draftListeners) notify(); };
  if (session) session.onDraftChange = broadcastDraft;
  const send = (res: ServerResponse, status: number, data: unknown) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(data));
  };
  async function record(id: string): Promise<State[]> {
    if (!validId(id)) throw new Error("记录编号不合法");
    return store.read(id);
  }
  async function frames(id: string | null): Promise<State[]> {
    if (session && (!id || id === session.game.s.id)) return session.frames;
    if (!id) throw new Error("尚未入席");
    return record(id);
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
      if (req.method === "GET" && url.pathname === "/api/speech-stream") {
        const god = url.searchParams.get("god") === "true";
        res.writeHead(200, {"Content-Type": "text/event-stream", "Cache-Control": "no-store", "Connection": "keep-alive", "X-Accel-Buffering": "no"});
        let lastPayload = "";
        const notify = () => {
          const payload = JSON.stringify({
            liveId: session?.game.s.id ?? null,
            draft: session ? session.speechDraft(god) : null,
          });
          if (!res.destroyed && payload !== lastPayload) { lastPayload = payload; res.write("data: " + payload + "\n\n"); }
        };
        draftListeners.add(notify); notify();
        const heartbeat = setInterval(() => { if (!res.destroyed) res.write(": heartbeat\n\n"); }, 15000);
        res.on("close", () => { clearInterval(heartbeat); draftListeners.delete(notify); });
        return true;
      }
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
        if (!id || (session && id === session.game.s.id)) {
          if (!session) {
            send(res, 200, { lobby: true });
            return true;
          }
          send(res, 200, session.inspect(god, cursor));
        } else {
          const fs = await record(id as string);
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
            liveId: session?.game.s.id ?? null,
            chapters: replayChapters(fs),
          });
        }
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/analysis") {
        const fs = await frames(url.searchParams.get("id"));
        const last = fs.at(-1)!;
        if (last.stage !== "finished" || !last.result)
          throw new Error("对局尚未结束，暂时无法生成赛后复盘");
        const report = buildPostgameAnalysis(last);
        if (last.mode === "model") void beginVoiceReview(last, dataDir);
        send(res, 200, { ...report, voices: last.mode === "model" ? voiceSnapshot(dataDir, last.id) : null });
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/records") {
        const records = (await store.list()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
        send(res, 200, records);
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/export") {
        const god = url.searchParams.get("god") === "true";
        const archives = await frames(url.searchParams.get("id"));
        send(res, 200, {
          schemaVersion: 1,
          viewpoint: god ? "god" : "public",
          exportedAt: new Date().toISOString(),
          frames: archives.map((s) => view(s, god)),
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
          calls = Number(b.calls ?? 120),
          size = Number(b.size ?? 6);
        if (
          !Number.isInteger(rounds) ||
          rounds < 1 ||
          rounds > 12 ||
          !Number.isInteger(calls) ||
          calls < 1 ||
          calls > 200
        )
          throw new Error("轮数范围 1—12，请求预算范围 1—200");
        if (![6, 9, 12].includes(size))
          throw new Error("仅支持六人、九人、十二人局");
        const pool = b.mode === "model" ? modelPool() : undefined;
        if (b.mode === "model" && (!pool || pool.length < size))
          throw new Error(
            `真实模式需要至少 ${size} 个不同模型，请检查 models.json`,
          );
        const next = new Session(
          b.mode,
          { rounds, calls },
          undefined,
          persist,
          pool,
          size as GameSize,
          undefined,
          b.board === "wolfKing" ? "wolfKing" : "standard",
        );
        const previous = session;
        session = next;
        session.onDraftChange = broadcastDraft;
        previous?.close();
        if (previous) void store.flush(previous.game.s.id);
        broadcastDraft();
        send(res, 200, { id: session.game.s.id });
        return true;
      }
      if (!session) throw new Error("尚未入席");
      if (b.id !== session.game.s.id)
        throw new Error("这不是当前对局，请返回现场");
      if (url.pathname === "/api/pause") {
        session.pause();
        void store.flush(session.game.s.id);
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
