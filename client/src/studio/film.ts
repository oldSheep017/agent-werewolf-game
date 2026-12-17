import { bustFor } from "../portraits";
import { stage } from "../stage-theme";
import { captionRows, cueAt, pages, type Draft, type Person, type Sheet } from "./timeline";

type Art = Map<string, HTMLImageElement>;
const scenery = {day:"/stage/day.webp", night:"/stage/night.webp", intro:"/stage/lobby-roles.webp", end:"/stage/dusk.webp"};
export async function loadArt(people:Person[]) {
  const paths = new Set<string>(Object.values(scenery));
  for(const person of people) {
    for(const face of ["speaking","idle"] as const){
      const {url}=bustFor(person.portrait ?? person.name,face);
      if(url) paths.add(url);
    }
  }
  const art:Art=new Map();
  await Promise.all([...paths].map(async url=>{
    const img=new Image();
    img.src=url;
    try { await img.decode(); art.set(url,img); }
    catch { /* Missing uploaded portraits use the name medallion. */ }
  }));
  await document.fonts.ready;
  return art;
}

export function dimensions(draft:Draft,preview=false){
  const short=preview?720:draft.resolution;
  const long=short*16/9;
  return draft.portrait ? [short,long] : [long,short];
}
const gold="#f7d59a", ivory="#fff4dc", ink="#101c32";
const ease=(t:number)=>1-Math.pow(1-Math.max(0,Math.min(1,t)),3);
export function paint(canvas:HTMLCanvasElement,art:Art,sheet:Sheet,d:Draft,time:number) {
  const ctx=canvas.getContext("2d",{alpha:false})!;
  const cue=cueAt(sheet,time);
  const vert=d.portrait;
  const w=vert?720:1280,h=vert?1280:720;
  const x=w/2;
  ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
  ctx.fillStyle=ink;
  ctx.fillRect(0,0,w,h);
  if(!cue) return;
  const t=Math.max(0,time-cue.start),p=Math.min(1,t/cue.seconds);
  const intro=cue.type==="intro";
  const bg=art.get(intro?scenery.intro:cue.night?scenery.night:cue.type==="result"?scenery.end:scenery.day);
  if(bg) {
    const ratio=Math.max(w/bg.width,h/bg.height)*(1+.045*p);
    ctx.drawImage(bg,(w-bg.width*ratio)/2,(h-bg.height*ratio)/2,bg.width*ratio,bg.height*ratio);
  }
  function darken(top:string,mid:string,bottom:string) {
    const shade=ctx.createLinearGradient(0,0,0,h);
    shade.addColorStop(0,top);shade.addColorStop(.42,mid);shade.addColorStop(1,bottom);
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
  }
  function label(s:string,cx:number,cy:number,size:number,color:string,max:number,font=stage.heading,align:CanvasTextAlign="center") {
    ctx.save();
    ctx.fillStyle=color;
    ctx.font="600 "+size+"px "+font;
    ctx.textAlign=align;ctx.textBaseline="middle";
    ctx.shadowColor="#06101d99";ctx.shadowBlur=5;ctx.shadowOffsetY=2;
    ctx.fillText(s,cx,cy,max);
    ctx.restore();
  }
  function rule(cx:number,cy:number,r:number) {
    ctx.fillStyle=gold;
    ctx.fillRect(cx-r,cy,r*2,1.5);
    ctx.save();ctx.translate(cx,cy);ctx.rotate(Math.PI/4);ctx.fillRect(-6,-6,12,12);ctx.restore();
  }
  function actor(person:Person,cx:number,height:number,bottom:number,listening:boolean) {
    const name=person.portrait ?? person.name;
    const bust=bustFor(name,!listening && Math.sin(t*16)>.05 && p<.94?"speaking":"idle");
    const img=art.get(bust.url ?? "") ?? art.get(bustFor(name).url ?? "");
    if(!img) {
      ctx.fillStyle=ink;ctx.strokeStyle=gold;ctx.lineWidth=4;
      ctx.beginPath();ctx.arc(cx,bottom-height*.57,height*.16,0,2*Math.PI);ctx.fill();ctx.stroke();
      label(person.name,cx,bottom-height*.57,48,gold,height*.29);return;
    }
    const width=height*img.width/img.height;
    ctx.save();
    ctx.translate(cx+(listening?1:-1)*78*(1-ease(t/.44)),bottom);
    if(bust.flip!==listening) ctx.scale(-1,1);
    ctx.drawImage(img,-width/2,-height,width,height);
    ctx.restore();
    if(listening) label(person.name,cx,bottom-height*.28,28,ivory,210,stage.body);
  }
  if(intro){
    darken("#0c173441","#0a182bb0","#07122be6");
    ctx.save();ctx.globalAlpha=ease(t/.5);
    label("狼 人 杀   ·   A I   观 战 剧 场",x,h*.33,25,gold,w*.8,stage.body);
    label(d.title.trim()||"月下疑局",x,h*.48+26*(1-ease(t/.65)),vert?84:105,ivory,w*.88);
    rule(x,h*.61,w*.32*ease(t/.72));
    label(cue.text,x,h*.69,32,gold,w*.83);
    ctx.restore();
  } else {
    const speaker=cue.shot!=="scene" && cue.speaker;
    const duet=speaker && cue.listener && (cue.shot==="duet" || (cue.shot==="auto" && p>.32 && p<.76));
    const base=vert?h*.75:h*.74;
    if(speaker) {
      darken("#0c173480","#0a182b18","#07122ba8");
      const height=(vert?740:615)*(1+.02*p);
      if(duet) actor(cue.listener!,w*.764,height*.79,base+65,true);
      actor(speaker,w*(duet ? .29 : .5),height*(duet && vert ? .78 : 1),base+86,false);
    }
    darken("#061126bd",speaker?"#0d1e3000":"#08183258","#0715299c");
    const left=vert?38:64;
    const badge=cue.round>0?"第 "+cue.round+(cue.night?" 夜":" 天")+"   /   "+cue.label:cue.label;
    label(d.title||"月下疑局",left,vert?86:53,vert?33:35,ivory,w*.45,stage.heading,"left");
    label(badge,w-left,vert?86:53,24,gold,w*.42,stage.body,"right");
    const pieces=pages(cue.text,vert);
    const page=Math.min(pieces.length-1,Math.floor(p*pieces.length));
    const rows=captionRows(pieces[page]||"",vert);
    const y=speaker ? (vert?875:515) : (vert?546:265);
    const panel=vert?224:176;
    const name=speaker ? String(speaker.seat ?? "").padStart(2,"0")+"  ·  "+speaker.name : cue.label;
    ctx.save();
    ctx.translate(0,18*(1-ease(t/.28)));
    ctx.beginPath();ctx.roundRect(left,y,w-left*2,panel,16);
    ctx.fillStyle="#0b1b32ed";ctx.fill();ctx.strokeStyle="#e4bf80";ctx.lineWidth=2;ctx.stroke();
    const chip=vert?240:270;
    ctx.beginPath();ctx.roundRect(x-chip/2,y-23,chip,46,8);ctx.fillStyle=gold;ctx.fill();
    label(name,x,y+2,26,ink,chip-25);
    rows.forEach((row,i)=>label(row,x,y+panel/2+10+(i-(rows.length-1)/2)*(vert?58:53),vert?39:42,ivory,w-left*2-48,stage.dialogue));
    ctx.fillStyle=gold;
    ctx.fillRect(left+24,y+panel-10,(w-left*2-48)*p,2);
    ctx.restore();
    if(!speaker) rule(x,y-61,88*ease(t/.32));
  }
  const fade=Math.max(0,1-time/.28,1-(sheet.duration-time)/.35);
  if(fade>0) {ctx.fillStyle="rgba(7,17,33,"+fade+")";ctx.fillRect(0,0,w,h);}
}
