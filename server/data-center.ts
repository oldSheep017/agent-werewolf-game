import type { State } from "./engine";
import { acquireExecutionLock, gameLockPath, type ExecutionLock } from "./execution-lock";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Change, Package, Section, Summary } from "../shared/data-center";
import { CharacterBook, originalCast } from "./characters";
import { ModelCatalog } from "./catalog";
import { FileExperienceStore } from "./character-engine/files";
import { CharacterEngine } from "./character-engine";
import { addArt, personal, placeImage, profile, restorePersonal, updateHistory } from "./transfer";
import { Changes, check, files, gameName, hash, imageKey, inspectGame, LocalIndex, pack, unpack, voiceFile } from "./data-files";
import { reviewing } from "./review-voices";

// Restoring an older backup under the same paid game ID must not refund
// requests or erase accepted actions. Explicit cross-device reconciliation
// is separate from importing an archive for local resume.
function preventBudgetRollback(current:Buffer,incoming:Buffer) {
  const next:State=JSON.parse(incoming.toString()).frames.at(-1);
  let old:State;
  try {old=JSON.parse(current.toString()).frames.at(-1);}
  catch {if(next.mode==="model")throw Error("旧模型档案损坏，无法核对历史费用，拒绝覆盖");return;}
  if(old?.mode!=="model" && next.mode!=="model")return;
  const valid=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>=0;
  check(old?.mode===next.mode && valid(old.usage?.calls) && valid(next.usage?.calls) &&
    next.usage.calls>=old.usage.calls && Array.isArray(old.events) && next.events.length>=old.events.length &&
    Array.isArray(old.audits) && next.audits.length>=old.audits.length,"禁止用较旧或不一致的模型档案覆盖已消费的对局");
  if(old.requestBudget) {
    const a=old.requestBudget,b=next.requestBudget;
    check(b && (["calls","known","uncertain","unknown","anomalies","costMicros","unpriced","reviewedUnknown","reviews"] as const)
      .every(k=>valid(a[k])&&valid(b[k])&&b[k]>=a[k]),"禁止回退请求预算账本");
    check(!a.stop||!!b.stop||b.reviews>a.reviews||b.policy.calls>a.policy.calls,"禁止通过旧备份解除预算熔断");
  }
}

export class DataCenter {
  private index: LocalIndex;
  private journal: FileExperienceStore;
  private confirmation?: { token: string; fingerprint: string; expiry: number };
  constructor(private dir: string, private book: CharacterBook, private catalog: ModelCatalog,
    private live: () => { id: string | null; busy: boolean }, private release: () => void) {
    this.index = new LocalIndex(dir);
    this.journal = new FileExperienceStore(join(dir,"experiences"));
  }
  private snapshot(force = false) {
    const list = files(this.dir);
    const { id: active } = this.live();
    const revision = hash(JSON.stringify([active,...list]));
    const games = this.index.games(list, force);
    const people = this.book.read().people;
    const used = new Set([...people.map(p => p.portrait),...games.flatMap(g => g.portraits)]);
    const damaged = games.filter(g => g.damaged).length;
    const orphan = [...list.keys()].filter(f => (voiceFile.test(f) && !list.has(gameName(f.slice(0,36)))) ||
      (!damaged && f.startsWith("portraits/") && !used.has(f.slice(10))));
    return { games, list, active, revision, people, orphan, damaged };
  }
  summary(force = false): Summary {
    const { games, list, active, revision, people, orphan, damaged } = this.snapshot(force);
    const engine = new CharacterEngine(() => people,this.journal);
    const counts = people.map(({id}) => {
      const h = engine.history(id);
      return { id, encounters:h.encounters, relations:h.relationships.length, memories:h.memories.length };
    });
    return { games, active, revision, people, counts, damaged, orphanCount:orphan.length,
      blocked:this.live().busy, models:this.catalog.portable().models,
      bytes:[...list.values()].reduce((n,x) => n+x.bytes,0) };
  }

