import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import type { Audit, Packet, ValidationPacket } from "./engine";
import { ballotFormat } from "./ballot-repair";

const MiB = 1024 * 1024;
const maxBody = 8 * MiB;
const maxFile = maxBody + 128 * 1024;
export const captureId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export type CaptureAttempt = {
  store: ActionStore;
  gameId: string;
  atEvent: number;
  round: number;
  request: number;
  origin: NonNullable<Audit["origin"]>;
  prefetch: boolean;
};
type Outcome = "complete" | "http" | "connection" | "timeout" | "cancelled" | "interrupted"
  | "overflow" | "oversize" | "invalid-envelope" | "sensitive";
type Metadata = Omit<CaptureAttempt,"store"> & {
  at: number; model: string; packet: ValidationPacket;
  format: ReturnType<typeof ballotFormat>;
  status: number | null; stream: boolean; outcome: Outcome; elapsedMs: number;
};
type Entry = { id: string; size: number; time: number; temp: boolean };

function positive(value: string | undefined, fallback: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= 100000 ? n : fallback;
}
export function capturePolicy(env = process.env) {
  return {
    enabled: !/^(0|false|off)$/i.test(env.ACTION_CAPTURE ?? ""),
    days: positive(env.ACTION_CAPTURE_DAYS, 7),
    bytes: positive(env.ACTION_CAPTURE_MIB, 128) * MiB,
    count: positive(env.ACTION_CAPTURE_COUNT, 2000),
  };
}

function privateRead(file: string, limit: number) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit || (stat.mode & 0o077))
      throw Error("采集文件权限或大小异常");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

// Only UUID-named records in our own private directory are eligible for rotation.
// The key lives outside it so copying just the records does not disclose the table.
export class ActionStore {
  private dir: string;
  private keyPath: string;
  private warned = false;
  constructor(root: string, readonly policy = capturePolicy()) {
    this.dir = join(root, ".action-traces");
    this.keyPath = join(root, ".action-traces.key");
  }
  warn() {
    if (!this.warned) console.warn("行动响应采集失败，请检查本地密钥、目录权限和磁盘空间。对局照常进行。");
    this.warned = true;
  }
  private path(id: string, temp = false) {
    if (!captureId.test(id)) throw Error("采集编号非法");
    return join(this.dir, id + (temp ? ".trace.tmp" : ".trace"));
  }
  private checkDirectory() {
    const stat = lstatSync(this.dir);
    if (!stat.isDirectory() || (stat.mode & 0o077)) throw Error("采集目录需要私有权限");
  }
  private key() {
    const key = privateRead(this.keyPath, 32);
    if (key.length !== 32) throw Error("本地采集密钥无效");
    return key;
  }
  inventory() {
    const files: Entry[] = [];
    if (!existsSync(this.dir)) return files;
    this.checkDirectory();
    for (const name of readdirSync(this.dir)) {
      const id = name.slice(0,36);
      if (!captureId.test(id) || !/^\.trace(\.tmp)?$/.test(name.slice(36))) continue;
      const temp = name.endsWith(".tmp");
      const stat = lstatSync(this.path(id,temp), {throwIfNoEntry:false});
      if (stat?.isFile() && stat.nlink === 1)
        files.push({id, temp, time:stat.mtimeMs, size:stat.size});
    }
    return files.sort((a,b) => b.time-a.time);
  }
  cleanup(apply = false, purge = false) {
    const files = this.inventory();
    let full = false;
    let bytes = 0, kept = 0, removed = 0, freed = 0;
    const now = Date.now();
    for (const f of files) {
      // Don't touch an in-progress writer. Remove orphaned temporary files after an hour.
      if (f.temp && now - f.time < 3600000) continue;
      if (!f.temp && (kept >= this.policy.count || bytes + f.size > this.policy.bytes)) full = true;
      if (purge || f.temp || full || now - f.time >= this.policy.days * 86400000) {
        if (apply) unlinkSync(this.path(f.id,f.temp));
        removed++;
        freed += f.size;
      } else { kept++; bytes += f.size; }
    }
    return {apply, purge, removed, freed, kept, bytes};
  }
  save(meta: Metadata, body: Buffer) {
    if (!this.policy.enabled) return;
    mkdirSync(this.dir, {recursive:true, mode:0o700});
    this.checkDirectory();
    if (!existsSync(this.keyPath)) {
      if (this.inventory().some(f=>!f.temp)) throw Error("缺失旧采集密钥");
      writeFileSync(this.keyPath, randomBytes(32), {mode:0o600, flag:"wx"});
    }
    const id = randomUUID(), iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm",this.key(),iv);
    cipher.setAAD(Buffer.from("action-v1:" + id));
    const compressed = gzipSync(Buffer.concat([Buffer.from(JSON.stringify(meta)+"\n"),body]), {level:1});
    const encrypted = Buffer.concat([iv, cipher.update(compressed), cipher.final(), cipher.getAuthTag()]);
    if (encrypted.length > maxFile || encrypted.length > this.policy.bytes) {
      // A low custom quota must not erase the fact that this request occurred.
      if (!body.length) throw Error("采集文件超限");
      this.save({...meta,outcome:"oversize"},Buffer.alloc(0));
      return;
    }
    const tmp = this.path(id,true);
    writeFileSync(tmp,encrypted,{flag:"wx",mode:0o600});
    renameSync(tmp,this.path(id));
    this.cleanup(true);
  }
  read(id: string) {
    this.checkDirectory();
    const data = privateRead(this.path(id),maxFile);
    const decipher = createDecipheriv("aes-256-gcm",this.key(),data.subarray(0,12));
    decipher.setAAD(Buffer.from("action-v1:" + id));
    decipher.setAuthTag(data.subarray(-16));
    const plain = gunzipSync(Buffer.concat([decipher.update(data.subarray(12,-16)),decipher.final()]),
      {maxOutputLength:maxFile});
    const split = plain.indexOf(10);
    if (split < 0) throw Error("采集记录损坏");
    const meta: Metadata = JSON.parse(plain.toString("utf8",0,split));
    return {meta, body:plain.subarray(split+1)};
  }
}

