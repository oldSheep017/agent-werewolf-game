import { once } from "node:events";
import type { Server } from "node:net";

// Bind directly so another process cannot claim a port between checking and listening.
export async function listenLocal(server: Server, start: number): Promise<number> {
  const end = Math.min(start + 99, 65535);
  for (let port = start; port <= end; port++) {
    try {
      server.listen(port, "127.0.0.1");
      await once(server, "listening");
      if (port !== start) console.log(`端口 ${start} 已占用，已自动切换到 ${port}。`);
      return port;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(`本机端口 ${start} 至 ${end} 均已占用，请指定其他起始端口。`);
}
