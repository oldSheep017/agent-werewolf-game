import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import type { State } from "./engine";
import { createOssMirror, type OssMirror } from "./oss-mirror";

export const validId = (id: string) => /^[a-f0-9-]{36}$/.test(id);

export type SaveMeta = {
  createdAt: string;
  mode: string;
  round: number;
  result: string | null;
  frameCount: number;
};
export type ArchiveMeta = SaveMeta & {
  id: string;
  source: "local" | "oss";
};

/**
 * 存档读写的唯一抽象。save 必须是同步的：对局调度依赖它即时落盘，
 * 任何网络动作都只能由镜像层放到后台队列里做。
 */
export interface ArchiveStore {
  save(id: string, text: string, meta: SaveMeta): void;
  read(id: string): Promise<State[]>;
  list(localOnly?: boolean): Promise<ArchiveMeta[]>;
  flush(id?: string): Promise<void>;
}

class LocalArchiveStore implements ArchiveStore {
  constructor(protected dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  protected path(id: string) {
    if (!validId(id)) throw new Error("记录编号不合法");
    return join(this.dir, `${id}.json`);
  }
  save(id: string, text: string, _meta?: SaveMeta) {
    const file = this.path(id);
    writeFileSync(file + ".tmp", text, { mode: 0o600 });
    renameSync(file + ".tmp", file);
  }
  async read(id: string): Promise<State[]> {
    const data = JSON.parse(readFileSync(this.path(id), "utf8"));
    if (data.schemaVersion !== 1 || !Array.isArray(data.frames))
      throw new Error("记录版本不支持");
    return data.frames as State[];
  }
  async list(): Promise<ArchiveMeta[]> {
    return readdirSync(this.dir)
      .filter((f) => f.endsWith(".json") && validId(f.slice(0, -5)))
      .flatMap((file) => {
        try {
          const frames = JSON.parse(
            readFileSync(join(this.dir, file), "utf8"),
          ).frames;
          const s = frames.at(-1) as State | undefined;
          if (!s) return [];
          return [
            {
              id: s.id,
              createdAt: s.createdAt,
              mode: s.mode,
              round: s.round,
              result: s.result,
              frameCount: frames.length,
              source: "local" as const,
            },
          ];
        } catch {
          return [];
        }
      });
  }
  async flush() {}
}

/** 本地仍是唯一事实来源，OSS 只作为异步备份与跨设备回放来源。 */
class MirroredArchiveStore implements ArchiveStore {
  constructor(
    private local: LocalArchiveStore,
    private mirror: OssMirror,
  ) {}
  save(id: string, text: string, meta: SaveMeta) {
    this.local.save(id, text, meta);
    this.mirror.schedule(id, meta);
  }
  async read(id: string): Promise<State[]> {
    try {
      return await this.local.read(id);
    } catch (e) {
      // 本地文件损坏不静默回源，只有确实缺失才去云端取
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      return this.mirror.read(id);
    }
  }
  async list(localOnly = false): Promise<ArchiveMeta[]> {
    const local = await this.local.list();
    if (localOnly) return local;
    const seen = new Set(local.map((x) => x.id));
    const remote = await this.mirror.list();
    return [...local, ...remote.filter((x) => !seen.has(x.id))];
  }
  async flush(id?: string) {
    await this.mirror.flush(id);
  }
}

/** mirror 参数只用于离线测试注入内存实现。 */
export function createArchiveStore(
  dataDir: string,
  mirror?: OssMirror | null,
): ArchiveStore {
  const local = new LocalArchiveStore(dataDir);
  const m = mirror === undefined ? createOssMirror(dataDir) : mirror;
  return m ? new MirroredArchiveStore(local, m) : local;
}
