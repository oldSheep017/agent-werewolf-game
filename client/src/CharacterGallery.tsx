import { CharacterHistory } from "./CharacterHistory";
import { useEffect, useRef, useState } from "react";
import { characterFields, type CastBook, type Character, type CharacterField } from "../../shared/characters";
import { api } from "./api";
import { bustFor, portraitUrl } from "./portraits";

const blank: Character = {
  id: "", soul: "", portrait: "", color: "", name: "", tag: "", style: "", likes: "",
  dislikes: "", habit: "", quote: "", story: "",
};

async function preparePortrait(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 ** 2)
    throw new Error("请选择 10 MB 以内的 PNG、JPG 或 WebP 图片");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器无法处理这张图片");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", .92);
  } finally { bitmap.close(); }
}

export function CharacterGallery() {
  const [book, setBook] = useState<CastBook>();
  const [error, setError] = useState("");
  useEffect(() => {
    let ignore = false;
    api<CastBook>("characters").then(b => { if (!ignore) setBook(b); })
      .catch(e => { if (!ignore) setError(e.message); });
    return () => { ignore = true; };
  }, []);
  return book ? <CharacterPages initial={book} /> : <p role="status">{error || "正在翻开人物志…"}</p>;
}

export function CharacterPages({ initial }: { initial: CastBook }) {
  const top = useRef<HTMLElement>(null);
  const [book, setBook] = useState(initial);
  const [selected, setSelected] = useState(initial.people[0].id);
  const [page, setPage] = useState("人物资料");
  const [draft, setDraft] = useState<Character>();
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reset, setReset] = useState(false);
  const current = book.people.find(p => p.id === selected)!;
  const person = draft ?? current;
  const bust = bustFor(person.portrait);
  const [failedPortrait, setFailedPortrait] = useState<string>();
  const portrait = image || bust.url;
  function edit(value?: Character) {
    top.current?.scrollIntoView({ block: "start" });
    setPage("人物资料");
    setDraft(value); setImage(""); setNotice(""); setError(""); setReset(false);
  }
  async function save() {
    if (busy || !draft) return;
    setBusy(true);
    try {
      const result = await api<CastBook & { savedId: string }>("characters",
        { ...draft, image, reset, revision: book.revision });
      setBook(result); setSelected(result.savedId); edit();
      setNotice(reset ? "已恢复初始设定" : "已保存，下局起参与随机入席");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function upload(file: File) {
    setBusy(true); setError("");
    try { setImage(await preparePortrait(file)); }
    catch { setError("无法读取立绘，请选用 10 MB 以内的 PNG、JPG 或 WebP。"); }
    finally { setBusy(false); }
  }
  return <section className="cast-book" ref={top}>
    <header>
      <h2>{draft ? draft.id ? "编辑人物" : "新增人物" : "人物志"}</h2>
      <small>{book.people.length} 位常驻人物</small>
      {!draft && <button className="cast-new" onClick={() => edit(blank)}>＋ 新增人物</button>}
    </header>
    <div className="cast-spread">
      <div className="cast-landscape">
        {portrait && portrait !== failedPortrait ? <img key={portrait} onError={() => setFailedPortrait(portrait)} src={portrait} alt={(person.name || "新人物") + "立绘"}
          className={bust.flip && !image ? "cast-flip" : undefined} />
          : <span>{person.name.slice(0, 1) || "✦"}</span>}
        {!draft && person.quote && <blockquote>「{person.quote}」</blockquote>}
      </div>
      {draft ? <form className="cast-editor" onSubmit={e => { e.preventDefault(); void save(); }}>
        <fieldset disabled={busy}>
          {(Object.keys(characterFields) as CharacterField[]).map(key => {
            const [label, max] = characterFields[key];
            const required = key === "name" || key === "style";
            const props = { value: draft[key], maxLength: max, required,
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                setDraft({ ...draft, [key]: e.target.value }); setReset(false);
              } };
            return <label key={key}>{label}{required && " *"}
              {key === "soul" ? <textarea rows={7} placeholder={/^p\d+$/.test(draft.id) ? "留空保存后恢复此人物的默认对局人格" : "他最在意什么？受质疑时怎么说？什么会让他改票？"} {...props} />
                : key === "story" || key === "style" ? <textarea rows={key === "story" ? 3 : 2} {...props} /> : <input {...props} />}
            </label>;
          })}
          <label>立绘 · 可选，推荐透明背景半身像
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
              const file = e.target.files?.[0];
              if (file) { setReset(false); void upload(file); }
            }} />
          </label>
          <p>真实模型会收到本席的性格、对局人格和发言用的口头禅。喜好和小故事只在这里展示。新人物未上传立绘时，局内显示模型图标。</p>
          {error && <p role="alert">{error}</p>}
          {reset && <p>将恢复此人物的原名、立绘和全部初始设定。</p>}
          <div className="cast-actions">
            {/^p\d+$/.test(draft.id) && <button type="button" onClick={() => setReset(!reset)}>{reset ? "撤销恢复" : "恢复初始"}</button>}
            <button type="button" onClick={() => edit()}>取消</button>
            <button className="cast-save" type="submit" formNoValidate={reset}>{reset ? "确认恢复" : "保存"}</button>
          </div>
        </fieldset>
      </form> : <article className="cast-bio">
        <div className="cast-name"><h3>{person.name}</h3><button onClick={() => edit(person)}>编辑档案</button></div>
        <div className="cast-pages" role="group" aria-label="人物档案栏目">
          {["人物资料", "人际关系", "记忆手札"].map(label =>
            <button key={label} aria-pressed={page === label} onClick={() => setPage(label)}>{label}</button>)}
        </div>
        {page === "人物资料" ? <>
        <strong>{person.tag || "新来的村民"}</strong>
        <p aria-label="性格与发言习惯">{person.style}</p>
        <dl>{(["likes", "dislikes", "habit"] as const).map(k => person[k] &&
          <div key={k}><dt>{characterFields[k][0]}</dt><dd>{person[k]}</dd></div>)}</dl>
        {person.story && <aside><h4>村里的小故事</h4><p>{person.story}</p></aside>}
        <details className="cast-soul" key={person.id}>
          <summary>对局人格</summary>
          <p>{person.soul || "沿用性格与发言习惯。可在编辑档案中补充对局人格。"}</p>
        </details>
        </> : <CharacterHistory key={person.id} id={person.id} people={book.people} journal={page === "记忆手札"} />}
        {notice && <small role="status">{notice}</small>}
      </article>}
    </div>
    {!draft && <nav aria-label="选择人物">{book.people.map(p => {
      const icon = portraitUrl(p.portrait);
      return <button key={p.id} aria-pressed={selected === p.id} onClick={() => { setSelected(p.id); setNotice(""); top.current?.scrollIntoView({ block: "start" }); }}>
        {icon ? <img src={icon} alt="" /> : <i>{p.name.slice(0,1)}</i>}<span>{p.name}</span>
      </button>;
    })}</nav>}
  </section>;
}
