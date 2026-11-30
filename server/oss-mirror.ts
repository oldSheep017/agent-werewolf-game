import OSS from "ali-oss";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import type { State } from "./engine";
import type { ArchiveMeta, SaveMeta } from "./archive-store";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
const ID = /^[a-f0-9-]{36}$/;

/** 只需要 PutObject / GetObject 两个能力，便于用内存实现做离线测试。 */
export type OssObjectStore = {
  put(key: string, body: Buffer): Promise<unknown>;
  get(key: string): Promise<Buffer | null>;
};
export type MirrorSettings = {
  prefix: string;
  debounceMs: number;
  client: OssObjectStore;
};
type RawSettings = {
  region: string;
  bucket: string;
  accessKeyId: string;
  accessKeySecret: string;
  prefix: string;
  endpoint?: string;
  debounceMs: number;
};

export function ossSettings(): RawSettings | null {
  if (process.env.ARCHIVE_STORE !== "oss") return null;
  const keys = [
    "OSS_REGION",
    "OSS_BUCKET",
    "OSS_ACCESS_KEY_ID",
    "OSS_ACCESS_KEY_SECRET",
  ];
  const missing = keys.filter((k) => !process.env[k]?.trim());
  if (missing.length)
    throw new Error(`OSS 存档已启用但缺少配置：${missing.join("、")}`);
  const debounce = Number(process.env.OSS_DEBOUNCE_MS ?? 3000);
  return {
    region: process.env.OSS_REGION!.trim(),
    bucket: process.env.OSS_BUCKET!.trim(),
    accessKeyId: process.env.OSS_ACCESS_KEY_ID!.trim(),
    accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET!.trim(),
    prefix: (process.env.OSS_PREFIX ?? "werewolf-theater").replace(/^\/+|\/+$/g, ""),
    endpoint: process.env.OSS_ENDPOINT?.trim() || undefined,
    debounceMs: Number.isFinite(debounce) && debounce >= 0 ? debounce : 3000,
  };
}

class AliOssAdapter implements OssObjectStore {
  private client: OSS;
  constructor(s: RawSettings) {
    this.client = new OSS({
      region: s.region,
      bucket: s.bucket,
      accessKeyId: s.accessKeyId,
      accessKeySecret: s.accessKeySecret,
      ...(s.endpoint ? { endpoint: s.endpoint } : {}),
      secure: true,
      timeout: "60s",
    });
  }
  async put(key: string, body: Buffer) {
    await this.client.put(key, body);
  }
  async get(key: string) {
    try {
      const r = await this.client.get(key);
      const content = r?.content;
      return content ? Buffer.from(content) : null;
    } catch (e) {
      const err = e as { status?: number; code?: string };
      if (err.status === 404 || err.code === "NoSuchKey") return null;
      throw e;
    }
  }
}

/**
 * 后台镜像：对局始终同步写本地，镜像只做节流后的 gzip 全量上传。
 * 上传时重新读取本地最新文件，串行队列保证同一局的旧版本不会覆盖新版本。
 * 一个极小的 index.json 保存各局元信息，列表接口无需 ListObjects / HeadObject 权限。
 */