  export(sections: Section[], ids?: string[], person?: string) {
    const { games, people, list } = this.snapshot();
    const data: Package = { format:"moon-theatre.data",version:1,createdAt:new Date().toISOString(),images:{} };
    const chosen = people.filter(c => !person || c.id === person);
    check(chosen.length,"未找到人物");
    const image = (key: string) => {
      if (imageKey.test(key)) data.images![key] = readFileSync(join(this.dir,"portraits",key)).toString("base64");
    };
    if (sections.includes("people")) {
      data.people = chosen.map(profile);
      const map=this.book.read().voiceBindings;
      data.voiceBindings=Object.fromEntries(chosen.filter(p=>map?.[p.id]).map(p=>[p.id,map![p.id]]));
      for (const c of chosen) { image(c.portrait); addArt(data,c); }
    }
    if (sections.includes("history")) {
      const entries = this.journal.list();
      data.history = chosen.map(c => personal(entries,c.id,people));
    }
    if (sections.includes("models")) Object.assign(data,this.catalog.portable());
    if (sections.includes("games")) {
      const rows = games.filter(g => ids ? ids.includes(g.id) : !g.damaged);
      check(!ids || (rows.length === ids.length && !rows.some(g => g.damaged)),"选择包含损坏或不存在的档案");
      data.games = rows.map(row => {
        row.portraits.forEach(image);
        const voice = row.id + ".voices.json";
        return { id:row.id, br:pack(readFileSync(join(this.dir,gameName(row.id)))),
          review:list.has(voice) ? pack(readFileSync(join(this.dir,voice))) : undefined };
      });
    }
    check(Buffer.byteLength(JSON.stringify(data)) < 180 * 1024 * 1024,"数据包超过 180 MB，请分批导出");
    return data;
  }

  private restore(op: Change, state: ReturnType<DataCenter["snapshot"]>, changes: Changes) {
    const { bundle: data, sections } = op;
    check(data?.format === "moon-theatre.data" && data.version === 1 && Array.isArray(sections) && sections.length,
      "请选择有效的月下疑局数据包");
    const notes: string[] = [];
    const cast = new Map(state.people.map(c => [c.id,c]));
    if (sections.includes("people")) {
      check(Array.isArray(data.people));
      const voiceBindings={...this.book.read().voiceBindings};
      const seen = new Set<string>();
      let replaced = 0;
      for (const raw of data.people) {
        const c = profile(raw);
        check(!seen.has(c.id),"人物编号重复");
        seen.add(c.id);
        if (cast.has(c.id)) replaced++;
        if (imageKey.test(c.portrait)) placeImage(data,c.portrait,changes);
        const bindings=data.voiceBindings?.[c.id];
        if(bindings!==undefined){
          check(bindings && typeof bindings==="object" && !Array.isArray(bindings) &&
            Object.keys(bindings).length<=32 && Object.entries(bindings).every(([key,value])=>
            /^[a-z][a-z0-9_-]{0,39}$/.test(key) && typeof value==="string" && /^[a-zA-Z0-9 _.:-]{1,100}$/.test(value)), "音色映射无效");
          voiceBindings[c.id]={...voiceBindings[c.id],...bindings};
        }
        if(raw.voice===undefined && cast.has(c.id)) c.voice=cast.get(c.id)!.voice;
        cast.set(c.id,c);
      }
      const people = [...cast.values()];
      check(new Set(people.map(p => p.name)).size === people.length &&
        !people.some(p => originalCast.some(c => c.id !== p.id && c.name === p.name)), "存在同名不同人物，请先改名");
      changes.set(".characters",JSON.stringify({people,voiceBindings,revision:this.book.read().revision+1}));
      notes.push("人物 " + seen.size + " 位，覆盖同编号 " + replaced + " 位");
    }
    if (sections.includes("history")) {
      check(Array.isArray(data.history));
      const entries = this.journal.list();
      const imported = restorePersonal(entries,data.history,[...cast.values()]);
      const count = updateHistory(entries,op,changes,imported);
      notes.push("合并 " + count + " 场经历，同场覆盖本人视角，保留其他人物的记录");
    }
    if (sections.includes("models")) {
      check(Array.isArray(data.models) && Array.isArray(data.removed ?? []));
      changes.set(".model-connections",JSON.stringify(this.catalog.planRestore(data.models,data.removed ?? [])));
      notes.push("合并 " + data.models.length + " 个模型，保留本机匹配的密钥，新连接停用待验证");
    }
    if (sections.includes("games")) {
      check(Array.isArray(data.games));
      let replaced = 0, total = 0;
      const seen = new Set<string>();
      for (const row of data.games) {
        const file = gameName(row.id);
        check(!seen.has(row.id) && !reviewing(row.id),"重复编号或复盘尚未结束");
        seen.add(row.id);
        if (row.id === state.active) {
          check(state.list.has(file) && hash(readFileSync(join(this.dir,file))) === hash(unpack(row.br)),"不能覆盖现场对局，请先切换现场");
          continue;
        }
        if (state.list.has(file)) replaced++;
        const bytes = unpack(row.br);
        total += bytes.length;
        check(total <= 4 * 1024 ** 3,"请分批恢复档案");
        const info = inspectGame(row.id,bytes);
        if(state.list.has(file)) preventBudgetRollback(readFileSync(join(this.dir,file)),bytes);
        info.portraits.forEach(key => placeImage(data,key,changes));
        changes.set(file,() => unpack(row.br));
        const voice = row.id + ".voices.json";
        if (row.review) {
          const content = unpack(row.review,8*1024**2);
          const review = JSON.parse(content.toString());
          check(review.schemaVersion === 1 && ["pending","ready","error"].includes(review.review?.status),"复盘格式无效");
          changes.set(voice,content);
        } else if (state.list.has(voice)) changes.set(voice,null);
      }
      notes.push("档案 " + seen.size + " 局，覆盖同编号 " + replaced + " 局，保留现场");
    }
    if (sections.includes("browser")) notes.push("替换浏览器偏好并合并阵容预设");
    check(notes.length);
    return notes.join("。");
  }

