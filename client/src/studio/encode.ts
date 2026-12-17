import { AppendOnlyStreamTarget, AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat,
  Output, WebMOutputFormat, canEncodeAudio, canEncodeVideo } from "mediabunny";
import { dimensions, paint, type loadArt } from "./film";
import { songUrl, type Draft, type Sheet } from "./timeline";

import { createMixer, sampleRate } from "./mix";

const fps=24;
async function loadMusic(draft:Draft,signal:AbortSignal) {
  if(!draft.volume || draft.music==="none") return;
  const response=await fetch(songUrl(draft.music),{signal});
  if(!response.ok) throw new Error("配乐读取失败，请重试或改为无配乐。");
  return new OfflineAudioContext(2,1,sampleRate).decodeAudioData(await response.arrayBuffer());
}

export async function encode(art:Awaited<ReturnType<typeof loadArt>>,sheet:Sheet,draft:Draft,
  signal:AbortSignal,progress:(percent:number)=>void) {
  const [width,height]=dimensions(draft);
  const bitrate=Math.round(width*height*3);
  const avc=await canEncodeVideo("avc",{width,height,bitrate});
  if(!avc && !await canEncodeVideo("vp9",{width,height,bitrate}))
    throw new Error("此浏览器无法编码所选尺寸，请降低分辨率，或在本机最新版 Chrome 中打开。");
  const music=await loadMusic(draft,signal);
  const sound=!!music || sheet.cues.some(c=>c.take);
  const audioCodec=avc?"aac":"opus";
  if(sound && !await canEncodeAudio(audioCodec,{numberOfChannels:2,sampleRate,bitrate:128000})){
    if(!avc) throw new Error("浏览器不支持音频编码，请换用支持音频编码的浏览器。");
    (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  }
  signal.throwIfAborted();
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const video=new CanvasSource(canvas,{codec:avc?"avc":"vp9",bitrate,keyFrameInterval:2});
  const mix=sound?createMixer(sheet,music,draft.volume,signal):null;
  const audio=sound?new AudioBufferSource({codec:audioCodec,bitrate:128000}):null;
  // For long takes, let the browser spool immutable fragments to disk as it sees fit.
  const fragmented=sheet.duration*bitrate/8>180_000_000;
  const chunks:Blob[]=[];
  const target=fragmented?new AppendOnlyStreamTarget(new WritableStream<Uint8Array>({
    write(bytes){chunks.push(new Blob([bytes.slice()]));},
  })):new BufferTarget();
  const output=new Output({target,format:avc
    ? new Mp4OutputFormat({fastStart:fragmented?"fragmented":"in-memory"})
    : new WebMOutputFormat({appendOnly:fragmented})});
  output.addVideoTrack(video,{frameRate:fps});
  if(audio) output.addAudioTrack(audio);
  try{
    await output.start();
    const frames=Math.ceil(sheet.duration*fps);
    for(let i=0;i<frames;i++){
      signal.throwIfAborted();
      if(i%fps===0 && mix && audio) await audio.add(await mix(i/fps));
      paint(canvas,art,sheet,draft,i/fps);
      await video.add(i/fps,1/fps);
      if(i%6===0) {
        progress(Math.floor(i/frames*100));
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    signal.throwIfAborted();
    await output.finalize();
    signal.throwIfAborted();
    const ext=avc?"mp4":"webm";
    const blob=new Blob(target instanceof BufferTarget ? [target.buffer!] : chunks,{type:"video/"+ext});
    return {blob,ext};
  } catch(e) {
    if(output.state==="started") await output.cancel().catch(()=>{});
    throw e;
  } finally {canvas.width=canvas.height=1;}
}