export class OssMirror {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private dirty = new Map<string, SaveMeta>();
  private attempts = new Map<string, number>();
  private queue: string[] = [];
  private current: Promise<void> | null = null;
  private index = new Map<string, SaveMeta>();
  private indexLoaded = false;
  lastError: string | null = null;
  uploaded = 0;
  failed = 0;
  constructor(private dir: string, private s: MirrorSettings) {}
  private key(id: string) {
    return `${this.s.prefix}/${id}.json.gz`;
  }
  private indexKey() {
    return `${this.s.prefix}/index.json`;
  }
  schedule(id: string, meta: SaveMeta) {
    this.dirty.set(id, meta);
    const prev = this.timers.get(id);
    if (prev) clearTimeout(prev);
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        this.enqueue(id);
        void this.startWork();
      }, this.s.debounceMs),
    );
  }
  private enqueue(id: string) {
    if (!this.queue.includes(id)) this.queue.push(id);
  }
  /** 暂停、切换对局、进程退出时调用；不阻塞对局主流程。 */
  async flush(id?: string) {
    if (id) {
      const t = this.timers.get(id);
      if (t) {
        clearTimeout(t);
        this.timers.delete(id);
      }
    } else {
      for (const [key, t] of this.timers) {
        clearTimeout(t);
        this.timers.delete(key);
      }
    }
    for (const key of [...this.dirty.keys()])
      if (!id || key === id) this.enqueue(key);
    while (this.queue.length || this.current) await this.startWork();
  }
  async backfillLocal() {
    let queued = 0;
    let skipped = 0;
    for (const file of await readdir(this.dir)) {
      if (!file.endsWith(".json")) continue;
      const id = file.slice(0, -5);
      if (!ID.test(id)) continue;
      try {
        const data = JSON.parse(await readFile(join(this.dir, file), "utf8"));
        const last = data.frames?.at(-1);
        if (data.schemaVersion !== 1 || !Array.isArray(data.frames) || !last || last.id !== id) {
          skipped++;
          continue;
        }
        this.schedule(id, {
          createdAt: last.createdAt,
          mode: last.mode,
          round: last.round,
          result: last.result,
          frameCount: data.frames.length,
        });
        queued++;
      } catch {
        skipped++;
      }
    }
    await this.flush();
    return { queued, skipped };
  }
  private startWork(): Promise<void> {
    if (this.current) return this.current;
    this.current = this.drain()
      .catch(() => {})
      .finally(() => {
        this.current = null;
      });
    return this.current;
  }
  private async drain() {
    while (this.queue.length) {
      const id = this.queue.shift()!;
      const meta = this.dirty.get(id);
      if (!meta) continue;
      this.dirty.delete(id);
      try {
        await this.upload(id, meta);
        this.attempts.delete(id);
        this.lastError = null;
        this.uploaded++;
      } catch (e) {
        this.failed++;
        this.lastError = e instanceof Error ? e.message : String(e);
        const n = (this.attempts.get(id) ?? 0) + 1;
        console.warn(`[archive] OSS 上传失败（${id}，第 ${n} 次）：${this.lastError}`);
        if (n <= 3) {
          this.attempts.set(id, n);
          this.dirty.set(id, meta);
          await new Promise((done) => setTimeout(done, 2000 * n));
          this.enqueue(id);
        }
      }
    }
  }
  private async upload(id: string, meta: SaveMeta) {
    if (!ID.test(id)) throw new Error("存档编号不合法");
    const raw = await readFile(join(this.dir, `${id}.json`));
    const zipped = await gzipAsync(raw, { level: 6 });
    await this.s.client.put(this.key(id), Buffer.from(zipped));
    this.index.set(id, meta);
    const archives = [...this.index].map(([key, m]) => ({ id: key, ...m }));
    await this.s.client.put(
      this.indexKey(),
      Buffer.from(JSON.stringify({ schemaVersion: 1, archives })),
    );
  }
  private async loadIndex() {
    if (this.indexLoaded) return;
    this.indexLoaded = true;
    const buf = await this.s.client.get(this.indexKey());
    if (!buf) return;
    try {
      const data = JSON.parse(buf.toString("utf8"));
      for (const item of data.archives ?? []) {
        if (typeof item?.id === "string" && ID.test(item.id)) {
          const { id, createdAt, mode, round, result, frameCount } = item;
          this.index.set(id, { createdAt, mode, round, result, frameCount });
        }
      }
    } catch {
      // 索引损坏按空处理，数据对象仍可按 id 回源读取
    }
  }
  async read(id: string): Promise<State[]> {
    if (!ID.test(id)) throw new Error("存档编号不合法");
    const buf = await this.s.client.get(this.key(id));
    if (!buf) throw new Error("云端没有这份存档");
    const data = JSON.parse((await gunzipAsync(buf)).toString("utf8"));
    if (data.schemaVersion !== 1 || !Array.isArray(data.frames))
      throw new Error("记录版本不支持");
    return data.frames as State[];
  }
  async list(): Promise<ArchiveMeta[]> {
    await this.loadIndex();
    return [...this.index].map(([id, m]) => ({
      id,
      ...m,
      source: "oss" as const,
    }));
  }
}

export function createOssMirror(dir: string): OssMirror | null {
  const raw = ossSettings();
  if (!raw) return null;
  return new OssMirror(dir, {
    prefix: raw.prefix,
    debounceMs: raw.debounceMs,
    client: new AliOssAdapter(raw),
  });
}
