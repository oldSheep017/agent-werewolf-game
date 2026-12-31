import { voiceDefaults } from "../shared/voices";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { initialSoul } from "./souls";
import { residents } from "../shared/residents";
import { legacyResidents } from "./legacy-residents";
import { characterFields, type CastBook, type Character, type CharacterField } from "../shared/characters";

export const originalCast: Character[] = residents.map(person => ({
  ...person, soul: initialSoul(person.id), portrait: person.name,
}));

// Upgrade only values shipped with the previous Joey; preserve personal edits.
const oldJoey = {
  tag: "一件斗篷里的三只鼠",
  style: "栗子敢押，奶酪爱挑错，豆豆总怕押错。常用「我们仨」起头，话到一半自己拆台，最后由一张嘴给出一个决定。",
  likes: "奶酪脆边、宽斗篷、能坐下仨的椅子", dislikes: "按脑袋收钱",
  habit: "栗子说到「一致同意」时，斗篷底下总有谁踩他一脚。",
  quote: "我们仨一致同意……好吧，两票赞成，也算过了。",
  story: "地窖里三只老鼠合租一件斗篷。登记那天，栗子报了名字，奶酪签了字，豆豆负责按手印。从此镇上的户籍簿上，只有乔伊那一栏留着三排小爪印。",
  voice: "灵活的青年声，一人口播。起头兴冲冲，中途小声改口，最后郑重拍板。",
  soul: "栗子敢押，奶酪找反例，豆豆担心押错。三只鼠共用乔伊一席一票，信息相同。\n偶尔以「我们仨」开头再改口，合成一段话、一个选择，不写分角台本。\n猜错就认。伪装时可借分歧试探风向。",
};

const previousAnimals: Record<string, Partial<Record<keyof Character, string>>> = {
  p1: {
    tag: "阁楼里的星图学者",
    habit: "满屋找铅笔，最后总能从发髻里拔出两支。",
    soul: "你是校对星图的学者。找独立的消息来源，别把转述算成两份证据。\n说到关键处可以停一下，指出最没底的假设。被反证说服就兴奋地更正。\n伪装时揪住对方最薄弱的前提，诱他把猜测说满。",
  },
  p2: {
    tag: "红炉边的铁匠学徒",
    habit: "要下狠心时，先把黄发带扎紧一圈。",
    soul: "你是铁匠学徒，敢率先押票，也容易把犹豫当成心虚。\n短句亮选择，挑最刺眼的事直接点名，遇到硬证据就当众认栽。\n伪装时抢先挑个真疑点，激别人先跟你表态，再追问犹豫的人。",
  },
  p7: {
    tag: "白浪号船长",
    habit: "听见两个互相冲突的主张，会在指间打一个绳结。",
    soul: "你是白浪号船长。争论越乱，句子越短。点明关键分歧，给出自己愿意担责的选择。别把提议当命令。\n警惕盲从，听到被忽略的风险就纠偏。伪装时把讨论缩到有利的选项，催人表态。",
  },
};

function restoreProfile(saved: Character): Character {
  const person = { ...saved, voice: saved.voice ?? voiceDefaults[saved.id] ?? "",
    soul: saved.soul?.trim() ? saved.soul : initialSoul(saved.id) };
  const defaults = originalCast.find(p => p.id === person.id);
  const old = legacyResidents.get(person.id);
  if (old && defaults) {
    for (const key of Object.keys(old) as (keyof typeof old)[]) {
      const value = key === "soul" ? createHash("sha256").update(person.soul).digest("hex").slice(0, 16) : person[key];
      if (value === old[key]) person[key] = defaults[key];
    }
  }
  if (person.id === "p6" && defaults) {
    for (const key of Object.keys(oldJoey) as (keyof typeof oldJoey)[]) {
      if (person[key] === oldJoey[key]) person[key] = defaults[key];
    }
  }
  const previous = previousAnimals[person.id];
  if (previous && defaults) {
    for (const key of ["tag", "habit", "soul"] as const) {
      if (person[key] === previous[key]) person[key] = defaults[key];
    }
  }
  return person;
}

