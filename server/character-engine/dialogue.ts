import type { Packet } from "../engine";
import type { Mood } from "../../shared/emotion";
import { trustedSoul } from "../souls";

const delivery:Partial<Record<Mood,string>>={
  警觉:"听到含糊的词，抓住那个词问清楚。",
  恼火:"开头可以冲一点，立刻落到让你不服的那件事上。",
  委屈:"说清哪句话被人听岔了，别反复喊冤。",
  失落:"语气可以低下来，把还在意的事说完就停。",
  紧张:"可以顿一下，或把刚说得太满的话收窄一点。",
  释然:"松口气，点出什么让你想通了。",
  得意:"可以轻轻打趣一句，只调侃局内说法，别攻击人。",
  笃定:"说得干脆，讲完关键依据就收住。",
};

function normalize(text:string){
  return text.replace(/\d+\s*号(?:玩家)?/g,"某号").replace(/[\s\p{P}*]/gu,"");
}

// Compare public lines locally. Only fixed instructions and numeric event references
// reach the system prompt, never the players' original words.
export function dialogueBrief(p:Packet):string {
  const kind=p.task.type;
  if(kind==="wolfDiscuss"){
    const prior=p.memory.some(e=>e.type==="wolfDiscuss" && e.round===p.round && e.playerId!==p.player.id);
    return prior ? "私聊接话：先对队友刚提的办法表态，只补分工、风险或改法，别把整套计划从头念一遍。约定和刀口仍要明确。"
      : "私聊开场：像跟熟人商量，直接提办法，留一个最担心的风险给同伴接话。";
  }
  if(kind!=="speak" && kind!=="lastWords") return "";
  const lines=p.memory.filter(e=>e.type==="speech" && e.audience==="public" && e.playerId);
  const recent=lines.slice(-6);
  const own=lines.filter(e=>e.playerId===p.player.id).slice(-3);
  const current=lines.filter(e=>e.round===p.round && e.playerId!==p.player.id);
  const asked=current.slice().reverse().find(e=>p.coordination?.questions?.some(q=>
    q.eventId===e.id && q.to===p.player.id && q.nextSpeech===undefined));
  const last=current.at(-1);
  const cue=kind==="lastWords" ? "遗言只剩这一次。可以有不甘、认错或一句叮嘱，留下别人能查的细节，别再向人索要当场回复。"
    : asked ? `有人点名问你，回看 memory 中事件 ${asked.id}，先接住问题再讲自己的看法。若原文有删节，不要猜缺的部分。`
    : last ? `回看 memory 中事件 ${last.id}，有值得接的话就直接对那人说，挑一个词、一个推断或一处遗漏，补上自己的新判断。没分歧别硬抬杠。`
    : "眼下没有可接的本轮公开发言。从已知的事或你想确认的问题开口，别假装有人刚表过态。";
  const hints=[
    "【桌边对白】"+cue,
    "让人从你在意什么、怎么追问听出性格。长短句交替，偶尔停顿、改口或打趣，合适才用。用标点传达语气，别写动作、音效或括号旁白。说到点上就停，不必逐人点评或在末尾总结。",
  ];
  const seen=new Set<string>();
  const repeated=[...new Set([...recent,...own])].some(e=>{
    const s=normalize(e.text);
    if(s.length<6) return false;
    const edges=["开"+s.slice(0,6),"收"+s.slice(-6)];
    const hit=edges.some(edge=>seen.has(edge));
    edges.forEach(edge=>seen.add(edge));
    return hit;
  });
  if(repeated) hints.push("桌上已有雷同的开头或收尾，换个切入点，别只替换人名和座号。身份、查验和明确票口仍要说准。");
  if(own.length) hints.push("对照自己上次的发言，立场没变就讲新增的理由或仍卡住的细节，有变化就说哪件事让你改了主意。");
  const quote=normalize(p.player.quote??"");
  if(quote && own.some(e=>normalize(e.text).includes(quote))) hints.push("最近已经说过自己的口头禅，这次略过。");
  if(p.emotion && p.emotion.intensity>=35 && delivery[p.emotion.mood]) hints.push(delivery[p.emotion.mood]!);
  return hints.join("");
}

// Offline demonstrations have no language model. Keep the same target and vary
// the way each original character probes it. Custom personalities use their style.
export function demoProbe(p:Packet,who:string){
  const version=p.player.soulVersion;
  const persona=version && trustedSoul(version) ? version.split("-")[0] : "";
  const probes:Record<string,string[]>={
    sean:[`${who}，你最拿得准的是哪件事？猜的先放一边。`,`我对${who}还有个问号。你亲眼能确认的，到哪一步？`],
    lindsay:[`我就盯${who}。你敢不敢先说，今天最想出谁？`,`${who}，给句痛快话。你最不信谁，为什么？`],
    hugh:[`${who}，借我听句实话。要是只能保一个人，你保谁呀？`,`我倒想听听${who}的。哪句话让你心里咯噔了一下？`],
    luke:[`${who}，咱按顺序来。你起先怀疑谁，现在呢？`,`我想听${who}说件实在的。哪一票你最看不懂？还没投就说你会怎么投。`],
    wendy:[`${who}，我先听你的。你最信的那个人，有哪一点让你放心？`,`我还不想冤枉${who}。你说说，谁最值得再听一轮？`],
    joey:[`${who}，打个赌？你猜谁最后会改票？说个理由，待会儿好对。`,`要是下一票就定输赢，${who}，你会挑谁？`],
    jessie:[`我想听${who}讲讲，谁的话你只信了一半？剩下那半呢？`,`${who}，先别急着选边。你觉得大家最容易在哪儿听岔？`],
    susan:[`${who}，我好奇一件事。谁最不希望别人继续问下去？`,`我等${who}补个细节。你最想核实哪句话？`],
    gavin:[`${who}，你先想想，打从天亮到现在，你对谁的看法变得最多？`,`我在等${who}开口。你最早起疑，是什么时候？`],
    tracy:[`要是咱们一开始就想反了呢？${who}，你最想重新看谁？`,`${who}，换你当狼，你最怕谁接着问？为什么呀？`],
    allen:[`${who}，挑个你最怀疑的人。要说他是好人，哪儿最难解释？`,`我想听${who}排掉一个人。谁最不像狼，凭哪一点？`],
    bella:[`慢慢来，${who}。你心里最没底的是哪件事？`,`我想再听听${who}。你觉得谁被误会了？说说看。`],
  };
  const choices=probes[persona]??(/温和|耐心/.test(p.player.style)?probes.bella:
    /直接|积极/.test(p.player.style)?probes.lindsay:probes.sean);
  const previous=p.memory.filter(e=>e.audience==="public" && e.playerId===p.player.id && e.type==="speech").at(-1);
  return choices.find(line=>normalize(line)!==normalize(previous?.text??""))??choices[0];
}

export function demoAnswer(question:string,from:string,who:string){
  if(/信谁|最信任|最放心|保谁|保一个/.test(question))
    return `${from}，你问我信谁？我还真不敢保人。尤其是${who}，我想听听他最信谁，再看他们俩说得对不对得上。`;
  if(/投谁|怎么投|票给谁|想出谁/.test(question))
    return `要我现在选？${from}，我偏向投${who}。不过他要是能把怀疑谁、为什么怀疑讲明白，我还会再想想。`;
  return `${from}，我心里打问号的是${who}。说他一定是狼？那我不敢。得看看他最后那票跟嘴上说的一不一样。`;
}
