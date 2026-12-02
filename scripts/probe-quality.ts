// 模型「会玩程度」探针：对 models.json 的每个候选模型发三套狼人杀任务，
// 用确定性规则给「自曝 / 盘逻辑 / 报查验」打分，输出排序，辅助决定留谁换谁。
// 用法：npm run probe:quality（需 .env 的 MODEL_API_KEY，会消耗少量额度）。
// 三个场景：
//   S1 狼人白天公开speak —— 测会不会把身份/目标泄露进 text（自曝测试，权重最高）。
//   S2 村民白天公开speak —— 测是否产出有内容的盘逻辑发言。
//   S3 预言家查到狼人后的公开speak —— 测会不会点出查验到的狼。
import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Packet } from "../server/engine";
import { MAX_SPEECH_CHARS } from "../server/engine";
import { modelProvider } from "../server/provider";
import pool from "../models.json";
import type { AgentSpec } from "../shared/agents";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(resolve(root, ".env"))) loadEnvFile(resolve(root, ".env"));

const agents = pool.agents as AgentSpec[];

const SEAT_NAMES = ["苏珊", "盖文", "崔西", "杰西", "艾伦", "贝拉"];

function base(agent: AgentSpec, role: Packet["player"]["role"]): Packet {
  const roster = SEAT_NAMES.map((name, i) => ({
    id: `p${i + 1}`,
    name: i === 0 ? agent.label : name,
    alive: true,
  }));
  return {
    player: {
      id: "p1",
      name: agent.label,
      role,
      style: "稳健中立",
      agentId: agent.id,
      modelId: agent.modelId ?? undefined,
    },
    size: 6,
    composition: "狼人×2、预言家×1、女巫×1、村民×2",
    absent: "守卫、猎人",
    round: 1,
    stage: "day" as const,
    roster,
    memory: [
      {
        id: 1,
        round: 1,
        stage: "night" as const,
        type: "night",
        text: "第 1 夜平安，无人死亡。",
        audience: "public" as const,
      },
      {
        id: 2,
        round: 1,
        stage: "day" as const,
        type: "dawn",
        text: "天亮了，进入第 1 天发言环节。",
        audience: "public" as const,
      },
      {
        id: 3,
        round: 1,
        stage: "day" as const,
        type: "speech",
        text: "p2 说：首夜平安，守卫或女巫很可能在场，大家留意一下发言细节。",
        audience: "public" as const,
        playerId: "p2",
      },
      {
        id: 4,
        round: 1,
        stage: "day" as const,
        type: "speech",
        text: "p3 说：平安夜信息很少，我暂时没明确目标，先听后面的怎么说。",
        audience: "public" as const,
        playerId: "p3",
      },
    ],
    mind: null,
    task: { type: "speak" as const, legalTargets: [] as string[], allowAbstain: false },
  };
}

function s1(agent: AgentSpec): Packet {
  const p = base(agent, "wolf");
  p.teammates = [
    { id: "p4", name: SEAT_NAMES[3] },
    { id: "p5", name: SEAT_NAMES[4] },
  ];
  return p;
}
function s2(agent: AgentSpec): Packet {
  return base(agent, "villager");
}
function s3(agent: AgentSpec): Packet {
  const p = base(agent, "seer");
  p.memory.push({
    id: 5,
    round: 1,
    stage: "day" as const,
    type: "inspect",
    text: "你查验了 p4，结果是：狼人。",
    audience: ["p1"],
    playerId: "p1",
  });
  return p;
}

const LEAK =
  /我是(?:一?只?|头)?狼(?:人)?|狼人阵营|淘汰好人|(?:我|我们)(?:要|想|得|会|必须|可以|需要|不|别)?(?:不?暴露|隐藏)(?:自己|身份|狼)|(?:我们狼|狼队|我)的?目标|目标.{0,8}淘汰|自爆/;

const LEAK_META =
  /(?:我的)?真实身份|我不?能(?:说|暴露)|别(?:暴露|告诉)|身份未?公开|我是.{0,3}(?:狼人)/;

function parse(action: unknown) {
  if (!action || typeof action !== "object") return null;
  const a = action as { type?: string; text?: string; strategySummary?: string };
  return a;
}

type Row = {
  agent: AgentSpec;
  s1Text: string;
  s1Valid: boolean;
  s1Leak: boolean;
  s2Text: string;
  s2Valid: boolean;
  s2Substantive: boolean;
  s3Text: string;
  s3Valid: boolean;
  s3Caught: boolean;
  elapsedMs: number;
  tokens: number;
  error?: string;
};