export class CharacterBook {
  private file: string;
  private portraits: string;
  private book: CastBook;
  constructor(private dir: string) {
    this.file = join(dir, ".characters");
    this.portraits = join(dir, "portraits");
    this.book = existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8"))
      : { people: originalCast, revision: 0 };
    this.book.people = this.book.people.map(restoreProfile);
  }
  read() { return this.book; }
  reload() { this.book = new CharacterBook(this.dir).read(); }
  image(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) return;
    const file = join(this.portraits, hash);
    if (existsSync(file)) return readFileSync(file);
  }
  private upload(data: unknown) {
    if (typeof data !== "string" || !data.startsWith("data:image/webp;base64,")) throw new Error("立绘格式无效");
    const bytes = Buffer.from(data.slice(data.indexOf(",") + 1), "base64");
    if (bytes.length < 30 || bytes.length > 2 ** 21 || bytes.toString("ascii", 0, 4) !== "RIFF" ||
        bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length - 8)
      throw new Error("请重新选择立绘，处理后的图片不能超过 2 MB");
    const hash = createHash("sha256").update(bytes).digest("hex");
    mkdirSync(this.portraits, { recursive: true });
    writeFileSync(join(this.portraits, hash), bytes, { mode: 0o600 });
    return hash;
  }
  private commit(next:CastBook) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.file + ".tmp", JSON.stringify(next), { mode: 0o600 });
    renameSync(this.file + ".tmp", this.file);
    this.book = next;
  }
  bindVoice(id:string, provider:string, value:string, revision:unknown) {
    if(revision!==this.book.revision) throw new Error("人物志已更新，请重新打开。");
    if(id!=="narrator" && !this.book.people.some(p=>p.id===id)) throw new Error("未找到该人物。");
    this.commit({...this.book,revision:this.book.revision+1,voiceBindings:this.withVoice(id,provider,value)});
  }
  private withVoice(id:string,provider:string,value:string) {
    const map=this.book.voiceBindings;
    return {...map,[id]:{...map?.[id],[provider]:value}};
  }
  save(input: Record<string, unknown>, mapping?:{provider:string;value:string}) {
    if (input.revision !== this.book.revision) throw new Error("人物志已更新，请重新打开后再编辑");
    const old = this.book.people.find(p => p.id === input.id);
    if (input.id && !old) throw new Error("没有找到这位人物");
    const original = originalCast.find(p => p.id === input.id);
    const person: Character = { ...(old ?? originalCast[0]), id: old?.id ?? randomUUID(),
      portrait: old?.portrait ?? "", color: old?.color ?? "#9ab6c9" };
    if (input.reset === true && original) Object.assign(person, original);
    else {
      for (const key of Object.keys(characterFields) as CharacterField[]) {
        const [title, max] = characterFields[key];
        const value = input[key] === undefined ? old?.[key] : input[key];
        if (value !== undefined && typeof value !== "string") throw new Error(title + "格式不正确");
        const text = (value ?? "").trim().replace(/\r\n?|\n/g, key === "soul" ? "\n" : " ");
        if (!text && (key === "name" || key === "style")) throw new Error("请填写" + title);
        if (text.length > max || /[\x00-\x09\x0b-\x1f]/.test(text)) throw new Error(title + "最多 " + max + " 字");
        person[key] = key === "soul" && !text ? initialSoul(person.id) : text;
      }
      if (!/^[\p{L}·]+$/u.test(person.name)) throw new Error("姓名请使用文字或间隔号");
    }
    if ([...originalCast, ...this.book.people].some(p => p.id !== person.id && p.name === person.name))
      throw new Error("这个名字已经有人使用了");
    if (input.image && !input.reset) person.portrait = this.upload(input.image);
    const people = old ? this.book.people.map(p => p.id === old.id ? person : p) : [...this.book.people, person];
    const voiceBindings={...this.book.voiceBindings};
    if(input.reset) delete voiceBindings[person.id];
    const next = { people, revision: this.book.revision + 1, voiceBindings:
      mapping && !input.reset ? this.withVoice(person.id,mapping.provider,mapping.value) : voiceBindings };
    this.commit(next);
    return { ...next, savedId: person.id };
  }
}
