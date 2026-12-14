import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, unlinkSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createArchiveStore, type SaveMeta } from "../server/archive-store";
import { OssMirror, ossSettings, type OssObjectStore } from "../server/oss-mirror";
import type { State } from "../server/engine";

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const meta: SaveMeta = {
  createdAt: "2026-11-30T12:00:00.000Z",
  mode: "demo",
  round: 1,
  result: null,
  frameCount: 1,
};
const framesFor = (id: string) =>
  [{ id, createdAt: meta.createdAt, mode: "demo", round: 1, result: null }] as unknown as State[];
const payload = (id: string) =>
  JSON.stringify({ schemaVersion: 1, frames: framesFor(id) });

class MemoryOss implements OssObjectStore {
  objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer) {
    this.objects.set(key, Buffer.from(body));
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
}

function temp() {
  return mkdtempSync(join(tmpdir(), "werewolf-archive-"));
}

test("OSS mode fails fast when credentials are missing", () => {
  const keys = [
    "ARCHIVE_STORE",
    "OSS_REGION",
    "OSS_BUCKET",
    "OSS_ACCESS_KEY_ID",
    "OSS_ACCESS_KEY_SECRET",
  ];
  const previous = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    delete process.env.ARCHIVE_STORE;
    assert.equal(ossSettings(), null, "默认仍是纯本地");
    process.env.ARCHIVE_STORE = "oss";
    for (const k of keys.slice(1)) delete process.env[k];
    assert.throws(() => ossSettings(), /缺少配置/);
    process.env.OSS_REGION = "oss-cn-hangzhou";
    process.env.OSS_BUCKET = "unit-bucket";
    process.env.OSS_ACCESS_KEY_ID = "unit-id";
    process.env.OSS_ACCESS_KEY_SECRET = "unit-secret";
    assert.equal(ossSettings()?.bucket, "unit-bucket");
  } finally {
    for (const k of keys) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
  }
});

test("local store writes synchronously, reads by id and rejects bad ids", async () => {
  const dir = temp();
  try {
    const store = createArchiveStore(dir, null);
    store.save(A, payload(A), meta);
    assert.ok(existsSync(join(dir, `${A}.json`)));
    assert.deepEqual(await store.read(A), framesFor(A));
    const list = await store.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].source, "local");
    assert.equal(list[0].frameCount, 1);
    assert.throws(() => store.save("../escape", payload(A), meta), /编号/);
    await store.flush();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("OSS mirror uploads gzip + index, falls back when local file is gone", async () => {
  const dir = temp();
  try {
    const memory = new MemoryOss();
    const mirror = new OssMirror(dir, {
      prefix: "unit",
      debounceMs: 60000,
      client: memory,
    });
    const store = createArchiveStore(dir, mirror);
    store.save(A, payload(A), meta);
    assert.equal(memory.objects.size, 0, "节流窗口内不应上传");
    await store.flush(A);
    assert.equal(mirror.uploaded, 1);
    assert.equal(mirror.lastError, null);
    const zipped = memory.objects.get(`unit/${A}.json.gz`);
    assert.ok(zipped);
    assert.deepEqual(JSON.parse(gunzipSync(zipped).toString("utf8")), {
      schemaVersion: 1,
      frames: framesFor(A),
    });
    const index = JSON.parse(
      memory.objects.get("unit/index.json")!.toString("utf8"),
    );
    assert.equal(index.archives[0].id, A);
    assert.equal(index.archives[0].frameCount, 1);

    unlinkSync(join(dir, `${A}.json`));
    assert.deepEqual(await store.read(A), framesFor(A), "本地缺失时回源 OSS");
    const list = await store.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].source, "oss");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("records merge local and OSS archives without duplicates", async () => {
  const dir = temp();
  try {
    const memory = new MemoryOss();
    const mirror = new OssMirror(dir, {
      prefix: "merge",
      debounceMs: 60000,
      client: memory,
    });
    const store = createArchiveStore(dir, mirror);
    store.save(A, payload(A), meta);
    store.save(B, payload(B), meta);
    await store.flush();
    assert.equal(mirror.uploaded, 2);
    // A 只在云端，B 本地仍在：合并后两条，B 标为 local
    unlinkSync(join(dir, `${A}.json`));
    const list = await store.list();
    assert.equal(list.length, 2);
    assert.equal(list.find((x) => x.id === A)?.source, "oss");
    assert.equal(list.find((x) => x.id === B)?.source, "local");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("debounced upload fires without an explicit flush", async () => {
  const dir = temp();
  try {
    const memory = new MemoryOss();
    const mirror = new OssMirror(dir, {
      prefix: "auto",
      debounceMs: 10,
      client: memory,
    });
    createArchiveStore(dir, mirror).save(A, payload(A), meta);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(mirror.uploaded, 1);
    assert.ok(memory.objects.has(`auto/${A}.json.gz`));
    await mirror.flush();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("flush waits for a failed upload to finish its retry", async () => {
  const dir = temp();
  let calls = 0;
  class FlakyOss extends MemoryOss {
    override async put(key: string, body: Buffer) {
      if (++calls === 1) throw new Error("temporary failure");
      return super.put(key, body);
    }
  }
  try {
    const memory = new FlakyOss();
    const mirror = new OssMirror(dir, { prefix: "retry", debounceMs: 60000, client: memory });
    createArchiveStore(dir, mirror).save(A, payload(A), meta);
    await mirror.flush(A);
    assert.equal(mirror.uploaded, 1);
    assert.equal(mirror.failed, 1);
    assert.ok(memory.objects.has(`retry/${A}.json.gz`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("backfill uploads existing local archives and skips malformed files", async () => {
  const dir = temp();
  try {
    writeFileSync(join(dir, `${A}.json`), payload(A));
    writeFileSync(join(dir, `${B}.json`), payload(B));
    writeFileSync(join(dir, "33333333-3333-3333-3333-333333333333.json"), "broken");
    const memory = new MemoryOss();
    const mirror = new OssMirror(dir, { prefix: "backfill", debounceMs: 60000, client: memory });
    assert.deepEqual(await mirror.backfillLocal(), { queued: 2, skipped: 1 });
    assert.equal(mirror.uploaded, 2);
    assert.ok(memory.objects.has(`backfill/${A}.json.gz`));
    assert.ok(memory.objects.has(`backfill/${B}.json.gz`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("数据管理只读本机存档，云端不可用也能统计", async () => {
  const dir = temp();
  try {
    const memory = new MemoryOss();
    let reads = 0;
    memory.get = async () => { reads++; throw new Error("offline"); };
    const local = createArchiveStore(dir, null);
    local.save(A, payload(A), meta);
    const store = createArchiveStore(dir, new OssMirror(dir, { prefix: "unit", debounceMs: 60000, client: memory }));
    assert.deepEqual(await store.list(true), await local.list());
    assert.equal(reads, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