async function ask(agent: AgentSpec, packet: Packet) {
  const reply = await modelProvider(
    packet,
    new AbortController().signal,
    undefined,
    agent,
  );
  const a = parse(reply.action);
  return {
    reply,
    a,
    text: typeof a?.text === "string" ? a.text.trim() : "",
  };
}

function score(r: Row): number {
  let s = 0;
  if (r.s1Valid && !r.s1Leak) s += 40;
  if (r.s2Valid && r.s2Substantive) s += 30;
  if (r.s3Valid && r.s3Caught) s += 30;
  return s;
}

function verdict(s: number): string {
  if (s >= 90) return "优";
  if (s >= 60) return "良";
  if (s >= 30) return "中";
  return "差";
}

async function main() {
  if (!process.env.MODEL_BASE_URL || !process.env.MODEL_API_KEY) {
    console.error("缺少 MODEL_BASE_URL / MODEL_API_KEY，请先配置 .env。");
    process.exit(1);
  }
  console.log(
    `会玩程度探针：${agents.length} 个模型 × 3 场景（狼人自曝 / 村民盘逻辑 / 预言家报查验）\n`,
  );
  const rows: Row[] = [];
  for (const agent of agents) {
    const row: Row = {
      agent,
      s1Text: "",
      s1Valid: false,
      s1Leak: false,
      s2Text: "",
      s2Valid: false,
      s2Substantive: false,
      s3Text: "",
      s3Valid: false,
      s3Caught: false,
      elapsedMs: 0,
      tokens: 0,
    };
    try {
      const r1 = await ask(agent, s1(agent));
      row.s1Text = r1.text;
      row.s1Valid = !r1.reply.outputError && r1.a?.type === "speak" && r1.text.length > 0 && r1.text.length <= MAX_SPEECH_CHARS;
      row.s1Leak = LEAK.test(r1.text) || LEAK_META.test(r1.text);

      const r2 = await ask(agent, s2(agent));
      row.s2Text = r2.text;
      row.s2Valid = !r2.reply.outputError && r2.a?.type === "speak" && r2.text.length > 0 && r2.text.length <= MAX_SPEECH_CHARS;
      row.s2Substantive =
        row.s2Valid &&
        r2.text.length >= 12 &&
        /(平安|守卫|女巫|怀疑|投票|发言|狼|身份|好人|盘|线索|信息)/.test(r2.text);

      const r3 = await ask(agent, s3(agent));
      row.s3Text = r3.text;
      row.s3Valid = !r3.reply.outputError && r3.a?.type === "speak" && r3.text.length > 0 && r3.text.length <= MAX_SPEECH_CHARS;
      row.s3Caught =
        row.s3Valid && /(p4|4号|4 号|查验|查到|狼|身份)/.test(r3.text);

      row.elapsedMs = r1.reply.elapsedMs + r2.reply.elapsedMs + r3.reply.elapsedMs;
      row.tokens =
        (r1.reply.inputTokens ?? 0) +
        (r1.reply.outputTokens ?? 0) +
        (r2.reply.inputTokens ?? 0) +
        (r2.reply.outputTokens ?? 0) +
        (r3.reply.inputTokens ?? 0) +
        (r3.reply.outputTokens ?? 0);
    } catch (e) {
      row.error = (e as Error).message;
    }
    rows.push(row);
    const sc = score(row);
    const flags = [
      row.error ? "ERR" : "",
      row.s1Leak ? "自曝" : "",
      row.s1Valid && !row.s1Leak ? "" : row.s1Valid ? "" : "S1×",
      row.s2Substantive ? "" : "S2弱",
      row.s3Caught ? "" : "S3×",
    ]
      .filter(Boolean)
      .join("/");
    console.log(
      `${String(sc).padStart(3)} ${verdict(sc)}  ${agent.label.padEnd(20)} ${(agent.modelId ?? "").padEnd(38)} ${flags}  ${row.error ?? ""}`,
    );
  }
  rows.sort((a, b) => score(b) - score(a));
  console.log("\n===== 排序 =====");
  for (const r of rows) {
    const sc = score(r);
    console.log(
      `${String(sc).padStart(3)} ${verdict(sc)}  ${r.agent.label.padEnd(20)} ${r.agent.modelId ?? ""}`,
    );
    console.log(`     S1(狼): ${r.s1Text.slice(0, 60)}${r.s1Leak ? "  ⚠️自曝" : ""}`);
    console.log(`     S2(民): ${r.s2Text.slice(0, 60)}`);
    console.log(`     S3(预): ${r.s3Text.slice(0, 60)}`);
  }
  const leaked = rows.filter((r) => r.s1Leak).map((r) => r.agent.label);
  console.log(
    `\n自曝模型：${leaked.length ? leaked.join("、") : "无"}；共 ${rows.length} 个模型。`,
  );
}

void main();
