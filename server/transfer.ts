import { voiceDefaults } from "../shared/voices";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { characterFields, type Character, type CharacterField } from "../shared/characters";
import type { Experience } from "../shared/character-history";
import type { Change, Package } from "../shared/data-center";
import { portraits } from "../shared/portraits";
import { originalCast } from "./characters";
import { Changes, check, hash, imageKey } from "./data-files";

const personId = (id: string) => typeof id === "string" &&
  (originalCast.some(p => p.id === id) || /^[a-f0-9-]{36}$/.test(id));
const humanName = (s: string) => typeof s === "string" && /^[\p{L}·]{1,8}$/u.test(s);
export function profile(input: Character) {
  check(personId(input.id) && humanName(input.name) && typeof input.color === "string" && /^#[a-f0-9]{6}$/i.test(input.color) &&
    typeof input.portrait === "string" && (!input.portrait || portraits.has(input.portrait) || imageKey.test(input.portrait)),
    "人物编号、姓名或形象无效");
  const c = { id:input.id, color:input.color, portrait:input.portrait } as Character;
  for (const key of Object.keys(characterFields) as CharacterField[]) {
    const v = key==="voice" && input.voice===undefined ? voiceDefaults[input.id]??"" : input[key];
    check(typeof v === "string" && v.length <= characterFields[key][1] && !/[\x00-\x09\x0b-\x1f]/.test(v), "人物字段无效");
    c[key] = v;
  }
  check(c.style.trim(), "缺少人物性格");
  return c;
}

export function addArt(bundle: Package, c: Character) {
  const slug = portraits.get(c.portrait);
  if (!slug) return;
  const art = bundle.artwork ??= {};
  art[c.id] = Object.fromEntries(["idle","night","speaking","idle-bust","bust"].map(kind => [
    kind, readFileSync(new URL("../client/public/cast/" + slug + "-" + kind + ".webp", import.meta.url)).toString("base64"),
  ]));
}
export function placeImage(bundle: Package, key: string, changes: Changes) {
  check(imageKey.test(key) && typeof bundle.images?.[key] === "string", "备份缺少自定义立绘");
  const data = Buffer.from(bundle.images[key],"base64");
  check(data.length >= 30 && data.length <= 2 ** 21 && data.toString("ascii",0,4) === "RIFF" &&
    data.toString("ascii",8,12) === "WEBP" && data.readUInt32LE(4) === data.length - 8 && hash(data) === key, "立绘损坏");
  changes.set(join("portraits",key),data);
}
export const owns = (e: Experience,id: string) => (e.owners ?? e.participants).includes(id);
const keyOf = (e: Experience) => hash(JSON.stringify([e.source,e.reference]));
export function personal(entries: Experience[], id: string, cast: Character[]) {
  return { id, entries: entries.filter(e => owns(e,id)).map(e => ({
    source:e.source, reference:e.reference, date:e.date, participants:e.participants, owners:[id],
    reset:e.reset?.includes(id) ? [id] : [],
    peerNames:Object.fromEntries(e.participants.map(p => [p,cast.find(c => c.id === p)?.name ?? e.peerNames?.[p] ?? "旧识"])),
    observations:e.observations.filter(o => o.owner === id),
  })) };
}

export function restorePersonal(entries: Experience[], data: NonNullable<Package["history"]>, roster: Character[]) {
  const map = new Map(entries.map(e => [keyOf(e),structuredClone(e)]));
  const replaced = new Set<string>();
  for (const { id, entries: incoming } of data) {
    check(roster.some(p => p.id === id) && !replaced.has(id) && Array.isArray(incoming), "缺少对应人物或人物重复");
    replaced.add(id);
    const seen = new Set<string>();
    for (const e of incoming) {
      check(typeof e.source === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(e.source) &&
        typeof e.reference === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(e.reference) &&
        typeof e.date === "string" && Number.isFinite(Date.parse(e.date)) &&
        Array.isArray(e.participants) && e.participants.every(personId) && e.participants.includes(id) &&
        e.participants.length >= 2 && new Set(e.participants).size === e.participants.length &&
        Array.isArray(e.observations), "人物经历无效");
      const key = keyOf(e);
      check(!seen.has(key), "人物经历重复");
      seen.add(key);
      const old = map.get(key) ?? { source:e.source,reference:e.reference,date:e.date,
        participants:e.participants, owners:[], observations:[] } as Experience;
      check(old.date === e.date && old.participants.length === e.participants.length &&
        old.participants.every(p => e.participants.includes(p)), "同编号的经历参与者或日期不同");
      old.owners = [...new Set([...(old.owners ?? old.participants),id])];
      old.reset = (old.reset ?? []).filter(p => p !== id);
      if (e.reset?.includes(id)) old.reset.push(id);
      old.peerNames ??= Object.fromEntries(e.participants.map(p => [p, humanName(e.peerNames?.[p] ?? "") ? e.peerNames![p] : "旧识"]));
      old.observations = old.observations.filter(o => o.owner !== id);
      const events = new Set<string>();
      for (const {owner,peer,kind,event,description} of e.observations) {
        const eventKey = JSON.stringify([peer,kind,event]);
        check(owner === id && peer !== id && e.participants.includes(peer) && !events.has(eventKey) &&
          Number.isSafeInteger(event) && event >= 0 && ["aligned","opposed","supported"].includes(kind) &&
          typeof description === "string" && description.length > 0 && description.length <= 160, "人物互动无效");
        events.add(eventKey);
        old.observations.push({owner,peer,kind,event,description});
      }
      map.set(key,old);
    }
  }
  return [...map.values()];
}
export function updateHistory(entries: Experience[], op: Change, changes: Changes, imported?: Experience[]) {
  const old = new Map(entries.map(e => [keyOf(e), JSON.stringify(e)]));
  let changed = 0;
  for (const e of imported ?? structuredClone(entries)) {
    if (!imported) {
      const id = op.id!;
      if (!owns(e,id)) continue;
      if (op.action === "resetRelations" || op.action === "recalculate") {
        const reset = new Set(e.reset ?? []);
        if (op.action === "resetRelations") reset.add(id);
        else reset.delete(id);
        e.reset = [...reset];
      } else if (op.action === "resetMemory" || (op.action === "forget" && e.source === op.source && e.reference === op.reference)) {
        e.observations = e.observations.filter(o => o.owner !== id || (op.action === "forget" &&
          (o.peer !== op.peer || o.event !== op.event || o.kind !== op.kind)));
      }
    }
    const key = keyOf(e);
    if (old.get(key) === JSON.stringify(e)) continue;
    changes.set(join("experiences",key+".json"),JSON.stringify({version:1,entry:e}));
    changed++;
  }
  if (op.action === "forget") check(changed,"记忆已更改，请刷新");
  return changed;
}
