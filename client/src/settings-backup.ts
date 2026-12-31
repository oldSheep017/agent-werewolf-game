import { resizeSeats, validSetup, type Setup } from "../../shared/lineup";
import { defaults, parsePreferences, prefKey, type Preferences } from "./preferences";

export const presetKey = "moon-theatre.setups.v1";
export type Preset = { name: string; setup: Setup };
const format = "moon-theatre.settings";
const version = 1;
export const maxBackupBytes = 8 * 1024 * 1024;
const keys = Object.keys(defaults) as (keyof Preferences)[];

function cleanPresets(input: unknown): Preset[] {
  if (!Array.isArray(input)) throw new Error("预设列表格式错误");
  const seen = new Set<string>();
  return input.map(p => {
    if (typeof p?.name !== "string" || !p.name.trim() || p.name.length > 24 ||
        p.name !== p.name.trim() || seen.has(p.name) || !validSetup(p.setup))
      throw new Error("预设名称重复或阵容不合法");
    seen.add(p.name);
    // Only include the fields used by the lineup editor, including nested seats.
    const { mode, board, size, rounds, calls, seats, winRule } = p.setup as Setup;
    return { name: p.name, setup: { mode, board, size, rounds, calls, ...(winRule ? { winRule } : {}), seats: resizeSeats(seats, size) } };
  });
}

export function loadPresets(storage: Pick<Storage, "getItem">): Preset[] {
  return cleanPresets(JSON.parse(storage.getItem(presetKey) ?? "[]"));
}

export function makeBackup(prefs: Preferences, presets: Preset[]) {
  return { format, version, prefs: parsePreferences(prefs), presets: cleanPresets(presets) };
}

export function previewBackup(text: string, current: Preferences, existing: Preset[]) {
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error("无法解析 JSON 文件"); }
  if (raw?.format !== format || raw.version !== version)
    throw new Error("请选择月下疑局的设置备份，暂不支持此文件或版本");
  const prefs = parsePreferences(raw.prefs);
  if (!raw.prefs || keys.some(key => prefs[key] !== raw.prefs[key]))
    throw new Error("偏好缺失或超出允许范围，未导入");
  const presets = cleanPresets(raw.presets);
  const merged = new Map(existing.map(p => [p.name, p]));
  const duplicates = presets.filter(p => merged.has(p.name)).map(p => p.name);
  for (const p of presets) merged.set(p.name, p);
  return { prefs, merged: [...merged.values()], duplicates, added: presets.length - duplicates.length,
    changes: keys.filter(key => prefs[key] !== current[key]).length };
}

export function restoreBackup(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  plan: ReturnType<typeof previewBackup>, existing: Preset[]) {
  if (JSON.stringify(loadPresets(storage)) !== JSON.stringify(existing))
    throw new Error("预设已在其他窗口更改，请重新打开数据管理");
  const old = storage.getItem(prefKey);
  storage.setItem(prefKey, JSON.stringify(plan.prefs));
  try {
    storage.setItem(presetKey, JSON.stringify(plan.merged));
  } catch (error) {
    if (old === null) storage.removeItem(prefKey);
    else storage.setItem(prefKey, old);
    throw error;
  }
}
