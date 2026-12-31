// Ground contacts are in 1664 × 936 town coordinates. Distances are in pixels.
export const walkers = {
  joey:    {speed:78, stride:30, face:1, stops:[[708,740],[1030,700]]},
  hugh:    {speed:88, stride:45, face:1, stops:[[1180,475],[1305,664]]},
  bella:   {speed:84, stride:52, face:1, stops:[[937,670],[1200,771]]},
  jessie:  {speed:65, stride:48, face:1, stops:[[570,644],[716,674]]},
  lindsay: {speed:73, stride:43, face:-1,stops:[[450,635],[336,634]]},
  wendy:   {speed:51, stride:35, face:1, stops:[[1140,813],[1320,676]]},
  allen:   {speed:60, stride:32, face:1, stops:[[542,601],[460,650]]},
  susan:   {speed:45, stride:39, face:-1,stops:[[1105,455],[1178,490]]},
}

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const at=(a,b,u)=>({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u})
const point=({x,y})=>({x,y})
export function isGround({x,y}){
  if(!Number.isFinite(x+y)||x<312||x>1380||y<454||y>850)return false
  if(x<385&&y<525 || x>1220&&y<493)return false // stall and steps
  if(x<657&&y>685 || x<423&&y>645)return false // picnic
  if(x>1045&&x<1250&&y>833)return false // rock
  // The foreground of the fountain is baked into the background. Pass in front.
  if(((x-829)/(x>829?164:174))**2+(Math.max(0,y-543)/100)**2<=1)return false
  return true
}

function clearLine(a,b,valid){
  const count=Math.max(1,Math.ceil(distance(a,b)/5))
  for(let i=1;i<=count;i++)if(!valid(at(a,b,i/count)))return false
  return true
}

// A* on a local 16 px grid. Join visible waypoints to remove stair steps.
export function route(start,end,valid=isGround){
  if(!valid(start)||!valid(end))return null
  if(clearLine(start,end,valid))return [point(end)]
  const open=new Map(),closed=new Set(),step=16
  const id=p=>p.y*1664+p.x
  const initial={...point(start),cost:0,score:0}
  open.set(id(start),initial)
  while(open.size){
    let a
    for(const n of open.values())if(!a||n.score<a.score)a=n
    open.delete(id(a));closed.add(id(a))
    if(clearLine(a,end,valid)){
      const raw=[point(end)]
      for(let p=a;p;p=p.parent)raw.unshift(point(p))
      const result=[]
      for(let i=0;i<raw.length-1;){
        let j=raw.length-1
        while(j>i+1&&!clearLine(raw[i],raw[j],valid))j--
        result.push(raw[j]);i=j
      }
      return result
    }
    for(let dx=-step;dx<=step;dx+=step)for(let dy=-step;dy<=step;dy+=step){
      const next={x:a.x+dx,y:a.y+dy},k=id(next)
      if(closed.has(k))continue
      const cost=a.cost+Math.hypot(dx,dy)
      if(cost>=(open.get(k)?.cost??Infinity)||!clearLine(a,next,valid))continue
      open.set(k,{...next,parent:a,cost,score:cost+distance(next,end)})
    }
  }
  return null
}

// Keep paths free around other residents and their return routes, including
// people who stop mid-step to chat. Planning happens only at departure.
function obstacles(people,who){
  const zones=[]
  for(const p of people){
    if(p===who)continue
    const width=Math.max(110,(who.size+p.size)*.32)
    for(const v of p.walk?.reserved??[p])zones.push({x:v.x,y:v.y,w:width})
  }
  return p=>isGround(p)&&!zones.some(v=>Math.abs(p.x-v.x)<v.w&&
    ((p.x-v.x)/v.w)**2+((p.y-v.y)/83)**2<1)
}
function reserve(path){
  const result=[path[0]]
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],n=Math.ceil(distance(a,b)/22)
    for(let j=1;j<=n;j++)result.push(at(a,b,j/n))
  }
  return result
}

