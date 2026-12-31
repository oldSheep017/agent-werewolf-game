import {townProfiles} from './profiles.js'
import {townChats} from './encounters.js'
import {recording,drawCrabFace} from './voices.js'
// Ordered by sheet and row. Swatches are suggested illustration colors.
const sketch={
  joey:['壳上的螺线和披风围成两层圆弧。缩小后保留钳尖的橙色，让探出头的动作仍然清楚。','17394C 267981 ECA06B FBDFA7 E55524'],
  sean:['紫色羽冠向两侧展开，金色圆镜对着摊开的书。把书页压低，给抬眼的动作留出空间。','39204E 794989 B17CBB FEC950 FFF0B9'],
  lindsay:['黄头巾把火红的头冠和尾巴分开。手里有锤子时，尾尖向另一侧翘起，平衡轮廓。','572430 B33423 FF7342 FFC542 895439'],
  jessie:['白发顺着背鳍的方向卷起。红色外套下摆向后挑，露出鲨鱼尾巴的缺口。','23314E 576A92 FFEBD6 A13636 EAB345'],
  allen:['头顶的火焰是最亮的一笔。蜡油沿额角垂下，细金边眼镜和账本压住画面的重心。','352344 564068 A56334 F8DC9D FF8823'],
  bella:['双角帽和辫子形成上下两组弧线。帽尖的小铃铛晚一点落下，能让转身更轻快。','48285C 815096 DA6291 F3AAC1 FFCE67'],
  gavin:['把肩膀、膝盖和手指概括为不同大小的石块。苔藓跨过石缝，头顶的白花把视线引回来。','403641 786452 597038 9FAC46 FFEAAD'],
  hugh:['让信封成为深色羽毛前最明亮的方块。红围巾始终越过背包边缘，侧面也能读出风向。','222036 49415E A83433 A56842 F8DDAB'],
  luke:['熊掌和围裙共用圆润的大轮廓。苹果只留一小块亮红，和头巾在对角线上呼应。','512C24 985438 DA935C FBE1AF C83732'],
  susan:['伞沿、鱼缸和裙摆由三道弧线串起来。鱼缸中留出一片浅蓝，衬出金鱼游过时的橙色。','51315C A25D97 EAA2BE 74BFD4 FF862E'],
  tracy:['宽大的金色菌盖像一把小伞。蓝围巾把脸和身体隔开，让手里的苹果单独跳出来。','703A26 DD7217 FFBD31 FFE6A2 375976'],
  wendy:['花角向外生长，长发向内收拢。裙摆叠成叶片，转到背面仍能看见花朵和枝杈。','64462D 58713C A3AE61 F8E3AF E68D83']
}
export function showDesign(key,src,$){
  const row=Object.keys(sketch).indexOf(key),[note,colors]=sketch[key]
  $('#turn').src=src('turn'+Math.floor(row/3)+'.webp')
  $('#turn').style.transform='translateY(-'+(row%3*100/3)+'%)'
  $('#turn').alt=townProfiles[key].name+'的正面、侧面、背面'
  $('#note').textContent=note
  $('#palette').replaceChildren(...colors.split(' ').map(hex=>{
    const chip=document.createElement('span')
    chip.style.borderTop='28px solid #'+hex
    chip.textContent='#'+hex
    return chip
  }))
  $('#voice').pause?.()
  $('#voice').src=src('../premiere/'+key+'.wav')
  $('#line').textContent=recording[key]
  $('#early').src=src('../premiere/'+key+'.webp')
  $('#now').src=src(townProfiles[key].art)
  const pairs=townChats.slice(0,6).map(([a,b,t])=>[a,b,t])
  pairs.push(['sean','allen','窗边的星星'])
  $('#ties').replaceChildren(...pairs.map(([a,b,title])=>{
    const line=document.createElement('div')
    for(const k of [a,b]){
      const link=document.createElement('a')
      link.href='#'+k
      link.textContent=townProfiles[k].name
      if(k===key)link.setAttribute('aria-current','page')
      if(k===b){const label=document.createElement('span');label.textContent=title;line.append(label)}
      line.append(link)
    }
    return line
  }))
  const looks=['常态','微笑','怀疑','愤怒','惊讶','紧张']
  const states=['','happy','suspicious','angry','surprised','worried']
  const animal=['sean','lindsay','jessie'].includes(key)
  $('#faces').replaceChildren(...looks.map((look,i)=>{
    const b=document.createElement('button'),canvas=document.createElement('canvas')
    const base=document.createElement('img'),ctx=canvas.getContext('2d')
    b.append(canvas,look)
    b.onclick=()=>{
      const view=$('#face-view')
      view.width=canvas.width;view.height=canvas.height
      view.getContext('2d').drawImage(canvas,0,0)
      view.setAttribute('aria-label',look)
      view.hidden=false
      $('dialog img').hidden=$('dialog canvas').hidden=true
      $('dialog').showModal()
    }
    base.onload=()=>{
      canvas.width=512;canvas.height=Math.round(512*base.naturalHeight/base.naturalWidth)
      ctx.drawImage(base,0,0,512,canvas.height)
      if(!i||animal)return
      if(key==='joey')return drawCrabFace(ctx,look,false,0)
      const layer=document.createElement('img'),n=[0,1,3,4,5,6][i]
      layer.onload=()=>ctx.drawImage(layer,n%4*512,Math.floor(n/4)*layer.naturalHeight/2,512,layer.naturalHeight/2,0,0,512,canvas.height)
      layer.src=src('../cast/faces/'+key+'-expressions.webp')
    }
    base.src=src('../cast/'+(animal&&i?'faces/'+key+'-'+states[i]:key+'-idle-bust')+'.webp')
    return b
  }))
}
