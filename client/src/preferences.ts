import { defaultAI } from "../../shared/ai-settings";
import { resizeSeats, type Setup } from "../../shared/lineup";
import { defaultPace } from "../../shared/pace";

export const defaults = {
  defaultBoard: "6", defaultMode: "auto", defaultRounds: 8, defaultCalls: 120, restartFrom: "current",
  ...defaultAI,
  startup: "resume", god: false, log: true, immersive: false, pauseOnExit: true, confirmNew: true,
  theme: "auto", text: "standard", zoom: "100", brightness: 100,
  director: true, names: true, badges: true, bust: true, viewpoints: true, votes: true, motion: "full",
  master: 100, nightHost: true, pipeline: true, voice: false, voiceVolume: 90, music: false, volume: 35, effects: 100, track: "auto", muteAway: true,
  holdMs: defaultPace.holdMs, actionMs: defaultPace.actionMs, fastNight: defaultPace.fastNight, speed: "1", stream: true, scroll: true, replay: "1", review: false,
};
export type Preferences = typeof defaults;
export function defaultSetup(prefs: Preferences, ready: boolean): Setup {
  const king = prefs.defaultBoard === "wolfKing";
  const size = king ? 12 : Number(prefs.defaultBoard);
  return {
    mode: ready && prefs.defaultMode === "auto" ? "model" : "demo",
    size, board: king ? "wolfKing" : "standard", rounds: prefs.defaultRounds,
    calls: prefs.defaultCalls, seats: resizeSeats([], size),
  };
}
export const prefKey = "moon-theatre.preferences.v1";
export const lastGameKey = "moon-theatre.last-game";

