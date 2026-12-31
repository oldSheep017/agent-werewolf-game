import { modelLevels } from "../shared/model-level";
import { battleSeats } from "./competition";
import { awarenessReport } from "./awareness";
import type { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import type { State } from "./engine";
import type {
  Match,
  Metrics,
  Snapshot,
  VoiceEvent,
} from "../shared/observatory";
import { gameFile } from "./data-files";
import { portraits } from "../shared/portraits";

function connect(dir: string) {
  mkdirSync(dir, { recursive: true });
  const { DatabaseSync } = createRequire(import.meta.url)(
    "node:sqlite"
  ) as typeof import("node:sqlite");
  const db = new DatabaseSync(join(dir, "observatory.sqlite"));
  db.exec(`PRAGMA busy_timeout=200;
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS voice_events(
 created TEXT NOT NULL,persona TEXT,voice TEXT,provider TEXT,model TEXT,source TEXT,outcome TEXT,
 chars INTEGER,seconds REAL,elapsed INTEGER);`);
  return db;
}
// Voice telemetry is independent of the rebuildable archive index. Never persist the script or credentials.
export function recordVoice(dir: string, event: VoiceEvent) {
  let db: DatabaseSync | undefined;
  try {
    db = connect(dir);
    db.prepare("INSERT INTO voice_events VALUES(?,?,?,?,?,?,?,?,?,?)").run(
      new Date().toISOString(),
      event.persona,
      event.voice,
      event.provider,
      event.model,
      event.source,
      event.outcome,
      event.chars,
      event.seconds,
      event.elapsed
    );
  } catch {
    console.warn("观测台未能记录本次语音统计。");
  } finally {
    db?.close();
  }
}

function metrics(u: Metrics | undefined): Metrics | null {
  if (!u) return null;
  const {
    calls,
    failures,
    elapsedMs,
    inputTokens,
    outputTokens,
    unknownUsage,
  } = u;
  if (
    ![
      calls,
      failures,
      elapsedMs,
      inputTokens,
      outputTokens,
      unknownUsage,
    ].every((n) => Number.isFinite(n) && n >= 0)
  )
    return null;
  return {
    calls,
    failures,
    elapsedMs,
    inputTokens,
    outputTokens,
    unknownUsage,
  };
}
export function summarize(s: State, frames: State[] = []): Match {
  if (
    !["model", "demo"].includes(s.mode) ||
    !Number.isFinite(Date.parse(s.createdAt)) ||
    ![6, 9, 12].includes(s.players.length) ||
    ![null, "good", "wolves", "aborted", "draw"].includes(s.result) ||
    !Number.isInteger(s.round)
  )
    throw Error("存档格式异常");
  const usage = s.mode === "model" ? metrics(s.usage) : null;
  const lines = s.events.filter(
    (e) => e.audience === "public" && ["speech", "lastWords"].includes(e.type)
  );
  const count = (events: typeof lines) => ({
    speeches: events.length,
    chars: events.reduce((n, e) => n + Array.from(e.text).length, 0),
  });
  const settled = s.result === "good" || s.result === "wolves";
  const models = Object.entries(usage ? s.usage.byModel ?? {} : {}).flatMap(
    ([id, u]) => {
      const m = metrics(u);
      return m ? [{ id, usage: m }] : [];
    }
  );
  const ballots = settled
    ? s.events.filter((e) => e.type === "votes" && e.audience === "public")
    : [];
  const cast = s.players.flatMap((p) => {
    const wolf = p.role === "wolf" || p.role === "wolfKing";
    const modelIds = new Set(
      (s.audits ?? [])
        .filter((a) => a.playerId === p.id && a.modelId)
        .map((a) => a.modelId!)
    );
    if (p.agent?.modelId) modelIds.add(p.agent.modelId);
    const targets = wolf
      ? []
      : ballots.flatMap((e) => {
          const target = (e.data as { votes?: Record<string, string | null> })
            ?.votes?.[p.id];
          return s.players.filter((other) => other.id === target);
        });
    return [
      {
        id: p.personaId ?? null,
        votes: targets.length,
        hits: targets.filter((t) => t.role === "wolf" || t.role === "wolfKing")
          .length,
        name: p.name,
        portrait: portraits.get(p.portrait ?? p.name) ?? "",
        model: usage && modelIds.size === 1 ? [...modelIds][0] : null,
        ...count(lines.filter((e) => e.playerId === p.id)),
        won: settled ? (s.result === "wolves") === wolf : null,
        mood: settled
          ? (s.monologues ?? []).flatMap((m) =>
              m.playerId === p.id && m.emotion ? [m.emotion.mood] : []
            )
          : [],
      },
    ];
  });
  return {
    id: s.id,
    awareness: awarenessReport(s, frames),
    inspected: !s.result || s.result === "aborted" ? 0 : (s.audits??[]).filter(a=>a.packet?.task && (a.response || a.awareness || /^(目标非法|不能使用解药|毒药目标)/.test(a.error??""))).length,
    created: new Date(s.createdAt).toISOString(),
    mode: s.mode,
    size: s.players.length,
    board: s.board ?? "standard",
    round: s.round,
    result: s.result,
    ...count(lines),
    usage,
    cost:
      usage &&
      usage.calls > 0 &&
      s.usage.costAvailable &&
      !usage.unknownUsage &&
      Number.isFinite(s.usage.estimatedCost)
        ? s.usage.estimatedCost
        : null,
    models,
    cast,
  };
}

export function openObservatory(dir: string) {
  const db = connect(dir);
  db.exec(
    "CREATE TABLE IF NOT EXISTS archives(id TEXT PRIMARY KEY,stamp TEXT NOT NULL,summary TEXT)"
  );
  const save = db.prepare("INSERT OR REPLACE INTO archives VALUES(?,?,?)");
  const drop = db.prepare("DELETE FROM archives WHERE id=?");
  function index() {
    const old = new Map(
      db
        .prepare("SELECT id,stamp FROM archives")
        .all()
        .map((r) => [String(r.id), r.stamp])
    );
    for (const file of readdirSync(dir).filter((f) => gameFile.test(f))) {
      const id = file.slice(0, -5),
        path = join(dir, file);
      const previous = old.get(id);
      old.delete(id);
      let stamp = "",
        summary: string | null = null;
      try {
        const stat = lstatSync(path);
        if (!stat.isFile()) throw Error();
        stamp = ["v11", stat.ino, stat.mtimeMs, stat.ctimeMs, stat.size].join(
          "-"
        );
        if (previous === stamp) continue;
        const data = JSON.parse(readFileSync(path, "utf8"));
        const last = data.frames?.at(-1);
        if (data.schemaVersion !== 1 || last?.id !== id) throw Error();
        summary = JSON.stringify({game: summarize(last, data.frames), battles: battleSeats(last)});
      } catch {
        /* A bad file must not conceal the rest of the archive. */
      }
      save.run(id, stamp, summary);
    }
    for (const id of old.keys()) drop.run(id);
    const rows = db.prepare("SELECT summary FROM archives").all();
    const entries: {game: Match; battles: Snapshot["battles"]}[] =
      rows.flatMap(r => r.summary ? [JSON.parse(String(r.summary))] : []);
    return { entries, total: rows.length };
  }
  function levels() {
    return modelLevels(index().entries.map(e => e.battles));
  }
  function snapshot(): Snapshot {
    const { entries, total } = index();
    const games = entries.map(e => e.game)
      .sort((a, b) => b.created.localeCompare(a.created));
    const voices = db
      .prepare(
        `SELECT date(created,'+8 hours') day,persona,voice,provider,model,source,outcome,
 count(*) count,sum(chars) chars,sum(seconds) seconds,sum(elapsed) elapsed FROM voice_events
 GROUP BY day,persona,voice,provider,model,source,outcome ORDER BY day DESC`
      )
      .all() as Snapshot["voices"];
    return {
      games,
      levels: modelLevels(entries.map(e => e.battles)),
      battles: entries.flatMap(e => e.battles).sort((a,b) =>
        a.model.localeCompare(b.model) || a.role.localeCompare(b.role) || a.day.localeCompare(b.day)),
      skipped: total - games.length,
      voices,
      updated: new Date().toISOString(),
    };
  }
  return { snapshot, levels, close: () => db.close() };
}
