import {walkers} from './walking.js'

// Atlas coordinates: hem, gap between the legs, outer boundaries of the boots.
// Leave tails and satchels connected to the torso rather than swinging with a foot.
const boots={
  hugh:[149,105,75,143],
  jessie:[152,119,65,164],
  lindsay:[152,94,54,130],
  allen:[166,95,66,126],
  wendy:[174,108,81,137]
}

// Travel, not frame time, drives the contact cycle. All parts use the same
// draw function as idle animations so a raised foot remains clickable.
export function drawGait(p,draw){
  const {key,walk,anchor,columns,size}=p
  const {stride}=walkers[key],scale=size/192
  const x=Math.round(p.x),y=Math.round(p.y)
  const left=x-Math.round(anchor[0]*scale),top=y-Math.round(anchor[1]*scale)
  const phase=Math.floor(walk.travel/stride*8)%8
  const bounce=[0,2,4,2,0,2,4,2][phase]
  const px=n=>Math.round(n*scale)
  function part(cell,x0,y0,x1,y1,dx=0,dy=0){
    draw(key,cell%columns*192+x0,Math.floor(cell/columns)*192+y0,x1-x0,y1-y0,
      left+px(x0)+dx,top+px(y0)+dy,px(x1)-px(x0),px(y1)-px(y0))
  }
  if(key==='bella'){
    const cell=[1,2,3,4,5,6,7,0][phase]
    const lift=[0,6,15,21,21,15,6,0][phase]
    part(cell,0,0,192,192,0,-lift)
    return
  }
  if(key==='susan'){
    // The full skirt covers her feet. The parasol and fish have independent poses.
    part([0,1,2,3,4,5,6,7][phase],0,0,192,192,0,-Math.floor(bounce/2))
    return
  }
  if(key==='joey'){
    const cell=[0,1,2,1,0,1,3,1][phase]
    const bob=Math.floor(bounce/2)
    part(cell,0,0,192,156,0,-bob)
    for(const [i,a,b] of [[0,0,94],[1,94,127],[2,127,192]]){
      const n=(phase+4*(i%2))%8
      part(cell,a,156,b,192,[3,1,0,-2,-3,-1,0,2][n],-bob-[0,0,0,0,0,2,4,2][n])
    }
    return
  }
  const [hem,split,start,end]=boots[key]
  const bob=Math.round(bounce*scale*.75)
  part(0,0,0,192,hem,0,-bob)
  part(0,0,hem,start,192,0,-bob)
  part(0,end,hem,192,192,0,-bob)
  for(const [a,b,n] of [[start,split,phase],[split,end,(phase+4)%8]]){
    const reach=px([9,5,0,-5,-9,-6,0,6][n])
    const rise=px([0,0,0,0,0,5,8,5][n])
    const length=anchor[1]-hem
    // Articulate the knee between planted ankle and moving hip in 3px bands.
    for(let sy=hem;sy<192;sy+=3){
      const bottom=Math.min(sy+3,192)
      const offset=row=>Math.min(1,(row-hem)/length)
      const h=row=>px(row)-Math.round(bob+(rise-bob)*offset(row))
      const d=offset(sy)
      const swing=Math.round(reach*d+Math.sin(d*Math.PI)*rise*.48)
      draw(key,a,sy,b-a,bottom-sy,left+px(a)+swing,top+h(sy),px(b)-px(a),h(bottom)-h(sy))
    }
  }
}
