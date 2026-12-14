import { createHash, randomUUID } from "node:crypto";
import { existsSync, statSync, linkSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Experience } from "../../shared/character-history";
import type { ExperienceStore } from "./index";

// Per-encounter files, shared by the live process and offline import.
export class FileExperienceStore implements ExperienceStore {
  private cache = new Map<string, { stamp: string; entry: Experience }>();
  constructor(private dir: string) {}
  list() {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir).filter(n => /^[a-f0-9]{64}\.json$/.test(n)).map(name => {
      const stat = statSync(join(this.dir, name));
      const stamp = [stat.ino,stat.mtimeMs,stat.ctimeMs].join(":");
      if (this.cache.get(name)?.stamp !== stamp) {
        const value = JSON.parse(readFileSync(join(this.dir, name), "utf8"));
        if (value.version !== 1) throw new Error("人物经历版本不兼容");
        this.cache.set(name, { stamp, entry: value.entry });
      }
      return this.cache.get(name)!.entry;
    });
  }
  insert(entry: Experience) {
    const key = createHash("sha256").update(JSON.stringify([entry.source, entry.reference])).digest("hex");
    const path = join(this.dir, key + ".json");
    if (existsSync(path)) return false;
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = join(this.dir, randomUUID() + ".tmp");
    writeFileSync(tmp, JSON.stringify({ version: 1, entry }), { flag: "wx", mode: 0o600 });
    try {
      linkSync(tmp, path);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw e;
    } finally { unlinkSync(tmp); }
  }
}
