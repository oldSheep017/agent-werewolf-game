import {hitData} from './hit-data.js'

// No Canvas pixel reads. Reconstruct the same occupancy grid and per-frame
// bounds for every renderer, including mirrored and clipped walking poses.
export function hitMask({key,columns}){
  const data=atob(hitData[key]),width=192*columns
  const alpha=new Uint8Array(width*384),bounds=[]
  let cursor=0
  for(let cell=0;cell<columns*2;cell++){
    const sx=cell%columns*192,sy=Math.floor(cell/columns)*192
    let x0=192,y0=192,x1=0,y1=0
    for(let y=0;y<192;y++){
      const count=data.charCodeAt(cursor++)
      if(!count)continue
      y0=Math.min(y0,y);y1=y+1
      const offset=(sy+y)*width+sx
      for(let n=0;n<count;n+=2){
        const start=data.charCodeAt(cursor++),end=data.charCodeAt(cursor++)
        alpha.fill(255,offset+start,offset+end)
        x0=Math.min(x0,start);x1=Math.max(x1,end)
      }
    }
    bounds.push([sx+x0,sy+y0,sx+x1,sy+y1])
  }
  return {alpha,width,bounds}
}
