import { voiceRate, speechUrl, type VoiceCatalog } from "../../shared/voices";
import { StageSelect } from "./StageSelect";
import { CharacterHistory } from "./CharacterHistory";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { characterFields, type CastBook, type Character, type CharacterField } from "../../shared/characters";
import { api } from "./api";
import {AnimatedBust} from "./AnimatedBust";
import {layouts,type FaceLayout} from "./face-layout";
import {auditionFrame,auditionLook} from "./audition";
import { bustFor, portraits, portraitUrl } from "./portraits";

const blank: Character = {
  id: "", voice:"", soul: "", portrait: "", color: "", name: "", tag: "", style: "", likes: "",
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

type Preview = {id:string; text:string; player:HTMLAudioElement; samples?:Float32Array; finished:boolean};

function AuditionPortrait({preview,src,face,flip,onError}:{
  preview:Preview;src:string;face:FaceLayout;flip:boolean;onError:()=>void;
}){
  const {player,text,samples,finished}=preview;
  const [frame,setFrame]=useState(()=>auditionFrame(text,0,0));
  useLayoutEffect(()=>{
    if(finished) return;
    function tick(){
      const next=auditionFrame(text,player.currentTime,player.paused || player.ended ? 0 : player.duration,samples);
      setFrame(old=>old.mouth===next.mouth && old.narrow===next.narrow ? old : next);
    }
    tick();
    const timer=window.setInterval(tick,60);
    return ()=>window.clearInterval(timer);
  },[player,text,samples,finished]);
  return <AnimatedBust src={src} face={face} flip={flip} onError={onError}
    text="" animate live={!finished} mouth={frame.mouth} narrow={!finished && frame.narrow}
    lookOverride={auditionLook(text)}/>;
}

function VoiceSample({person,catalog,onPreview,animated}:{
  person:Character; catalog:VoiceCatalog;onPreview:(value:Preview|null)=>void;animated:boolean;
}) {
  const audio=useRef<HTMLAudioElement>(null);
  const [status,setStatus]=useState<"idle"|"loading"|"playing">("idle");
  const [error,setError]=useState("");
  const job=useRef<AbortController|null>(null);
  const selected=catalog.options.find(o=>o.value===catalog.bindings[person.id]);
  useLayoutEffect(()=>()=>{job.current?.abort();},[]);
  if(!selected) return <small>可在编辑档案中选择对应音色。</small>;
  async function audition() {
    if(status==="loading") return;
    job.current?.abort();
    if(status==="playing") {setStatus("idle");return;}
    const player=audio.current;
    if(!player) return;
    setError("");setStatus("loading");
    const controller=new AbortController();
    const {signal}=controller;
    job.current=controller;
    const text=person.quote||"大家好，我是"+person.name+"。";
    let url:string|undefined;
    let hold:number|undefined;
    let samples:Float32Array|undefined;
    const fail=(message:string)=>{
      if(signal.aborted) return;
      controller.abort();
      setStatus("idle");setError(message);
    };
    signal.addEventListener("abort",()=>{
      window.clearTimeout(hold);
      player.onended=player.onerror=player.onplaying=null;
      player.pause();
      player.removeAttribute("src");
      player.load();
      if(url) URL.revokeObjectURL(url);
      onPreview(null);
    },{once:true});
    try {
      const r=await fetch("/api/studio-tts",{method:"POST",headers:{"Content-Type":"application/json","X-Theatre-TTS":"1"},
        body:JSON.stringify({personaId:person.id,revision:catalog.revision,text}),signal});
      const result=await r.json();
      if(!r.ok) throw new Error(result.error||"配音失败");
      if(signal.aborted) return;
      const source=speechUrl(result.id);
      // Decode the same WAV once for metering without routing playback through Web Audio.
      if(animated && typeof OfflineAudioContext!=="undefined"){
        const wav=await fetch(source,{signal});
        if(!wav.ok) throw new Error("无法读取试听音频");
        const blob=await wav.blob();
        if(signal.aborted) return;
        url=URL.createObjectURL(blob);
        try{
          const buffer=await new OfflineAudioContext(1,1,24000).decodeAudioData(await blob.arrayBuffer());
          samples=buffer.getChannelData(0);
        }catch{ /* Native playback can still use the text timing fallback. */ }
      }
      if(signal.aborted) return;
      player.onplaying=()=>{
        setStatus("playing");
        if(animated) onPreview({id:person.id,text,player,samples,finished:false});
      };
      player.onended=()=>{
        setStatus("idle");
        if(!animated){controller.abort();return;}
        onPreview({id:person.id,text,player,finished:true});
        hold=window.setTimeout(()=>controller.abort(),1100);
      };
      player.onerror=()=>fail("试听音频播放失败");
      player.src=url??source;
      player.preservesPitch=true;
      player.playbackRate=voiceRate(person.id,text,result.seconds);
      await player.play();
    }catch(e){fail((e as Error).message);}
  }
  return <div className="cast-voice">
    <audio ref={audio}/>
    <button type="button" disabled={status==="loading"} onClick={()=>void audition()}>
      {status==="loading"?"正在合成…":status==="playing"?"停止试听":"试听声音"}
    </button>
    <small>{error||selected.label+" · 自动语速 · 首次合成按量计费"}</small>
  </div>;
}

export function CharacterPages({ initial }: { initial: CastBook }) {
  const top = useRef<HTMLElement>(null);
  const [book, setBook] = useState(initial);
  const [catalog,setCatalog]=useState<VoiceCatalog>();
  const [choice,setChoice]=useState("");
  useEffect(()=>{
    let disposed=false;
    void api<VoiceCatalog>("studio-tts").then(c=>{if(!disposed)setCatalog(c);}).catch(()=>{});
    return ()=>{disposed=true;};
  },[book.revision]);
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
  const [preview,setPreview]=useState<Preview|null>(null);
  const face=layouts[portraits.get(person.portrait)??""];
  const animated=!!face && !draft && !!portrait && portrait!==failedPortrait;
  const active=animated && page==="人物资料" && preview?.id===person.id ? preview : null;
  function edit(value?: Character) {
    top.current?.scrollIntoView({ block: "start" });
    setPage("人物资料");
    setChoice("");setDraft(value); setImage(""); setNotice(""); setError(""); setReset(false);
  }
  async function save() {
    if (busy || !draft) return;
    setBusy(true);
    try {
      const result = await api<CastBook & { savedId: string }>("characters",
        { ...draft, image, reset, voiceChoice:choice,voiceProvider:catalog?.provider,revision: book.revision });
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
        {active && portrait ? <AuditionPortrait preview={active} src={portrait} face={face} flip={bust.flip}
          onError={()=>setFailedPortrait(portrait)}/> : portrait && portrait !== failedPortrait ? <img key={portrait} onError={() => setFailedPortrait(portrait)} src={portrait} alt={(person.name || "新人物") + "立绘"}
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
          {catalog && <div>
            <span>{catalog.label} · 对应音色</span>
            <StageSelect label="对应音色" value={choice||catalog.bindings[draft.id]||""}
              options={choice||catalog.bindings[draft.id]?catalog.options:[{value:"",label:"尚未选定"},...catalog.options]}
              onChange={id=>{setChoice(id);setReset(false);}}/>
            <p>声音设定随人物保存。平台音色用于现场发言和视频配音，切换平台后可另选。</p>
          </div>}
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
        {page === "人物资料" ? <Fragment key={person.id}>
        <strong>{person.tag || "新来的村民"}</strong>
        <p aria-label="性格与发言习惯">{person.style}</p>
        <dl>{(["likes", "dislikes", "habit", "voice"] as const).map(k => person[k] &&
          <div key={k}><dt>{characterFields[k][0]}</dt><dd>{person[k]}</dd></div>)}</dl>
        {catalog && catalog.revision===book.revision && <VoiceSample person={person} catalog={catalog} onPreview={setPreview} animated={animated}/>}
        {person.story && <aside><h4>村里的小故事</h4><p>{person.story}</p></aside>}
        <details className="cast-soul">
          <summary>对局人格</summary>
          <p>{person.soul || "沿用性格与发言习惯。可在编辑档案中补充对局人格。"}</p>
        </details>
        </Fragment> : <CharacterHistory key={person.id} id={person.id} people={book.people} journal={page === "记忆手札"} />}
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