// Tap the single reader. Never clone a stream or wait for EOF after SSE [DONE].
export function startCapture(attempt: CaptureAttempt | undefined, packet: Packet,
  model: string, correction: string | undefined, at: number) {
  if (!attempt?.store.policy.enabled) return;
  const {store,...context} = attempt;
  // Bound memory even when an upstream sends millions of very small chunks.
  let buffer = Buffer.alloc(0);
  let bytes = 0, closed = false;
  return {
    chunk(value: Uint8Array) {
      if (closed || bytes > maxBody) return;
      const slice = value.subarray(0,maxBody-bytes);
      if (bytes + slice.length > buffer.length) {
        const next = Buffer.allocUnsafe(Math.min(maxBody,Math.max(4096,buffer.length*2,bytes+slice.length)));
        buffer.copy(next,0,0,bytes);
        buffer = next;
      }
      buffer.set(slice,bytes);
      bytes += value.length;
    },
    finish(response: Response | undefined, outcome: Outcome, key?: string) {
      if (closed) return;
      closed = true;
      try {
        const {player,roster,task} = packet;
        const {type,legalTargets,allowAbstain,potions} = task;
        const body = buffer.subarray(0,bytes);
        const sensitive = key && body.includes(key);
        store.save({
          ...context, at, elapsedMs:Date.now()-at,
          model: /^[\p{L}\p{N}._:/@+-]{1,200}$/u.test(model) && !model.includes("://") && !(key && model.includes(key)) ? model : "未公开模型",
          format:ballotFormat(packet,correction),
          packet:{
            player:{id:player.id,role:player.role}, roster:roster.map(({id,alive})=>({id,alive})),
            task:{type,legalTargets,allowAbstain,potions:potions && {
              antidote:potions.antidote,poison:potions.poison,victim:potions.victim,canSave:potions.canSave,
            }},
          },
          status:response?.status ?? null,
          stream:response?.headers.get("content-type")?.split(";")[0].trim().toLowerCase()==="text/event-stream",
          outcome:sensitive ? "sensitive" : bytes > maxBody ? "oversize" : outcome,
        },sensitive ? Buffer.alloc(0) : body);
      } catch { store.warn(); }
    }
  };
}