  change(op: Change, revision: string, token?: string) {
    const state = this.snapshot();
    check(revision === state.revision,"数据有变化，请重新刷新后操作");
    check(!this.live().busy,"请先暂停现场并等待当前行动结束");
    const fingerprint = hash(JSON.stringify([revision,op]));
    if (token !== undefined) {
      const prev = this.confirmation;
      this.confirmation = undefined;
      check(prev && prev.token === token && prev.fingerprint === fingerprint && prev.expiry > Date.now(),"确认已失效，请重新预览");
    }
    const changes = new Changes();
    let message = "";
    const { action } = op;
    if (action === "import") message = this.restore(op,state,changes);
    else if (action === "delete") {
      check(Array.isArray(op.ids) && op.ids.length);
      for (const id of new Set(op.ids)) {
        const file = gameName(id);
        check(id !== state.active && !reviewing(id) && state.list.has(file),"现场、复盘中的对局或缺失档案不能删除");
        changes.set(file,null);
        changes.set(id+".voices.json",null);
      }
      const ids = [...new Set(op.ids)];
      const codes = ids.slice(0,5).map(id => id.slice(0,8)).join("、");
      message = "删除 " + codes + (ids.length > 5 ? " 等" : "，共") + ids.length + " 局本机档案及复盘，保留人物经历和云端副本";
    } else if (["forget","resetMemory","resetRelations","recalculate"].includes(action)) {
      const c = state.people.find(p => p.id === op.id);
      check(c,"未找到人物");
      const n = updateHistory(this.journal.list(),op,changes);
      const title = action === "forget" ? "删除与 " + (state.people.find(p => p.id === op.peer)?.name ?? op.peer) + " 的互动（事件 " + op.event + "）" : action === "resetMemory" ? "清空互动记忆，按剩余同场记录重算关系" :
        action === "resetRelations" ? "重置至今的关系，保留手札" : "从全部现存经历重新计算关系，撤销关系重置";
      message = c.name + " · " + title + "。影响 " + n + " 场，其他人的视角不变";
    } else if (action === "clean") {
      for (const file of state.orphan) changes.set(file,null);
      message = "清理 " + state.orphan.length + " 个未被引用的本机资源";
    } else if (action === "clearHistory") {
      for (const file of state.list.keys()) if (file.startsWith("experiences/")) changes.set(file,null);
      message = "清空所有人物的记忆和关系，保留对局档案";
    } else if (action === "clearModels") {
      changes.set(".model-connections",null);
      message = "移除所有本机自定义连接和已存密钥，恢复环境默认模型";
    } else if (action === "clearPeople") {
      changes.set(".characters",null);
      message = "恢复内置人物并移除自建人物，保留经历及存档。请先备份自建人物";
    } else if (action === "factory") {
      check(!state.games.some(g => reviewing(g.id)),"请等待复盘结束");
      for (const file of state.list.keys()) changes.set(file,null);
      message = "结束现场并移除全部本机档案、复盘、人物修改、立绘、关系、记忆、自定义模型及密钥、当前浏览器偏好与预设。保留环境变量及云端副本";
    } else throw new Error("不支持的操作");
    if (token === undefined) {
      this.confirmation = { fingerprint, token: randomUUID(), expiry:Date.now()+180000 };
      return { message, token:this.confirmation.token };
    }
    const leases:ExecutionLock[]=[];
    try {
      // An import/delete must not overwrite an archive another process is
      // executing. The locally active factory-reset game is already leased.
      for (const id of changes.gameIds().sort()) {
        if(id===state.active && action==="factory") continue;
        leases.push(acquireExecutionLock(gameLockPath(this.dir,id)));
      }
      check(this.snapshot().revision===revision,"数据有变化，请重新刷新后操作");
      changes.commit(this.dir);
      if (action === "factory") this.release();
    } finally {for(const lease of leases.reverse())lease.release();}
    if (["factory","clearPeople"].includes(action) || op.sections?.includes("people")) this.book.reload();
    if (["factory","clearModels"].includes(action) || op.sections?.includes("models")) this.catalog.reload();
    return { message, done:true };
  }
}
