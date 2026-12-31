import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {expressionAt,type Affect,type Look} from "./performance";
import type {FaceLayout} from "./face-layout";
import {reaction,speakingFrame,type Mouth} from "./face-sprites";

type Props = {
  src:string; face:FaceLayout; flip:boolean; emotion?:Affect; text:string;
  live:boolean; animate:boolean; onError:()=>void; mouth?:Mouth; narrow?:boolean; lookOverride?:Look;
};

const cache=new Map<string,ReturnType<typeof loadSheet>>();
async function loadSheet(url:string){
  const image=new Image();
  image.src=url;
  await image.decode();
  return image;
}

function useSheet(url:string) {
  const [sheet,setSheet]=useState<{url:string;image:HTMLImageElement}>();
  useEffect(()=>{
    if(!url) return;
    let active=true;
    const request=cache.get(url)??loadSheet(url);
    cache.delete(url);
    cache.set(url,request);
    if(cache.size>12) cache.delete(cache.keys().next().value!);
    request.then(image=>{if(active)setSheet({url,image});},()=>{if(cache.get(url)===request) cache.delete(url);});
    return ()=>{active=false;};
  },[url]);
  return sheet?.url===url ? sheet.image : undefined;
}

const animalFaces = new Set(["sean", "lindsay", "jessie"]);
export function animalFaceState(look:Look, blinking:boolean, mouth:Mouth) {
  if (blinking) return "closed";
  if (mouth) return "speaking";
  return ({常态:"", 微笑:"happy", 得意:"happy", 怀疑:"suspicious", 愤怒:"angry",
    惊讶:"surprised", 紧张:"worried", 沮丧:"worried"} as const)[look];
}

export function AnimatedBust({src,face,flip,emotion,text,live,animate,onError,mouth,narrow,lookOverride}:Props) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [blink,setBlink]=useState(0);
  const [quiet,setQuiet]=useState(true);
  const look=lookOverride??expressionAt(text,emotion);
  const pose=reaction(look,0);
  const accent=reaction(look,emotion?.intensity??0);
  const crab=src.endsWith("/joey-idle-bust.webp");
  const slug=src.match(/\/([^/]+)-idle-bust\.webp$/)?.[1];
  const animal=!!slug && animalFaces.has(slug);
  const prefix=src.replace("-idle-bust.webp","-").replace("/cast/","/cast/faces/");
  const parts=useSheet(animate && !crab && !animal ? prefix+"parts.webp" : "");
  const expressions=useSheet(!crab && !animal && look!=="常态" ? prefix+"expressions.webp" : "");
  const effects=useSheet(!crab && !animal && accent.sheet==="effects" ? prefix+"effects.webp" : "");
  useEffect(()=>{
    if(!animate || !live || mouth!==undefined) return;
    setQuiet(false);
    const timeout=setTimeout(()=>setQuiet(true),175);
    return ()=>clearTimeout(timeout);
  },[live,text,animate,mouth]);
  useEffect(()=>{
    setBlink(0);
    if((!parts && !((crab || animal) && animate)) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer:number;
    function next(stage:number){
      setBlink([0,1,2,1][stage]);
      timer=window.setTimeout(()=>next((stage+1)%4),stage===0?2400+Math.random()*2900:stage===2?75:44);
    }
    next(0);
    return ()=>clearTimeout(timer);
  },[parts,crab,animal,animate]);
  const frame=animate && live ? mouth??(quiet?0:speakingFrame(text)) : 0;
  const animalState=animal ? animalFaceState(look,!!blink||!!narrow,frame) : "";
  const animalUrl=animalState ? `/cast/faces/${slug}-${animalState}.webp` : "";
  // Load the short-lived blink and speech poses ahead of time.
  useSheet(animal && animate ? `/cast/faces/${slug}-closed.webp` : "");
  useSheet(animal && animate ? `/cast/faces/${slug}-speaking.webp` : "");
  const animalImage=useSheet(animalUrl);
  useLayoutEffect(()=>{
    const ctx=canvas.current?.getContext("2d");
    if(!ctx) return;
    ctx.clearRect(0,0,512,face.height);
    if(animal) return;
    if(crab) {
      drawCrabFace(ctx,look,blink>0||!!narrow,frame);
      return;
    }
    function paint(image:HTMLImageElement|undefined,index:number,cols=4){
      if(image) ctx!.drawImage(image,index%cols*512,Math.floor(index/cols)*face.height,
        512,face.height,0,0,512,face.height);
    }
    if(!parts || !(blink || narrow)) paint(expressions,pose.index);
    if(blink || narrow) paint(parts,blink===2?7:6);
    if(frame) paint(parts,frame);
    paint(effects,accent.index,2);
  },[expressions,parts,effects,face,frame,blink,narrow,pose.index,accent.index,crab,animal,look]);
  return <span className="cel-bust" data-look={look} data-motion={animate?"full":"still"}
    style={{transform:flip?"scaleX(-1)":undefined}} aria-hidden="true">
    <span className="cel-body">
      <img src={animalImage ? animalUrl : src} alt="" draggable={false} onError={onError}/>
      <canvas ref={canvas} width={512} height={face.height} data-mouth={frame} data-blink={blink}/>
    </span>
  </span>;
}

// The crab has a different face from the retired three-mouse portrait.
// Paint only the changing eyes and mouth over the approved neutral illustration.
function drawCrabFace(ctx:CanvasRenderingContext2D,look:Look,closed:boolean,mouth:Mouth) {
  const ellipse=(x:number,y:number,rx:number,ry:number,color:string)=>{
    ctx.fillStyle=color; ctx.beginPath(); ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2); ctx.fill();
  };
  if(closed || look!=="常态") {
    for(const x of [245,333]) {
      ellipse(x,181,31,38,"#ff8038");
      if(closed || look==="微笑") {
        ctx.strokeStyle="#2b1b1b"; ctx.lineWidth=3; ctx.lineCap="round";
        ctx.beginPath(); ctx.moveTo(x-17,181); ctx.quadraticCurveTo(x,closed?195:169,x+17,181); ctx.stroke();
      } else {
        ellipse(x,184,25,29,"#271b1a"); ellipse(x,184,22,26,"#fff0df");
        const shift=look==="怀疑" ? 5 : 0;
        ellipse(x+shift,186,12,19,"#603018"); ellipse(x+shift,183,8,13,"#241914");
        ellipse(x+shift+3,176,4,5,"#fff8ed");
        if(look==="怀疑" || look==="愤怒" || look==="沮丧" || look==="紧张") {
          ctx.strokeStyle="#40221b"; ctx.lineWidth=4; ctx.lineCap="round";
          ctx.beginPath(); ctx.moveTo(x-18,look==="沮丧"?156:155); ctx.lineTo(x+18,look==="愤怒"?164:157); ctx.stroke();
        }
      }
    }
  }
  if(mouth || look==="惊讶" || look==="微笑") {
    ellipse(289,267,23,9,"#ffc57d");
    if(mouth || look==="惊讶") {
      ellipse(289,268,mouth===4?5:10,mouth===3?8:5,"#552b22");
      if(mouth>=2) ellipse(289,271,5,2,"#e58172");
    } else {
      ctx.strokeStyle="#38201c"; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(289,260,10,.2,Math.PI-.2); ctx.stroke();
    }
  }
}
