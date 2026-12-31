import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { actionKinds } from "../shared/action-admission";
import type { Kind, Packet } from "./engine";
import { verifyAction } from "./admission";

const read = (file:string) => JSON.parse(readFileSync(file,"utf8"));
const entries = (dir:string) => existsSync(dir) ? readdirSync(dir,{withFileTypes:true}) : [];
export function archives(root:string) {
  const files:string[] = [];
  for (const item of entries(root)) {
    if (item.isFile() && /^[a-f0-9-]{36}\.json$/i.test(item.name)) files.push(join(root,item.name));
    if (item.isDirectory() && /^(p01-six|p0-stability)(-[a-z0-9-]+)?$/.test(item.name)) {
      const dir = join(root,item.name);
      for (const file of entries(dir))
        if (file.isFile() && /^game-\d+\.json$/.test(file.name)) files.push(join(dir,file.name));
    }
  }
  return files.sort();
}

export function usable(packet:Packet | undefined, kind:Kind): packet is Packet {
  return !!packet?.player?.id && packet.task?.type === kind && Array.isArray(packet.task.legalTargets)
    && typeof packet.task.allowAbstain === "boolean" && Array.isArray(packet.roster)
    && packet.roster.some(p=>p?.id===packet.player.id) && (kind !== "potion" || !!packet.task.potions);
}

export async function readProbes(root: string, modelFilter?: string) {
  const rawResults = [];
  let incomplete = 0;
  for (const folder of [".vote-probes",".action-probes"]) {
    const dir = join(root,folder);
    for (const batch of entries(dir)) {
      if (!batch.isDirectory()) continue;
      const path = join(dir,batch.name);
      try {
        const request = read(join(path,"request.json"));
        const model = request.model;
        if (modelFilter && model !== modelFilter) continue;
        if (read(join(path,"complete.json")) !== true) throw Error("incomplete");
        const meta = read(join(path,"http.json"));
        const packet:Packet = JSON.parse(request.messages[1].content);
        const kind = packet.task.type;
        if (meta.status !== 200 || !actionKinds.includes(kind) || !usable(packet,kind)
            || typeof model !== "string" || !model || (packet.player.modelId && packet.player.modelId !== model)
            || (folder === ".vote-probes" && kind !== "vote" && kind !== "sheriffVote")) throw Error("capture");
        const response = new Response(readFileSync(join(path,"response.raw")), {headers:{"content-type":meta.type}});
        const result = await verifyAction(packet,response);
        rawResults.push({model,kind,...result});
      } catch { incomplete++; }
    }
  }
  return {rawResults, incomplete};
}
