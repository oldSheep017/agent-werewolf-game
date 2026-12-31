import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recordVoteStatus, verifyVote, voteStatus } from "../server/admission";
import { Game, type Audit, type State } from "../server/engine";
import { validateArchive } from "../server/recovery";
import { connectionFor, ModelCatalog } from "../server/catalog";
import { estimateTokens } from "../server/context-window";
import { actionRequest, messages } from "../server/provider";
import { fetchModel } from "../server/model-transport";
import { voteAdmissionLabels } from "../shared/agents";
import { defaultAI } from "../shared/ai-settings";
import { captureResponse } from "./vote-capture";

const model = "zai-org/GLM-4.5-Air";
const base = "https://api.siliconflow.cn/v1";
const source = "data/p0-stability-rc1/game-3.json";
const save = (path: string, data: unknown) =>
  writeFileSync(path, JSON.stringify(data, null, 2), { flag: "wx", mode: 0o600 });

async function main() {
  const [mode, batch, ...extra] = process.argv.slice(2);
  if (extra.length || (mode && (!["--run", "--replay"].includes(mode) || !/^[a-z0-9-]{1,32}$/.test(batch ?? ""))))
    throw Error("arguments");
  const frames: State[] = JSON.parse(readFileSync(source, "utf8")).frames;
  const game = new Game();
  // Keep the original checkpoint usable even if a later retry finishes the game.
  const original = (a: Audit) => a.playerId === "p3" && a.modelId === model && a.kind === "vote" && a.atEvent === 38;
  const index = frames.findIndex(f => f.events.length === 38 && f.audits.filter(original).length === 4);
  if (index < 0) throw Error("fixture");
  game.s = validateArchive(frames.slice(0, index + 1), frames[0].id);
  const task = game.s.tasks.find(t => t.playerId === "p3" && t.kind === "vote");
  const attempts = game.s.audits.filter(original);
  const packet = attempts[0]?.packet;
  if (!task || attempts.length !== 4 || !attempts.every(a => a.error && !a.response) ||
    !attempts.slice(0, 2).every(a => a.error?.includes('targetId收到"p3"')) ||
    packet.player.id !== task.playerId || JSON.stringify(game.packet(task).task) !== JSON.stringify(packet.task))
    throw Error("fixture");
  // Recheck only the recorded choice. No historical body was saved.
  let rejectedSelf = false;
  try { game.validate({ type: task.kind, targetId: task.playerId, strategySummary: "" }, task); }
  catch (error) { rejectedSelf = error instanceof Error && error.message.startsWith("目标非法"); }
  if (!rejectedSelf) throw Error("rule");
  const estimate = estimateTokens(messages(packet));
  console.log({ source, model, seat: task.playerId, ...packet.task, rejectedSelf, failures: attempts.length,
    ...(mode === "--replay" ? { replay: true } : { estimatedInput: estimate, maxOutput: 512 }),
    maxRequests: mode === "--run" ? 1 : 0 });
  if (!mode) {
    console.log("历史断点核对通过。前两次自投，后两次缺少完整 JSON。此次没有请求模型或更改准入。");
    const status = voteStatus("data", base, model);
    console.log("当前投票准入", status ? voteAdmissionLabels[status] : "未验证");
    return;
  }
  const dir = join("data", ".vote-probes", batch);
  const raw = join(dir, "response.raw");
  const meta = join(dir, "http.json");
  if (mode === "--run") {
    if (existsSync(".env")) process.loadEnvFile(".env");
    const agent = new ModelCatalog("data").all().find(a => a.id === "glm" && a.modelId === model);
    if (!agent || agent.enableThinking || estimate > 9000) throw Error("budget");
    const connection = connectionFor(agent);
    if (connection.base !== base || !connection.key || !connection.silicon) throw Error("endpoint");
    mkdirSync(join("data", ".vote-probes"), { recursive: true, mode: 0o700 });
    mkdirSync(dir, { mode: 0o700 }); // reserve before dispatch, never repeat a batch
    const init = actionRequest(model, agent, packet, undefined, defaultAI, 512, true, connection.key);
    save(join(dir, "request.json"), JSON.parse(String(init.body)));
    if (!voteStatus("data", base, model)) recordVoteStatus("data", base, model, "blocked", source);
    const signal = AbortSignal.timeout(45000);
    try {
      const response = await fetchModel(new URL(base + "/chat/completions"), { ...init, signal });
      save(meta, { status: response.status, type: response.headers.get("content-type") ?? "" });
      await captureResponse(response, raw, signal);
      save(join(dir, "complete.json"), true);
    } catch (e) {
      const code = (e as {cause?: {code?: string}})?.cause?.code;
      const failure = signal.aborted ? "timeout" : code && /^[A-Z0-9_]{1,40}$/.test(code) ? code : "capture-failed";
      save(join(dir, "failure.json"), { failure, usage: null });
      console.error({ failure, dir, usage: null });
      if (failure === "ENOTFOUND") console.error("无法解析接口域名，未取得模型响应。请检查网络与 DNS，当前准入状态未解除。");
      process.exitCode = 1;
      return;
    }
  }
  if (JSON.parse(readFileSync(join(dir, "complete.json"), "utf8")) !== true) throw Error("incomplete");
  const request = JSON.parse(readFileSync(join(dir, "request.json"), "utf8"));
  const captured = JSON.parse(request.messages[1].content);
  if (request.model !== model || captured.player.id !== task.playerId ||
    JSON.stringify(captured.task) !== JSON.stringify(packet.task)) throw Error("mismatched capture");
  const { status, type } = JSON.parse(readFileSync(meta, "utf8"));
  const result = status !== 200 ? { pass: false, reason: "http-" + status } :
    await verifyVote(game, task, new Response(readFileSync(raw), { headers: { "Content-Type": type } }))
      .catch(() => ({ pass: false, reason: "unreadable" }));
  if (mode === "--run") {
    save(join(dir, "result.json"), result);
    if ("status" in result) recordVoteStatus("data", base, model, result.status, dir);
  }
  console.log({ dir, ...result });
  if ("status" in result) {
    console.log("本次投票协议", voteAdmissionLabels[result.status]);
    if (result.status === "compatible") console.log(result.reason === "trailing-text"
      ? "选票合法，JSON 后附带说明。仅使用对象内的选票。"
      : "选票合法，仅需去除 Markdown 代码围栏。");
  } else console.warn("未取得可验证的响应，不能据此通过准入。");
  if (mode === "--replay") {
    const saved = voteStatus("data", base, model);
    console.log("只读回放，未调用模型、写入选票或更改准入。模型池当前状态", saved ? voteAdmissionLabels[saved] : "未验证");
  }
  if (!result.pass) process.exitCode = 1;
}
main().catch(e => {
  console.error(e?.code === "EEXIST" ? "批次已存在，禁止重复请求" :
    "验证未完成，请检查历史存档、模型配置和证据。用法：npm run verify:vote [-- --run 或 --replay 批次名]");
  process.exitCode = 2;
});
