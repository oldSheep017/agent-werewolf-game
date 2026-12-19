import { setTimeout as sleep } from "node:timers/promises";
import {collectPcm} from "./pcm";
const voiceOptions = [
  ["Cherry","芊悦 · 明亮亲切"], ["Serena","苏瑶 · 温柔舒缓"],
  ["Maia","四月 · 知性柔和"], ["Katerina","卡捷琳娜 · 成熟"],
  ["Vivian","十三 · 俏皮直率"], ["Chelsie","千雪 · 动漫少女"],
  ["Moon","月白 · 率性清朗"], ["Ethan","晨煦 · 阳光青年"],
  ["Ryan","甜茶 · 戏剧张力"], ["Kai","凯 · 舒缓男声"],
  ["Andre","安德雷 · 磁性沉稳"],
  ["Vincent","田叔 · 沙哑低沉"], ["Arthur","徐大爷 · 质朴老者"],
  ["Eldric Sage","沧明子 · 沉稳睿智"], ["Neil","阿闻 · 正式旁白"],
].map(([value,label])=>({value,label}));
const model = "qwen3-tts-flash";
const endpoint = "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
const limit = 24 * 1024 * 1024;

async function synthesize(text:string, voice:string, key:string, request:typeof fetch, publish?:(pcm:Buffer)=>void) {
  const signal = AbortSignal.timeout(90000);
  const submit = () => request(endpoint, {
    method:"POST", redirect:"error", signal,
    headers:{...(publish && {"X-DashScope-SSE":"enable"}),Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({model,input:{text,voice,language_type:"Chinese"}}),
  });
  let response = await submit();
  // A lost response may already have been billed. Only repeat an explicitly
  // rejected request with a short, server-supplied retry interval.
  const after = response.headers.get("retry-after")?.trim();
  if ([429,503].includes(response.status) && after && /^[012]$/.test(after)) {
    await response.body?.cancel().catch(()=>{});
    await sleep(Math.max(250, Number(after)*1000), undefined, {signal});
    response = await submit();
  }
  if (response.status === 401 || response.status === 403)
    throw new Error("百炼鉴权失败，请检查北京地域的 DASHSCOPE_API_KEY 和模型权限。");
  if (response.status === 429) throw new Error("百炼请求过快或额度不足，请稍后再试。");
  if (!response.ok) throw new Error("百炼配音失败（HTTP "+response.status+"），请检查文本、余额与模型权限。");
  if(publish && response.headers.get("content-type")?.includes("text/event-stream")) return collectPcm(response,publish,limit);
  const result = await response.json();
  const source = result?.output?.audio?.url;
  if (typeof source !== "string") throw new Error("百炼未返回音频，请检查台词与音色。");
  const url = new URL(source);
  if (!["http:","https:"].includes(url.protocol) || url.username || url.password || url.port ||
      !/^dashscope-result-[a-z0-9-]+\.oss-cn-beijing\.aliyuncs\.com$/.test(url.hostname))
    throw new Error("百炼音频来源不符合预期。");
  url.protocol="https:";
  // Retrying the signed GET never submits a second synthesis job.
  for (let attempt=0;;attempt++) {
    try {
      return await download(url, signal, request);
    } catch (e) {
      if (attempt || signal.aborted || !(e instanceof TypeError || e instanceof TemporaryDownloadError)) throw e;
      await sleep(300, undefined, {signal});
    }
  }
}

class TemporaryDownloadError extends Error {}

async function download(url:URL, signal:AbortSignal, request:typeof fetch) {
  const audio = await request(url, {redirect:"error", signal});
  if ([408,500,502,503,504].includes(audio.status)) {
    await audio.body?.cancel().catch(()=>{});
    throw new TemporaryDownloadError("百炼音频下载暂时不可用。");
  }
  if (!audio.ok || !audio.body) throw new Error("无法下载百炼生成的音频，请稍后重试。");
  const chunks:Buffer[]=[];
  let total=0;
  const reader=audio.body.getReader();
  while (true) {
    const {done,value}=await reader.read();
    if (done) break;
    total+=value.length;
    if(total>limit) { await reader.cancel(); throw new Error("音频过长，请缩短台词。"); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export const bailian = {
  id:"bailian", label:"阿里云百炼", model, options:voiceOptions,
  defaults:{
    p1:"Moon", p2:"Vivian", p3:"Arthur", p4:"Andre", p5:"Cherry", p6:"Ryan",
    p7:"Maia", p8:"Katerina", p9:"Eldric Sage", p10:"Chelsie", p11:"Ethan", p12:"Serena",
    narrator:"Neil",
  },
  key:()=>process.env.DASHSCOPE_API_KEY?.trim(),
  synthesize,
};
