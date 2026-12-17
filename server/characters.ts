import { voiceDefaults } from "../shared/voices";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { initialSoul } from "./souls";
import { CAST } from "./engine";
import { characterFields, type CastBook, type Character, type CharacterField } from "../shared/characters";

const stories: Record<string, [string, string, string, string, string]> = {
  肖恩: ["雨声、苦咖啡和旧地图", "有人替他把话说完", "拿不准时，把杯柄转到正对自己的位置。", "这件事，你亲眼见过吗？", "他给村里的小路画过一张地图。通往山顶的那条路，他故意少画了最后一段，想让人自己发现那片星空。"],
  琳赛: ["酸樱桃、骑马和迎面吹来的风", "绕着弯子道歉", "一有主意，就把马尾重新扎紧。", "我先说我的，错了我认。", "赛马那天她第一个出发，最后一个到。半路上她遇见一只怎么也不肯过桥的小羊，索性抱着它走了回来。"],
  休伊: ["修钟表、肉桂卷、猜谜", "钟声慢半拍", "听见前后矛盾的说法，会捻两下胡子。", "等会儿，你刚才可不是这么说的。", "全村的钟都是他修的。只有面包铺的钟总快五分钟，因为他想第一个吃到热肉桂卷。"],
  卢克: ["烤土豆、劈柴和老民谣", "湿袜子", "讲一件事之前，总要先想起那天的天气。", "慢一点，咱们从头捋。", "每年初雪，他都会在门口多放一捆干柴。邻居们知道那是给晚归的人留的，从来没人特意道谢。"],
  温蒂: ["晒过太阳的床单、薄荷茶", "冷掉的争吵和冷掉的汤", "给人倒茶时，会把杯子推到对方惯用手那边。", "我听懂啦，不过我有一点不同意。", "她家窗台上有十二只不同花纹的杯子。哪怕隔了整整一个冬天，她也记得你上次用的是哪只。"],
  乔伊: ["折纸、石子打水漂、青苹果", "开了半天会还没动手", "想到办法就随手抓张纸画给人看。", "不如试一下，马上就知道了。", "他折了一百只纸船，想知道溪水流到哪儿。第二天，磨坊主拎着满满一筐船来敲他的门。"],
  杰西: ["溪边散步、手编绳结", "被催着立刻选边", "别人争得越凶，她说话越轻。", "还有谁没说？我想听听。", "集市上两家摊主为树荫吵了一夏天。她搬来一张长凳，两家人从此坐在一起剥豆子。"],
  苏珊: ["伯爵茶、旧首饰和侦探小说", "翻书直接看结局", "发现疑点时会轻轻碰一下耳坠。", "有意思。你怎么偏偏漏了这一句？", "她替邻居找回过一枚失踪的戒指。线索是窗外的喜鹊，那天它难得没来偷她的银茶匙。"],
  盖文: ["装订书册、冬夜壁炉", "没有日期的信", "记事总留一行空白，方便日后补上另一种说法。", "先后顺序颠倒了，故事就变了。", "他保管着村里几十年的节庆记录。翻到女儿出生那页，整整一天只写了四个字，天气很好。"],
  崔西: ["雷雨、柠檬糖、没走过的小路", "一句「向来如此」", "遇到死胡同，喜欢把手里的地图倒过来看。", "要是我们一开始就猜反了呢？", "她把废弃的风车改成了露天剧场。首演那晚下了暴雨，观众挤进磨坊，反而成了全村最难忘的一场戏。"],
  艾伦: ["棋谱、黑莓果酱和清晨的安静", "掷硬币做决定", "思考时会把桌上的面包屑排成一列。", "先把不可能的划掉。", "村里没人下棋赢过他，除了贝拉。她每次都带着刚烤好的面包，他总说那香味会干扰计算。"],
  贝拉: ["烤面包、听旅人讲故事", "有人空着肚子回家", "听到有趣的事，会不知不觉揉起围裙角。", "别着急，我还在听呢。", "她把每位旅人教给她的食谱抄在账本背面。如今食谱比账目厚了三倍，倒是从来没算错过钱。"],
};

export const originalCast: Character[] = CAST.map(person => {
  const [likes, dislikes, habit, quote, story] = stories[person.name];
  return { ...person, voice:voiceDefaults[person.id], soul: initialSoul(person.id), portrait: person.name, likes, dislikes, habit, quote, story };
});

export class CharacterBook {
  private file: string;
  private portraits: string;
  private book: CastBook;
  constructor(private dir: string) {
    this.file = join(dir, ".characters");
    this.portraits = join(dir, "portraits");
    this.book = existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8"))
      : { people: originalCast, revision: 0 };
    // Built-in profiles inherit their original personality when left blank.
    this.book.people = this.book.people.map(p => ({ ...p, voice:p.voice ?? voiceDefaults[p.id] ?? "", soul: p.soul?.trim() ? p.soul : initialSoul(p.id) }));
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