type Key<T> = { [K in keyof Preferences]: Preferences[K] extends T ? K : never }[keyof Preferences];
type Select = { key: Key<string>; options: [string, string][] };
type Range = { key: Key<number>; min: number; max: number; step: number; unit: string };
type Field = { label: string; note?: string } & (Select | Range | { key: Key<boolean> });
const speedOptions: [string, string][] = ["0.5","1","1.5","2","3"].map(n => [n, n + " 倍"]);
const volume = { min: 0, max: 100, step: 1, unit: "%" };
export const categories: { title: string; fields: Field[] }[] = [
  { title: "通用设置", fields: [
    { key: "startup", label: "启动时", options: [["lobby","进入大厅"],["resume","回到上次对局"]],
      note: "优先返回已有现场。服务重启后仅恢复上次未完结的存档，保持暂停。" },
    { key: "god", label: "默认使用上帝视角", note: "开启后以可见身份和夜间行动的上帝视角入席。" },
    { key: "log", label: "默认展开记录栏" },
    { key: "immersive", label: "默认沉浸观战", note: "进入圆桌时生效，按 Esc 可退出。" },
    { key: "pauseOnExit", label: "离开对局自动暂停", note: "返回大厅或关闭页面时暂停。关闭此项后，对局可能继续消耗额度。" },
    { key: "confirmNew", label: "重新开局前确认" },
  ] },
  { title: "画面与显示", fields: [
    { key: "theme", label: "界面主题", note: "常亮显示白天大厅，常暗显示夜晚大厅。跟随对局阶段时大厅为夜景，局内随阶段切换。", options: [["auto","跟随对局阶段"],["light","常亮"],["dark","常暗"]] },
    { key: "text", label: "阅读字号", note: "用于字幕、对局记录与复盘正文。", options: [["small","小"],["standard","标准"],["large","大"]] },
    { key: "zoom", label: "界面缩放", options: ["90","100","110","120"].map(n => [n, n + "%"]) },
    { key: "brightness", label: "背景亮度", min: 50, max: 130, step: 5, unit: "%" },
    { key: "names", label: "显示观战模型名称" },
    { key: "badges", label: "显示模型品牌角标" },
    { key: "bust", label: "显示发言立绘", note: "常驻人物随情绪变换表情，完整动画下会眨眼、呼吸和配合字幕开口。关闭立绘时显示圆形头像。" },
    { key: "viewpoints", label: "显示玩家观点", note: "悬停或聚焦玩家时展示公开观点时间轴。" },
    { key: "votes", label: "显示投票连线" },
    { key: "motion", label: "演出动画", note: "控制弹窗、发牌、昼夜过场、逐票揭晓和离席演出。简洁模式下弹窗只淡入淡出，关闭后直接显示。", options: [["off","关闭"],["simple","简洁"],["full","完整"]] },
  ] },
  { title: "声音设置", fields: [
    { key: "master", label: "主音量", ...volume },
    { key: "voice", label: "人物配音", note: "开启后，公开发言和遗言会发送到配音平台，按量计费。回放只读本地缓存。" },
    { key: "nightHost", label: "夜间主持人", note: "自动对局按板子报幕。开启人物配音后朗读，首次合成按量计费。快速夜晚跳过报幕。" },
    { key: "pipeline", label: "流式配音与提前推理", note: "现场边合成边播放，连续发言时提前请求下一位 AI。提前退出也可能计费。" },
    { key: "voiceVolume", label: "人声音量", ...volume },
    { key: "music", label: "背景音乐", note: "大厅播放《Moonlit Village Secret》，进入圆桌后按下方设置切换。" },
    { key: "volume", label: "音乐音量", ...volume },
    { key: "effects", label: "游戏音效", note: "控制发牌、翻牌、昼夜、狼人行动、揭票、出局和自爆音效。", ...volume },
    { key: "track", label: "对局音乐", options: [["auto","跟随对局阶段"],["day","柳村清晨"],["night","虚空之息"]] },
    { key: "muteAway", label: "窗口失焦时静音" },
  ] },
  { title: "观战与演出", fields: [
    { key: "director", label: "自动导演", note: "完整动画跟随发言、点名与争论切镜。简洁模式只跟随发言，关闭动画后仍可手动选全桌或人物特写。" },
    { key: "holdMs", label: "发言结束停留", note: "最后一个字显示完，再停留这段时间。", min: 0, max: 10000, step: 500, unit: "秒" },
    { key: "actionMs", label: "行动间隔", min: 0, max: 3000, step: 100, unit: "秒" },
    { key: "fastNight", label: "快速夜晚", note: "省去夜间行动间隔，保留所有决策。" },
    { key: "stream", label: "流式发言", note: "关闭后仅展示已提交的完整发言。" },
    { key: "speed", label: "逐字字幕速度", note: "标点处稍停。开启流式发言和演出动画后生效，演出中可随时调整。",
      options: [["0.5","慢读 · 4 字/秒"],["0.75","舒缓 · 6 字/秒"],["1","标准 · 8 字/秒"],["1.5","轻快 · 12 字/秒"],["2","快速 · 16 字/秒"],["3","极速 · 24 字/秒"]] },
    { key: "scroll", label: "自动滚动对局记录" },
    { key: "replay", label: "回放速度", note: "回放时整段显示，长发言会多停留一会儿。", options: speedOptions },
    { key: "review", label: "终局自动打开赛后复盘", note: "仅在现场对局结束时打开一次。" },
  ] },
  { title: "对局默认值", fields: [
    { key: "defaultBoard", label: "人数与板型", note: "修改后同步到大厅。缩小人数会移除多出的预选席位。",
      options: [["6","6 人 · 标准"],["9","9 人 · 标准"],["12","12 人 · 标准"],["wolfKing","12 人 · 白狼王"]] },
    { key: "defaultMode", label: "开局模式", note: "优先真实模型时，模型池不可用会切换为演示。",
      options: [["auto","优先真实模型"],["demo","演示"]] },
    { key: "defaultRounds", label: "最长轮数", note: "达到上限仍未分出胜负时结束对局。", min: 1, max: 12, step: 1, unit: "轮" },
    { key: "defaultCalls", label: "模型请求上限", note: "对局行动含重试和提前推理，额度不足暂停。", min: 1, max: 200, step: 1, unit: "次" },
    { key: "restartFrom", label: "重新开局时", note: "决定局内开局面板的初始值，人物和模型重新抽取。",
      options: [["current","沿用本局"],["defaults","使用默认值"]] },
  ] },
  { title: "AI 行为", fields: [
    { key: "speechLength", label: "公开发言长度", note: "适用于公开发言和遗言。明显超长或夹杂外语只记入审计，不额外请求。",
      options: [["natural","自然发挥"],["brief","精简 · 80 字内"],["detailed","展开 · 150–250 字"]] },
    { key: "speechFocus", label: "表达侧重", note: "保留各自的人物性格，私聊和投票不受影响。",
      options: [["persona","跟随人物"],["evidence","分析证据"],["dialogue","回应他人"]] },
    { key: "timeoutMs", label: "单次请求超时", note: "超时、断流和临时网关错误合计最多自动重试一次，仍失败时保留进度。", min: 10000, max: 120000, step: 1000, unit: "秒" },
    { key: "retries", label: "额外重试上限", note: "连接异常和输出修正共用，每次都会消耗额度，可能产生费用。设为 0 可关闭自动重试。",
      min: 0, max: 3, step: 1, unit: "次" },
  ] },
];

export function parsePreferences(input: unknown): Preferences {
  const result = { ...defaults };
  if (!input || typeof input !== "object") return result;
  for (const { fields } of categories) for (const field of fields) {
    const value = (input as Record<string, unknown>)[field.key];
    if ("options" in field) {
      if (typeof value === "string" && field.options.some(([v]) => v === value)) result[field.key] = value;
    } else if ("min" in field) {
      if (typeof value === "number" && Number.isInteger(value) && value >= field.min && value <= field.max &&
          (value - field.min) % field.step === 0)
        result[field.key] = value;
    } else if (typeof value === "boolean") result[field.key] = value;
  }
  return result;
}
export function readPreferences() {
  try { return parsePreferences(JSON.parse(localStorage.getItem(prefKey) ?? "{}")); }
  catch { return { ...defaults }; }
}
