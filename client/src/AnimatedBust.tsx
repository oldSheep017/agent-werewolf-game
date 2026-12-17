import { useEffect, useId, useState } from "react";
import { expressionAt, lipAt, type Affect, type Lip, type Look } from "./performance";
import type { FaceLayout } from "./face-layout";

function Eyes({face, look}:{face:FaceLayout;look:Look}) {
  return face.eyes.map(([x,y,w,h,angle],i)=>{
    const inner = i ? -1 : 1;
    const tilt = look==="愤怒" ? 12 : look==="沮丧" || look==="紧张" ? -9 : look==="怀疑" ? 7 : 0;
    const squint = look==="愤怒" || look==="怀疑" && !i || look==="得意" && !!i;
    return <g key={i} transform={`translate(${x} ${y}) rotate(${angle})`}>
      {tilt!==0 && <path transform={`scale(${inner} 1)`} fill="#42212a" opacity=".55"
        d={`M${-w*.72} ${-h-12-tilt} Q0 ${-h-18} ${w} ${-h-12+tilt} q2 9 -5 8 Q0 ${-h-12} ${-w*.72} ${-h-12-tilt}`}/>}
      {squint && <g transform={`rotate(${inner*(look==="得意"?-5:9)})`}>
        <path fill={face.skin} d={`M${-w} ${-h-3}h${w*2}v${h+1}q${-w} -5 ${-2*w} 0Z`}/>
        <path d={`M${-w} -2Q0 -8 ${w} -2`} fill="none" stroke="#2a141c" strokeWidth="5"/>
      </g>}
      {look==="惊讶" && <path d={`M${-w} ${-h-5}q${w} -16 ${2*w} -2`} stroke="#542928" strokeWidth="3" fill="none"/>}
      <g className="cel-lid">
        <ellipse rx={w+3} ry={h+3} fill={face.skin}/>
        <path fill="#351721" d={`M${-w} 0Q0 ${h*1.35} ${w} 0Q0 ${h*.55} ${-w} 0`}/>
      </g>
      {(look==="微笑" || look==="沮丧") && <g transform={`translate(0 ${h+13})`}>
        {look==="微笑" ? <><ellipse rx={w*.8} ry="9" fill="#ed5c54" opacity=".22"/>
          <path stroke="#d45548" opacity=".7" strokeWidth="2" d="M-12 5l5 -10M-3 5l5 -10M6 5l5 -10"/></>
          : <path stroke="#8c5255" opacity=".65" strokeWidth="3" d="M-12 -4Q0 2 10 -5" fill="none"/>}
      </g>}
    </g>;
  });
}

function Lips({face,lip,look}:{face:FaceLayout;lip:Lip;look:Look}) {
  const id=useId();
  const [x,y,width,angle]=face.mouth;
  const happy=look==="微笑" || look==="得意";
  const down=look==="沮丧" || look==="愤怒" || look==="紧张" || look==="怀疑";
  const round=lip==="round" || look==="惊讶" && lip!=="rest";
  if (lip==="rest" && look==="常态") return null;
  const w=round ? 10 : look==="惊讶" ? 15 : happy ? width+2 : width*.9;
  const open=(lip==="wide" ? 29 : lip==="round" ? 21 : lip==="small" ? 14 : 0) * (face.beard ? .68 : 1);
  const corner=face.beard ? 0 : happy ? -6 : down ? 5 : 0;
  const left=look==="得意" && !face.beard ? -12 : corner;
  const mid=happy ? 8 : down ? -7 : round ? -6 : -2;
  const top=`M${-w} ${left} Q0 ${mid} ${w} ${corner}`;
  const outline=`${top} Q${w*.2} ${mid+open*1.85} ${-w} ${left}Z`;
  return <g transform={`translate(${x} ${y}) rotate(${angle})`}>
    <defs>
      <radialGradient id={id+"skin"}><stop offset=".72" stopColor={face.skin}/>
        <stop offset="1" stopColor={face.skin} stopOpacity="0"/></radialGradient>
      <clipPath id={id}><path d={outline}/></clipPath>
    </defs>
    <ellipse cy="2" rx={width+10} ry={face.beard?7:15} fill={`url(#${id}skin)`}/>
    {open>0 && <g clipPath={`url(#${id})`}>
      <path fill="#6c2530" d={outline}/>
      <ellipse cx="0" cy={open+4} rx={w*.81} ry={open*.45} fill="#e07668"/>
      {!round && <path stroke="#fff3d7" strokeWidth={lip==="wide"?12:7} fill="none" d={top}/>}
    </g>}
    <path stroke="#59231d" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" fill="none" d={open?outline:top}/>
  </g>;
}

function Accent({face,look}:{face:FaceLayout;look:Look}) {
  const [x,y] = face.eyes[0];
  const mark = {
    常态:null, 微笑:null,
    怀疑:<path d="M-9 -13C-7 -29 21 -22 12 -6L1 4V8M0 20v1" stroke="#fff1a4" fill="none" strokeWidth="7"/>,
    愤怒:<path d="M-22 -7Q-5 -5 -9 -23M6 -23Q4 -6 22 -9M22 6Q5 4 9 22M-6 22Q-4 5 -22 9" stroke="#ff6349" fill="none" strokeWidth="7"/>,
    紧张:<path fill="#a0e5ff" d="M0 -18Q-25 11 -1 15Q19 14 0 -18" stroke="#436389" strokeWidth="2"/>,
    惊讶:<path d="M0 0L-12 -43 2 -44ZM10 4L22 -32 33 -26ZM-10 7L-38 -17 -28 -24Z" fill="#ffdb78"/>,
    得意:<path d="M0 -29Q3 -3 20 0Q2 3 0 29Q-3 3 -20 0Q-3 -3 0 -29" fill="#ffed94"/>,
    沮丧:<path d="M-17 -23v30M-6 -18v38M6 -24V9M18 -17V2" stroke="#8184cd" strokeWidth="6"/>,
  }[look];
  if (!mark) return null;
  const pos=look==="紧张" ? [x-34,y+49] : look==="得意" ? [x-60,y-10] : [x-102,y-85];
  return <g transform={`translate(${pos.join(" ")})`} strokeLinecap="round">
    <g key={look} className="cel-accent">{mark}</g>
  </g>;
}

type Props = {
  src:string; face:FaceLayout; flip:boolean; emotion?:Affect; text:string;
  live:boolean; animate:boolean; onError:()=>void;
};

export function AnimatedBust({src,face,flip,emotion,text,live,animate,onError}:Props) {
  const [quiet,setQuiet]=useState(true);
  useEffect(()=>{
    if (!animate || !live) return;
    setQuiet(false);
    const timeout=setTimeout(()=>setQuiet(true),190);
    return ()=>clearTimeout(timeout);
  },[live,text,animate]);
  const look=expressionAt(text,emotion);
  const lip=animate && live && !quiet ? lipAt(text) : "rest";
  return <span className="cel-bust" data-look={look} data-motion={animate?"full":"still"}
    style={{transform:flip?"scaleX(-1)":undefined}} aria-hidden="true">
    <span className="cel-body">
      <img src={src} alt="" draggable={false} onError={onError}/>
      <svg viewBox={`0 0 628 ${face.height}`} preserveAspectRatio="xMidYMax meet">
        <Eyes face={face} look={look}/>
        <Lips face={face} look={look} lip={lip}/>
        <Accent face={face} look={look}/>
      </svg>
    </span>
  </span>;
}
