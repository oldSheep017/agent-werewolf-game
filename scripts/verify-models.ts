// 真实连通性测试：对本机 .env 中配置的 SiliconFlow 逐一请求 models.json 的 12 个候选模型，
// 验证每个模型能否返回合法的结构化发言（JSON 协议与 jsonMode 配置一致）。
// 用法：npm run verify:models（需要先配置 .env 的 MODEL_API_KEY，会消耗少量额度）。
import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Game } from "../server/engine";
import { modelProvider } from "../server/provider";
import pool from "../models.json";
import type { AgentSpec } from "../shared/agents";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(resolve(root, ".env"))) loadEnvFile(resolve(root, ".env"));

const agents = pool.agents as AgentSpec[];

function speakPacket(agent: AgentSpec) {
  const g = new Game("demo", undefined, undefined, 12);
  g.begin();
  const player = g.s.players[0];
  const packet = g.packet({ kind: "speak", playerId: player.id });
  packet.player.agentId = agent.id;
  packet.player.modelId = agent.modelId ?? undefined;
  packet.player.name = agent.label;
  return packet;
}

async function main() {
  if (!process.env.MODEL_BASE_URL || !process.env.MODEL_API_KEY) {
    console.error("缺少 MODEL_BASE_URL / MODEL_API_KEY，请先复制 .env.example 并填写实际 Key。");
    process.exit(1);
  }
  console.log(
    `连通性测试：${agents.length} 个候选模型 → ${process.env.MODEL_BASE_URL}\n`,
  );
  let ok = 0;
  for (const agent of agents) {
    const packet = speakPacket(agent);
    try {
      const reply = await modelProvider(
        packet,
        new AbortController().signal,
        undefined,
        agent,
      );
      const action = reply.action as
        | { type?: string; text?: string }
        | null;
      const valid =
        !reply.outputError &&
        action?.type === "speak" &&
        typeof action.text === "string" &&
        action.text.length > 0;
      if (valid) ok++;
      const detail = valid
        ? `发言 “${action!.text!.slice(0, 28)}${action!.text!.length > 28 ? "…" : ""}”`
        : (reply.outputError ?? "未返回有效发言");
      console.log(
        `${valid ? "✓" : "✗"} ${agent.label.padEnd(20)} ${agent.modelId}  ${detail}  (${reply.elapsedMs}ms, ${reply.inputTokens ?? "-"}/${reply.outputTokens ?? "-"} tok)`,
      );
    } catch (e) {
      console.log(
        `✗ ${agent.label.padEnd(20)} ${agent.modelId}  异常：${(e as Error).message}`,
      );
    }
  }
  console.log(`\n结果：${ok}/${agents.length} 个模型连通并返回结构化发言。`);
  process.exit(ok === agents.length ? 0 : 1);
}

void main();
