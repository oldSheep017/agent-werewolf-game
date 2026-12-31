export const BRANDS = {
  custom: { name: "自定义模型", icon: "custom", background: "#eff2fa" },
  longcat: {
    name: "LongCat · 美团",
    icon: "longcat-color",
    background: "#fff3df",
  },
  openai: { name: "ChatGPT", icon: "openai", background: "#e6f3ef" },
  claude: { name: "Claude", icon: "claude-color", background: "#fbecdf" },
  gemini: { name: "Gemini", icon: "gemini-color", background: "#f0efff" },
  deepseek: { name: "DeepSeek", icon: "deepseek-color", background: "#e8efff" },
  qwen: { name: "通义千问", icon: "qwen-color", background: "#f1eaff" },
  doubao: { name: "豆包", icon: "doubao-color", background: "#fff0e6" },
  glm: { name: "GLM · 智谱", icon: "zhipu-color", background: "#eef2ff" },
  kimi: { name: "Kimi", icon: "kimi-color", background: "#f4f4f0" },
  stepfun: { name: "阶跃星辰", icon: "stepfun-color", background: "#e9f4ff" },
  hunyuan: { name: "腾讯混元", icon: "hunyuan-color", background: "#eef3ff" },
  xingchen: { name: "星辰 · 中国电信", icon: "xingchen-color", background: "#eaf3ff" },
  ling: { name: "Ling · 蚂蚁百灵", icon: "ling-color", background: "#fff0f1" },
} as const;
export type BrandId = keyof typeof BRANDS;
export const DEFAULT_WINDOW = 32768;
export const WINDOWS = [8, 16, 32, 64, 128, 256, 512, 1024].map(k => k * 1024);
export { admissionLabels as voteAdmissionLabels, type AdmissionStatus as VoteStatus } from "./action-admission";
export type AgentSpec = {
  contextWindow?: number;
  id: string;
  brand: BrandId;
  label: string;
  modelId: string | null;
  jsonMode: boolean;
  enableThinking?: boolean;
  provider?: "siliconflow" | "demo";
  verifiedAt?: string;
};
export const LEGACY_BRANDS: BrandId[] = [
  "openai",
  "claude",
  "gemini",
  "deepseek",
  "qwen",
  "doubao",
];
export const DEMO_AGENTS: AgentSpec[] = (
  [
    "deepseek",
    "qwen",
    "glm",
    "kimi",
    "longcat",
    "stepfun",
    "ling",
    "deepseek",
    "qwen",
    "glm",
    "kimi",
    "longcat",
  ] as BrandId[]
).map((brand, i) => ({
  id: `demo-${brand}-${i + 1}`,
  brand,
  label: `${BRANDS[brand].name} ${i + 1}号`,
  modelId: null,
  jsonMode: false,
  provider: "demo",
}));
