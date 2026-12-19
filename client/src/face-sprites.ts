import type { FaceLayout } from "./face-layout";
import { lipAt, type Look } from "./performance";

export type Mouth = 0|1|2|3|4|5;
export function speakingFrame(text:string, level?:number):Mouth {
  if (level !== undefined && level < .009) return 0;
  const lip=lipAt(text);
  if (level === undefined && lip==="rest") return 0;
  if (level !== undefined && level < .03) return 1;
  if (lip==="round") return 4;
  if (/[一你的是里以自己]/u.test(text.at(-1)??"")) return 5;
  if (level !== undefined) return level>.095 ? 3 : 2;
  return lip==="wide" ? 3 : text.length%2 ? 1 : 2;
}

const frames:Record<Look,number>={常态:0,微笑:1,得意:2,怀疑:3,愤怒:4,惊讶:5,紧张:6,沮丧:7};
const effects:Partial<Record<Look,number>>={紧张:0,微笑:1,沮丧:2,愤怒:3};
export function reaction(look:Look,intensity:number) {
  const effect = effects[look];
  return intensity>=75 && effect!==undefined
    ? {sheet:"effects",cols:2,index:effect}
    : {sheet:"expressions",cols:4,index:frames[look]};
}

type Rect=[number,number,number,number];
// Trim transparent gutters once per decoded sheet. Each blink cell contains two eyes.
export function measureParts(image:HTMLImageElement) {
  const c=document.createElement("canvas");
  c.width=c.height=630;
  const ctx=c.getContext("2d")!;
  ctx.drawImage(image,0,0,630,630);
  const data=ctx.getImageData(0,0,630,630).data;
  const ink=(x:number,y:number)=>data[4*(y*630+x)+3]>100;
  function trim(left:number,right:number,top:number):Rect {
    let x0=right,x1=left,y0=top+210,y1=top;
    for(let y=top;y<top+210;y++) for(let x=left;x<right;x++) if(ink(x,y)){
      x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
    }
    if(x0>=x1 || y0>=y1) throw Error("Empty facial sprite");
    const sx=image.naturalWidth/630,sy=image.naturalHeight/630;
    return [(x0-1)*sx,(y0-1)*sy,(x1-x0+3)*sx,(y1-y0+3)*sy];
  }
  const mouths=Array.from({length:6},(_,i)=>trim(i%3*210,i%3*210+210,i<3?0:210));
  const eyes=[210,420].map(left=>{
    let split=left+105,best=Infinity;
    for(let x=left+57;x<left+154;x++){
      let count=Math.abs(x-left-105)/200;
      for(let y=420;y<630;y++) if(ink(x,y)) count++;
      if(count<best){best=count;split=x;}
    }
    return [trim(left,split,420),trim(split,left+210,420)];
  });
  return {mouths,eyes};
}

export function paintParts(ctx:CanvasRenderingContext2D,image:HTMLImageElement,
  parts:ReturnType<typeof measureParts>,face:FaceLayout,mouth:Mouth,blink:number) {
  // Feather the original ink under replacement cels only. Rest uses untouched artwork.
  function cover(x:number,y:number,w:number,h:number,angle:number){
    ctx.save();
    ctx.translate(x,y);ctx.rotate(angle*Math.PI/180);ctx.scale(w,h);
    const g=ctx.createRadialGradient(0,0,.8,0,0,1);
    g.addColorStop(0,face.skin);g.addColorStop(1,face.skin+"00");
    ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();
  }
  if(mouth){
    const [x,y,w,a]=face.mouth;
    const width=w*(mouth===4 ? .92 : mouth===3 ? 1.8 : 2);
    const height=[0,9,16,25,21,13][mouth]*(face.beard ? .68 : 1)+Math.abs(Math.sin(a*Math.PI/180))*width;
    cover(x,y+1,w*1.3,face.beard?6:9,a);
    ctx.drawImage(image,...parts.mouths[mouth],x-width/2,y-height*.29,width,height);
  }
  if(blink) face.eyes.forEach(([x,y,w,h,a],i)=>{
    cover(x,y,w*1.3,h*1.35,a);
    const rect=parts.eyes[blink-1][i];
    const height=Math.min(h*1.85,rect[3]/rect[2]*w*2);
    ctx.drawImage(image,...rect,x-w,y+h*.2-height/2,w*2,height);
  });
}
