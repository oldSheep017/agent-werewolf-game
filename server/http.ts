import { recordVoice } from "./observatory";
import { createSpeechStore } from "./studio-tts";
import { saveStudioExport } from "./studio-export";
import { DataCenter } from "./data-center";
import type { Change, Section } from "../shared/data-center";
import { parseAI } from "../shared/ai-settings";
import { parsePace } from "../shared/pace";
import { recoveryPlan, resolveChanges, validateArchive } from "./recovery";
import type { AgentSpec } from "../shared/agents";
import { checkSeats } from "../shared/lineup";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createCharacterEngine, openingMemories, werewolfExperience } from "./werewolf-characters";
import { CharacterBook } from "./characters";
import { Session } from "./session";
import { Game, RULES, replayChapters, view, type GameSize, type State } from "./engine";
import { config, modelProvider } from "./provider";
import { ModelCatalog, modelPool } from "./catalog";
import { createArchiveStore, validId, type ArchiveStore } from "./archive-store";
import { buildPostgameAnalysis } from "./analysis";
import { beginVoiceReview, voiceSnapshot } from "./review-voices";
export function createApi(
  dataDir: string,
  store: ArchiveStore = createArchiveStore(dataDir),
) {
  const speech = createSpeechStore(dataDir,undefined,fetch,event=>recordVoice(dataDir,event));
  function mapping(value:unknown,provider:unknown) {
    const catalog=speech.catalog(characters.read());
    if(provider!==catalog.provider || typeof value!=="string" || !catalog.options.some(o=>o.value===value))
      throw new Error("当前平台不支持该音色。");
    return {provider:catalog.provider,value};
  }
  const recorded = new WeakSet<Session>();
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
    if (last.result && last.mode === "model") {
      if (!recorded.has(s)) {
        try {
          const experience = werewolfExperience(last);
          if (experience) people.recordExperience(experience);
          recorded.add(s);
        } catch { console.warn("人物经历写入失败，可从本机存档补录。"); }
      }
      const review = catalog.pin(catalog.active().map(a => a.id));
      void review(() => beginVoiceReview(last, dataDir));
    }
  }
  const characters = new CharacterBook(dataDir);
  const people = createCharacterEngine(dataDir, characters);
  const catalog = new ModelCatalog(dataDir);
  const settings = () => ({ ...config(), ...catalog.info(), rules: RULES });
  const defaultMode = catalog.active().length ? "model" : "demo";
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
      defaultMode === "model" ? catalog.active() : undefined,
      undefined,
      restoredFrames,
    );
  }
  const bindSession = (s: Session) => {
    s.narrate=(personaId,text,onStart)=>speech.generate(characters.read(),personaId,text,false,undefined,"现场",onStart);
    return catalog.pin(s.game.s.players.flatMap(p => p.agent ? [p.agent.id] : []));
  };
  let withSeats = session ? bindSession(session) : catalog.run.bind(catalog);
  const draftListeners = new Set<() => void>();
  const broadcastDraft = () => { for (const notify of draftListeners) notify(); };
  if (session) session.onDraftChange = broadcastDraft;
  const center = new DataCenter(dataDir, characters, catalog,
    () => ({ id: session?.game.s.id ?? null, busy: !!(session?.running || session?.inFlight) }),
    () => { session?.close(); session = null; withSeats = catalog.run.bind(catalog); broadcastDraft(); });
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
  async function body(req: IncomingMessage, limit: number) {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += bytes.length;
      if (total > limit) throw new Error("请求内容过大");
      chunks.push(bytes);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
  }
  async function checkConnection(agent: AgentSpec) {
    const demo = new Game();
    const player = demo.s.players[0];
    player.agent = agent;
    demo.begin();
    const task = { kind: "speak" as const, playerId: player.id };
    const reply = await modelProvider(demo.packet(task), new AbortController().signal, undefined, agent);
    if (reply.outputError) throw new Error(reply.outputError);
    try { demo.validate(reply.action, task); }
    catch { throw new Error("连接成功，但模型返回的发言不符合游戏格式"); }
  }
  const handle = async (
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
      if (url.pathname === "/api/studio-tts" && req.method === "GET") {
        const id = url.searchParams.get("id");
        if (!id) send(res, 200, speech.catalog(characters.read()));
        else if(url.searchParams.get("pcm")==="1"){
          const feed=speech.feed(id);
          const cached=feed?null:await speech.read(id).catch(()=>null);
          if(!feed&&!cached){send(res,404,{error:"语音流已结束"});return true;}
          res.writeHead(200,{"Content-Type":"application/octet-stream","Cache-Control":"no-store","Cross-Origin-Resource-Policy":"same-origin"});
          if(feed)feed.attach(res);
          else res.end(cached!.subarray(44));
        } else {
          const bytes = await speech.read(id).catch(() => null);
          if (!bytes) send(res, 404, { error: "本地配音已丢失，请重新生成。" });
          else {
            res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": bytes.length,
              "Cache-Control": "private, max-age=86400", "Cross-Origin-Resource-Policy": "same-origin" });
            res.end(bytes);
          }
        }
        return true;
      }
      if (req.method === "POST" && url.pathname === "/api/studio-tts") {
        if (!origin || req.headers["x-theatre-tts"] !== "1") {
          send(res, 403, { error: "请从本机视频制作室生成配音。" });
          return true;
        }
        const b=await body(req,8192);
        if(b.action==="bind") {
          const selected=mapping(b.voice,b.provider);
          if(typeof b.personaId!=="string") throw new Error("请选择人物。");
          characters.bindVoice(b.personaId,selected.provider,selected.value,b.revision);
          send(res,200,speech.catalog(characters.read()));
        } else {
          send(res,200,await speech.generate(characters.read(), b.personaId,b.text,b.cacheOnly===true,b.revision,b.cacheOnly===true?"回放":b.source==="studio"?"制作室":"试听"));
        }
        return true;
      }
      if (req.method === "POST" && url.pathname === "/api/studio-export") {
        if (!origin || req.headers["x-theatre-export"] !== "1") {
          send(res, 403, { error: "请从本机视频制作室保存。" });
          return true;
        }
        send(res, 200, await saveStudioExport(req, dataDir, url.searchParams.get("name") ?? ""));
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/speech-stream") {
        const god = url.searchParams.get("god") === "true";
        res.writeHead(200, {"Content-Type": "text/event-stream", "Cache-Control": "no-store", "Connection": "keep-alive", "X-Accel-Buffering": "no"});
        let lastPayload = "";
        const notify = () => {
          const payload = JSON.stringify({
            liveId: session?.game.s.id ?? null,
            host: session?.host.forViewer(god),
            draft: session ? session.speechDraft(god) : null,
          });
          if (!res.destroyed && payload !== lastPayload) { lastPayload = payload; res.write("data: " + payload + "\n\n"); }
        };
        draftListeners.add(notify); notify();
        const heartbeat = setInterval(() => { if (!res.destroyed) res.write(": heartbeat\n\n"); }, 15000);
        res.on("close", () => { clearInterval(heartbeat); draftListeners.delete(notify); });
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/character-history") {
        const history = people.history(url.searchParams.get("id") ?? "");
        send(res, 200, { ...history, memories: url.searchParams.get("all") === "true" ? history.memories : history.memories.slice(0, 50) });
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/characters") {
        send(res, 200, characters.read());
        return true;
      }
      if (req.method === "GET" && url.pathname.startsWith("/api/portraits/")) {
        const image = characters.image(url.pathname.slice("/api/portraits/".length));
        if (!image) send(res, 404, { error: "未找到立绘" });
        else {
          res.writeHead(200, { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=31536000, immutable", "Cross-Origin-Resource-Policy": "same-origin" });
          res.end(image);
        }
        return true;
      }
      if (req.method === "GET" && url.pathname === "/api/config") {
        send(res, 200, settings());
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
        const records = (await store.list(url.searchParams.get("scope") === "local")).sort((a, b) =>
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
      if (url.pathname === "/api/data") {
        const b = await body(req, 192 * 1024 * 1024);
        if (b.kind === "summary") send(res,200,center.summary(b.force === true));
        else if (b.kind === "export") send(res,200,center.export(b.sections as Section[],b.ids as string[],b.person as string));
        else if (b.kind === "preview" || b.kind === "apply") {
          if (b.kind === "apply" && typeof b.token !== "string") throw new Error("请先确认操作");
          send(res,200,center.change(b.op as Change,String(b.revision),b.kind === "apply" ? String(b.token) : undefined));
        } else throw new Error("未知数据操作");
        return true;
      }
      const b = await body(req, url.pathname === "/api/characters" ? 3 * 1024 * 1024 : 8192);
      if (url.pathname === "/api/characters") {
        send(res, 200, characters.save(b,b.voiceChoice ? mapping(b.voiceChoice,b.voiceProvider) : undefined));
        return true;
      }
      if (url.pathname === "/api/models/test") {
        send(res, 200, await catalog.test(b, checkConnection));
        return true;
      }
      if (url.pathname === "/api/models/probe") {
        send(res, 200, await catalog.probe(b.id, checkConnection));
        return true;
      }
      if (url.pathname.startsWith("/api/models/")) {
        switch (url.pathname) {
          case "/api/models/window": catalog.setWindow(b.id, b.contextWindow); break;
          case "/api/models/add": catalog.add(b.token); break;
          case "/api/models/toggle": catalog.toggle(b.id, b.enabled); break;
          case "/api/models/remove": catalog.remove(b.id); break;
          case "/api/models/restore": catalog.restore(b.id); break;
          default: throw new Error("未知的模型操作");
        }
        send(res, 200, settings());
        return true;
      }
      if (url.pathname === "/api/resume") {
        const id = b.id;
        if (typeof id !== "string" || !validId(id)) throw new Error("存档编号无效");
        const previous = session;
        const liveId = previous?.game.s.id ?? null;
        const same = liveId === id;
        const history = await frames(id);
        if (session !== previous) throw new Error("现场已切换，请重新打开存档");
        const last = validateArchive(history, id);
        const preview = () => recoveryPlan(last, history.length, liveId, catalog, b.god === true);
        const plan = same ? withSeats(preview) : preview();
        if (b.confirm !== true) {
          send(res, 200, plan);
          return true;
        }
        if (b.liveId !== liveId || b.frameCount !== history.length)
          throw new Error("现场或存档进度已变化，请重新选择续局");
        if (previous?.inFlight || previous?.running)
          throw new Error("请先暂停现场并等待当前请求结束");
        const changes = resolveChanges(plan, b.replacements ?? {}, catalog);
        // Build and validate first. The current session stays intact on failure.
        if (!same || changes.size) {
          const next = new Session("demo", undefined, undefined, persist, undefined, undefined, history);
          for (const player of next.game.s.players) {
            const agent = changes.get(player.id);
            if (agent) player.agent = { ...agent };
          }
          if (changes.size) {
            next.error = null;
            next.commit();
          } else persist(next);
          withSeats = same ? withSeats(() => bindSession(next)) : bindSession(next);
          session = next;
          next.onDraftChange = broadcastDraft;
          previous?.close();
          if (previous && !same) void store.flush(previous.game.s.id);
          broadcastDraft();
        }
        send(res, 200, { id });
        return true;
      }
      if (url.pathname === "/api/new") {
        if (b.mode !== "demo" && b.mode !== "model")
          throw new Error("请选择演示或真实模型模式");
        if (b.mode === "model" && !config().ready)
          throw new Error("请先在模型接入中启用至少一个模型");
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
        if (b.seats !== undefined) checkSeats(b.seats, size, b.mode === "demo");
        const pool = b.mode === "model" ? modelPool() : undefined;
        const next = new Session(
          b.mode,
          { rounds, calls, ...(b.ai === undefined ? {} : { ai: parseAI(b.ai) }) },
          undefined,
          persist,
          pool,
          size as GameSize,
          undefined,
          b.board === "wolfKing" ? "wolfKing" : "standard",
          characters.read().people,
          b.seats,
          state => {
            try { return openingMemories(people, state); }
            catch { console.warn("人物经历不可用，本局仅使用原始人物设定。"); }
          },
        );
        const previous = session;
        withSeats = bindSession(next);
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
      if (url.pathname === "/api/voice-complete") {
        session.finishVoice(b.cue);
        send(res,200,{ok:true});
        return true;
      }
      if (url.pathname === "/api/stage-complete") {
        session.finishShow(b.cue);
        send(res, 200, {ok:true});
        return true;
      }
      if (url.pathname === "/api/pause") {
        session.pause();
        void store.flush(session.game.s.id);
        send(res, 200, { ok: true });
        return true;
      }
      if (url.pathname === "/api/pace") {
        const previous = session.pace;
        session.pace = parsePace(b.pace);
        if (!session.pace.nightHost || session.pace.fastNight || previous.voice !== session.pace.voice || previous.nightDetails !== session.pace.nightDetails)
          session.host.stop();
        if(!session.pace.voice) session.finishVoice(session.speechDraft()?.audio?.cue);
        send(res, 200, { ok: true });
        return true;
      }
      if (url.pathname === "/api/run") {
        if (b.pace !== undefined) session.pace = parsePace(b.pace);
        const active = session;
        withSeats(() => active.run());
        send(res, 200, { ok: true });
        return true;
      }
      if (url.pathname === "/api/step") {
        if (b.pace !== undefined) session.pace = parsePace(b.pace);
        const active = session;
        void withSeats(() => active.step()).catch((e) => {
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
  return (req: IncomingMessage, res: ServerResponse) => catalog.run(() => handle(req, res));
}
