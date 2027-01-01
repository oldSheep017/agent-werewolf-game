import type { RecordItem } from "../Recovery";
import type { View } from "../view-types";

export type ArchiveStatus = "all" | "finished" | "unfinished";
export type ArchiveMode = "all" | "model" | "demo";
export type ArchiveOrder = "newest" | "oldest";
export type ArchiveFilters = { status: ArchiveStatus; mode: ArchiveMode; order: ArchiveOrder; query: string };

export const defaultArchiveFilters: ArchiveFilters = { status: "all", mode: "all", order: "newest", query: "" };
const resultLabels: Record<string, string> = { good: "好人阵营获胜", wolves: "狼人阵营获胜", draw: "本局平局", aborted: "对局中止" };

export const archiveShortId = (id: string) => id.slice(0, 8).toUpperCase();
export const archiveModeLabel = (mode: string) => mode === "demo" ? "演示局" : mode === "model" ? "模型局" : "未知类型";
export const archiveResultLabel = (record: RecordItem, labels: Record<string, string> = resultLabels) =>
  record.result ? labels[record.result] ?? resultLabels[record.result] ?? "已完结" : "未完结";
export const archiveSourceLabel = (record: RecordItem) => record.source === "local" ? "本机存档" : record.source === "oss" ? "云端备份" : "来源未标记";

export function archiveDate(date: string) {
  const value = new Date(date);
  if (!Number.isFinite(value.getTime())) return { day: "日期未知", time: "—" };
  const two = (n: number) => String(n).padStart(2, "0");
  return { day: `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())}`,
    time: `${two(value.getHours())}:${two(value.getMinutes())}` };
}

export function archiveCounts(records: readonly RecordItem[]) {
  const finished = records.filter(r => !!r.result).length;
  return { all: records.length, finished, unfinished: records.length - finished };
}

export function filterArchives(records: readonly RecordItem[], filters: ArchiveFilters, labels?: Record<string, string>) {
  const search = filters.query.trim().toLocaleLowerCase();
  return records.filter(r => {
    if (filters.status === "finished" && !r.result || filters.status === "unfinished" && !!r.result) return false;
    if (filters.mode !== "all" && r.mode !== filters.mode) return false;
    if (!search) return true;
    const date = archiveDate(r.createdAt);
    const terms = [r.id, r.id.replaceAll("-", ""), archiveShortId(r.id), r.createdAt, date.day, date.day.replaceAll("-", "/"), date.time,
      archiveModeLabel(r.mode), archiveResultLabel(r, labels), archiveResultLabel(r), archiveSourceLabel(r), r.result ? "已完结" : "待续局", r.result === "good" ? "好人胜利" : r.result === "wolves" ? "狼人胜利" : "", `第 ${r.round} 轮`, `${r.round}轮`].join(" ").toLocaleLowerCase();
    return search.split(/\s+/).every(word => terms.includes(word));
  }).sort((a, b) => {
    const aTime = Date.parse(a.createdAt), bTime = Date.parse(b.createdAt);
    if (!Number.isFinite(aTime) || !Number.isFinite(bTime)) {
      if (Number.isFinite(aTime)) return -1;
      if (Number.isFinite(bTime)) return 1;
    }
    const diff = (filters.order === "newest" ? bTime - aTime : aTime - bTime);
    return diff || a.id.localeCompare(b.id);
  });
}

/** Editorial covers are the game's own recurring scene art, not screenshots of the match. */
export function archiveArtwork(record: RecordItem) {
  if (record.result === "good") return "/stage/day.webp";
  if (record.result === "wolves") return "/stage/night.webp";
  if (record.result === "draw") return "/stage/dusk.webp";
  return "/stage/auditorium.webp";
}

export function archiveActions(record: RecordItem, busy: boolean, running: boolean) {
  return {
    replay: !busy,
    ending: !busy && !!record.result && record.frameCount > 1,
    resume: !busy && !record.result,
    video: !busy && !running && record.frameCount >= 2,
    videoReason: running ? "请先暂停现场" : record.frameCount < 2 ? "开始对局后即可制作" : "从公开记录制作视频",
  };
}

/** Preview explicitly reads frame zero, public viewpoint. Store only the
 * historical public cast projection, never events, roles, thoughts or model credentials. */
export function archivePreviewPath(id: string) {
  return "state?" + new URLSearchParams({ id, cursor: "0", god: "false" });
}
export type ArchiveCast = { board: View["board"]; cast: { id: string; name: string; seat: number; portrait?: string }[] };
export function projectArchiveCast(v: Pick<View, "id" | "cursor" | "board" | "players">, expectedId: string): ArchiveCast {
  if (v.id !== expectedId || v.cursor !== 0 || !Array.isArray(v.players) || !v.players.length) throw new Error("无法读取开局阵容。");
  return {
    board: v.board,
    cast: v.players.map((p, index) => ({ id: p.id, name: p.name, seat: p.seat ?? index + 1, portrait: p.portrait }))
      .sort((a, b) => a.seat - b.seat),
  };
}
