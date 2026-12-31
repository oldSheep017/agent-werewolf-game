// A crash before rename leaves the previous archive intact. A crash after
// rename leaves the new archive; orphan temp files are never recovery inputs.
import { closeSync, fsyncSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";

export function durableWrite(file: string, text: string) {
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  let fd: number | undefined;
  let renamed = false;
  try {
    fd = openSync(tmp, "wx", 0o600);
    writeFileSync(fd, text, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, file);
    renamed = true;
    const directory = openSync(dirname(file), "r");
    try {
      // Some filesystems do not support directory fsync. Atomic replace
      // still guards process crashes, but does not promise power-loss safety.
      try { fsyncSync(directory); }
      catch (e) { if (!["EINVAL","ENOTSUP","EBADF"].includes((e as NodeJS.ErrnoException).code??"")) throw e; }
    } finally { closeSync(directory); }
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (!renamed) {
      try { unlinkSync(tmp); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    }
  }
}
