import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createArchiveStore } from "../server/archive-store";
import { createApi } from "../server/http";

test("制作室只接受本机成片，失败不留残片，同名剪辑独立保存", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-export-"));
  const api = createApi(dir, createArchiveStore(dir, null));
  const server = createServer(api);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = "http://127.0.0.1:" + address.port;
    const headers = { Origin: origin, "X-Theatre-Export": "1" };
    const mp4 = Buffer.concat([Buffer.from("000000186674797069736f6d0000020069736f6d69736f32","hex"), Buffer.alloc(180000, 42)]);
    const send = (name: string, bytes: Buffer, auth: Record<string, string> = headers, mime = "video/mp4") =>
      fetch(origin + "/api/studio-export?name=" + encodeURIComponent(name), {
        method: "POST", headers: { ...auth, "Content-Type": mime }, body: new Uint8Array(bytes),
      });
    const denied: Record<string, string>[] = [{ Origin: origin }, { "X-Theatre-Export": "1" }, { ...headers, Origin: "https://example.org" }];
    for (const auth of denied) {
      assert.equal((await send("test.mp4", mp4, auth)).status, 403);
    }
    assert.equal((await send("test.webm", mp4)).status, 400);
    assert.equal((await send("bad.mp4", Buffer.alloc(200))).status, 400);
    const folder = join(dir, "exports");
    assert.deepEqual(await readdir(folder), []);
    const save = async (name: string, bytes: Buffer, mime: string) => {
      const result = await send(name, bytes, headers, mime);
      assert.equal(result.status, 200);
      const { path, size } = await result.json();
      assert.equal(dirname(path), folder);
      assert.equal(size, bytes.length);
      assert.deepEqual(await readFile(path), bytes);
      return path;
    };
    const [a,b] = await Promise.all([1,2].map(() => save("../同名.mp4", mp4, "video/mp4")));
    assert.notEqual(a, b);
    await save("竖版.webm", Buffer.from("1a45dfa39f4286810142f78101", "hex"), "video/webm");
    assert.equal((await readdir(folder)).length, 3);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