export function createWalking(source){
  const people=source.map(p=>({...p}))
  const byKey=new Map(people.map(p=>[p.key,p]))
  const queue=Object.keys(walkers).filter(k=>byKey.has(k))
  for(const key of queue){
    const p=byKey.get(key)
    p.walk={home:point(p),mode:'idle',reserved:[point(p)],steps:[],travel:0,visits:0,flip:false}
  }
  let clock=0,last=0,next=1.2,automatic=true
  function follow(p,path,mode){
    const w=p.walk
    w.mode=mode;w.steps=path;w.travel=0;w.moving=false
    w.remaining=path.reduce((d,b,i)=>d+distance(i?path[i-1]:p,b),0)
  }
  function send(key,target,manual=true){
    const p=byKey.get(key),w=p?.walk
    if(!w||distance(p,target)<20)return false
    const path=route(point(p),target,obstacles(people,p))
    if(!path)return false
    // A manually redirected resident needs a safe route back to their origin.
    const back=route(target,w.home,obstacles(people,p))
    if(!back)return false
    w.reserved=reserve([point(p),...path,...back])
    w.back=back;w.manual=manual
    follow(p,path,'out')
    return true
  }
  function home(key){
    const p=byKey.get(key),w=p?.walk
    if(!w||w.mode==='idle'||w.mode==='return')return
    // Retrace the occupied corridor if another path prevents a direct shortcut.
    const path=route(point(p),w.home,obstacles(people,p))
    follow(p,path??[...w.steps,...w.back],'return')
    w.reserved=reserve([point(p),...w.steps])
  }
  function advance(p,dt){
    const w=p.walk,rig=walkers[p.key]
    let d=Math.min(w.remaining,dt*rig.speed)
    while(d>0&&w.steps.length){
      const goal=w.steps[0],span=distance(p,goal),take=Math.min(span,d)
      if(Math.abs(goal.x-p.x)>span*.22)w.flip=(goal.x-p.x)*rig.face<0
      if(span<=d){Object.assign(p,point(goal));w.steps.shift()}
      else Object.assign(p,at(p,goal,take/span))
      d-=take;w.travel+=take;w.remaining=Math.max(0,w.remaining-take)
    }
    if(w.remaining<.001){
      if(w.steps.length)Object.assign(p,point(w.steps.at(-1)))
      w.steps=[];w.moving=false;w.flip=false
      if(w.mode==='return'){
        w.mode='idle';w.reserved=[point(p)];w.manual=false
      }else{w.mode='rest';w.until=clock+(w.manual?10:3.5)}
    }else w.moving=true
  }
  function tick(time,held=[],blocked=false){
    const dt=Math.max(0,time-last)
    last=time
    if(blocked)return
    clock+=dt
    for(const p of people){
      const w=p.walk
      if(!w)continue
      if(held.includes(p.key)){w.moving=false;continue}
      if(w.mode==='rest'&&clock>=w.until)home(p.key)
      if(w.steps.length&&dt>0)advance(p,dt)
    }
    if(!automatic||clock<next||!queue.length)return
    if(people.filter(p=>p.walk&&p.walk.mode!=='idle').length>=2)return
    next=clock+3.6
    for(let i=0;i<queue.length;i++){
      const key=queue.shift();queue.push(key)
      const w=byKey.get(key).walk
      if(w.mode!=='idle'||held.includes(key))continue
      const stops=walkers[key].stops
      const [x,y]=stops[w.visits++%stops.length]
      if(send(key,{x,y},false))break
    }
  }
  function reset(){
    for(const key of queue)home(key)
    next=clock+12
  }
  return {people,tick,send,home,reset,get automatic(){return automatic},
    set automatic(on){
      automatic=on;next=clock+.4
      if(!on)for(const p of people)if(p.walk&&!p.walk.manual)home(p.key)
    }}
}
