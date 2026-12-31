import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import type { LocalGame } from "../shared/data-center";
import { SIZES, type GameSize } from "../shared/boards";
import type { State } from "./engine";
import { validId } from "./archive-store";

export function check(value: unknown, message = "数据包格式不正确"): asserts value {
  if (!value) throw new Error(message);
}
export const hash = (input: string | Buffer) => createHash("sha256").update(input).digest("hex");
export const imageKey = /^[a-f0-9]{64}$/;
export const gameFile = /^[a-f0-9-]{36}\.json$/;
export const voiceFile = /^[a-f0-9-]{36}\.voices\.json$/;
export const pack = (bytes: Buffer) => brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 3 } }).toString("base64");
export function unpack(data: string, max = 256 * 1024 * 1024) {
  check(typeof data === "string");
  try { return brotliDecompressSync(Buffer.from(data, "base64"), { maxOutputLength: max }); }
  catch { throw new Error("档案压缩数据受损或超出容量限制"); }
}
export function inspectGame(id: string, bytes: Buffer): LocalGame {
  const raw = JSON.parse(bytes.toString());
  const frames: State[] = raw.frames;
  check(raw.schemaVersion === 1 && Array.isArray(frames) && frames.length && frames.every(f =>
    f?.id === id && Array.isArray(f.events) && f.events.every(e => e && typeof e.type === "string" && typeof e.text === "string") &&
    Array.isArray(f.players) && SIZES.includes(f.players.length as GameSize) &&
    f.players.every(p => p && typeof p.id === "string" && p.id.length > 0) &&
    new Set(f.players.map(p => p.id)).size === f.players.length));
  const state = frames.at(-1)!;
  check(["model","demo"].includes(state.mode) && Number.isFinite(Date.parse(state.createdAt)) &&
    Number.isInteger(state.round) && [null,"draw","good","wolves","aborted"].includes(state.result));
  const portraits = new Set<string>();
  for (const frame of frames) for (const p of frame.players)
    if (p.portrait && imageKey.test(p.portrait)) portraits.add(p.portrait);
  return { id, bytes: bytes.length, date: state.createdAt, mode: state.mode, round: state.round,
    size: state.players.length, result: state.result, frames: frames.length, portraits: [...portraits], damaged: false };
}

export function files(dir: string) {
  const list = new Map<string, { bytes: number; stamp: string }>();
  for (const sub of ["", "experiences", "portraits"]) {
    const folder = join(dir,sub);
    if (!existsSync(folder)) continue;
    check(lstatSync(folder).isDirectory(), "数据目录异常");
    for (const name of readdirSync(folder).sort()) {
      if (!(sub === "portraits" ? imageKey.test(name) : sub === "experiences" ? /^[a-f0-9]{64}\.json$/.test(name) :
        gameFile.test(name) || voiceFile.test(name) || [".characters",".model-connections"].includes(name))) continue;
      const file = join(sub,name);
      const stat = lstatSync(join(dir,file));
      check(stat.isFile(), "数据文件异常");
      list.set(file, { bytes: stat.size, stamp: [stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join("/") });
    }
  }
  return list;
}

export class LocalIndex {
  private entries = new Map<string, { stamp: string; row: LocalGame }>();
  constructor(private dir: string) {}
  games(list: ReturnType<typeof files>, force = false) {
    if (force) this.entries.clear();
    const rows: LocalGame[] = [];
    for (const [file, meta] of list) {
      if (!gameFile.test(file)) continue;
      const id = file.slice(0,-5);
      const cached = this.entries.get(id);
      if (cached?.stamp === meta.stamp) { rows.push(cached.row); continue; }
      let row: LocalGame;
      try { row = inspectGame(id, readFileSync(join(this.dir,file))); }
      catch { row = { id, damaged:true, bytes:meta.bytes, date:"", mode:"", round:0, size:0, result:null, frames:0, portraits:[] }; }
      this.entries.set(id,{ stamp:meta.stamp, row });
      rows.push(row);
    }
    return rows.sort((a,b) => b.date.localeCompare(a.date));
  }
}

export function gameName(id: string) {
  check(typeof id === "string" && validId(id) && gameFile.test(id+".json"), "存档编号无效");
  return id + ".json";
}

// Validate and stage every write before swapping original files. Roll back on a failed rename.
export class Changes {
  private ops = new Map<string, Buffer | string | (() => Buffer) | null>();
  set(file: string, value: Buffer | string | (() => Buffer) | null) {
    check(!file.includes("..") && !file.startsWith("/") && !file.includes("\\"));
    this.ops.set(file,value);
  }
  gameIds() {return [...this.ops.keys()].filter(name=>/^[a-f0-9-]{36}\.json$/.test(name)).map(name=>name.slice(0,36));}
  commit(dir: string) {
    const stage = join(dir, ".restore-" + randomUUID());
    const undo: (() => void)[] = [];
    mkdirSync(stage, { recursive: true, mode: 0o700 });
    let clean = true;
    try {
      for (const [file,data] of this.ops) {
        if (data === null) continue;
        const target = join(stage,"new",file);
        mkdirSync(dirname(target), { recursive:true, mode:0o700 });
        writeFileSync(target, typeof data === "function" ? data() : data, { mode:0o600, flag:"wx" });
      }
      for (const [file,data] of this.ops) {
        const original = join(dir,file), old = join(stage,"old",file);
        if (existsSync(original)) {
          mkdirSync(dirname(old),{ recursive:true });
          renameSync(original,old);
          undo.push(() => renameSync(old,original));
        }
        if (data !== null) {
          mkdirSync(dirname(original),{ recursive:true, mode:0o700 });
          renameSync(join(stage,"new",file),original);
          undo.push(() => rmSync(original,{force:true}));
        }
      }
    } catch (e) {
      for (const restore of undo.reverse()) {
        try { restore(); } catch { clean = false; }
      }
      if (!clean) throw new Error("回滚未完全成功，原文件已保留在本机恢复目录");
      throw e;
    } finally { if (clean) rmSync(stage,{recursive:true,force:true}); }
  }
}
