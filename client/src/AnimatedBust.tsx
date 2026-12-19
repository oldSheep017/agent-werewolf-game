import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {expressionAt,type Affect,type Look} from "./performance";
import type {FaceLayout} from "./face-layout";
import {measureParts,paintParts,reaction,speakingFrame,type Mouth} from "./face-sprites";

type Props = {
  src:string; face:FaceLayout; flip:boolean; emotion?:Affect; text:string;
  live:boolean; animate:boolean; onError:()=>void; mouth?:Mouth; narrow?:boolean; lookOverride?:Look;
};

const cache=new Map<string,ReturnType<typeof loadSheet>>();
async function loadSheet(url:string){
  const image=new Image();
  image.src=url;
  await image.decode();
  return {image,parts:url.endsWith("-parts.webp")?measureParts(image):null,url};
}

export function AnimatedBust({src,face,flip,emotion,text,live,animate,onError,mouth,narrow,lookOverride}:Props) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [sheet,setSheet]=useState<Awaited<ReturnType<typeof loadSheet>>>();
  const [blink,setBlink]=useState(0);
  const [quiet,setQuiet]=useState(true);
  const look=lookOverride??expressionAt(text,emotion);
  const pose=(!animate || (!live && !text)) && look!=="常态" ? reaction(look,emotion?.intensity??0) : null;
  const slug=src.split("/").pop()?.replace("-idle-bust.webp","");
  const url=pose || animate ? "/cast/faces/"+slug+"-"+(pose?.sheet??"parts")+".webp" : "";
  const ready=sheet?.url===url;
  useEffect(()=>{
    if(!url) return;
    let active=true;
    const request=cache.get(url)??loadSheet(url);
    cache.delete(url);
    cache.set(url,request);
    // Bound decoded textures across long sessions. Mounted portraits hold their own sheet.
    if(cache.size>8) cache.delete(cache.keys().next().value!);
    request.then(value=>{if(active)setSheet(value);},()=>{if(cache.get(url)===request) cache.delete(url);});
    return ()=>{active=false;};
  },[url]);
  useEffect(()=>{
    if(!animate || !live || mouth!==undefined) return;
    setQuiet(false);
    const timeout=setTimeout(()=>setQuiet(true),175);
    return ()=>clearTimeout(timeout);
  },[live,text,animate,mouth]);
  useEffect(()=>{
    setBlink(0);
    if(!ready || !sheet.parts || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer:number;
    function next(stage:number){
      setBlink([0,1,2,1][stage]);
      timer=window.setTimeout(()=>next((stage+1)%4),stage===0?2400+Math.random()*2900:stage===2?75:44);
    }
    next(0);
    return ()=>clearTimeout(timer);
  },[sheet,ready]);
  const frame=animate && live ? mouth??(quiet?0:speakingFrame(text)) : 0;
  const index=pose?.index,cols=pose?.cols;
  useLayoutEffect(()=>{
    const ctx=canvas.current?.getContext("2d");
    if(!ctx) return;
    ctx.clearRect(0,0,1256,face.height*2);
    if(!ready) return;
    const {image,parts}=sheet;
    if(index!==undefined && cols){
      const w=image.naturalWidth/cols,h=image.naturalHeight/2;
      const size=face.height*2;
      ctx.drawImage(image,index%cols*w,Math.floor(index/cols)*h,w,h,628-size/2,0,size,size);
    }else if(parts){
      ctx.save();ctx.scale(2,2);
      paintParts(ctx,image,parts,face,frame,blink || (narrow ? 1 : 0));
      ctx.restore();
    }
  },[ready,sheet,face,frame,blink,narrow,index,cols]);
  return <span className="cel-bust" data-look={look} data-motion={animate?"full":"still"}
    style={{transform:flip?"scaleX(-1)":undefined}} aria-hidden="true">
    <span className="cel-body">
      <img src={src} alt="" draggable={false} onError={onError} style={{visibility:ready&&pose?"hidden":undefined}}/>
      <canvas ref={canvas} width={1256} height={face.height*2} data-mouth={frame} data-blink={blink}/>
    </span>
  </span>;
}
