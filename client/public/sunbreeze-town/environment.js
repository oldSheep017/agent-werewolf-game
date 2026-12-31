import {hitMask} from './hit-masks.js'
import {createWalking,walkers,isGround} from './walking.js'
import {drawGait} from './gait.js'
import {mountDirectory} from './directory.js'
import {townProfiles,townRoles} from './profiles.js'
import {townMotion,greetings} from './motion.js'
import {createClimate} from './climate.js'
import {createChats,townChats} from './encounters.js'
import {asset,loadScene} from './resources.js'

async function startTown(){
  const stage = document.querySelector('main')
  const button = stage.querySelector('#play')
  const world = stage.querySelector('.world')
  const ctx = world.getContext('2d')
  ctx.imageSmoothingEnabled = false
  const sprites=await loadScene(townMotion,stage.querySelector('#loading-label'))
  const {sin, cos, round, PI} = Math
  const cycle = n => n - Math.floor(n)
  const rect = (x,y,w,h,color) => {
    ctx.fillStyle = color
    ctx.fillRect(round(x),round(y),w,h)
  }
  // A gust travels across the square. Cloud speed changes more slowly.
  const gust = (t,x) => .5 + .5*sin(1.42*t-.009*x)
  const cloudBands = [
    ['cirrus',165,143,21,93,.62],
    ['cumulus',100,207,36,66,.18],
    ['cirrus',49,177,29,79,.68],
  ]
  function clouds(t) {
    for (const [name,y,w,h,period,start] of cloudBands) {
      const u=cycle(start+(t-.4*cos(t*1.42))/period)
      ctx.globalAlpha=.88*Math.min(1,u*8,(1-u)*8)
      ctx.drawImage(sprites[name],round(515+(790-w)*u),y,w,h)
    }
    ctx.globalAlpha=1
  }

  // Lower edges of the pennants: left, right, start below cord, tip X/Y.
  const flags = [
    [0,27,835,0,866],[34,82,845,53,900],[87,135,861,106,909],
    [1524,1565,818,1546,854],[1575,1611,798,1600,825],[1619,1650,777,1640,812],
    [389,409,303,394,317],[410,432,309,418,328],[433,455,310,446,330],
    [455,471,305,467,322],[473,484,302,482,314],
  ]
  function bunting(t) {
    for (const [left,right,top,tip,end] of flags) {
      const strength=(end-top)*(.075+.1*gust(t,left))
      for(let y=top;y<end+2;y+=2) {
        const f=Math.min(1,(y-top)/(end-top))
        const dx=round(f*strength*(.35+.72*sin(4*t-left*.029-f*1.7)+.21*sin(7*t-f*3)))
        if(!dx) continue
        const a=Math.max(0,round(left+(tip-left)*f)-4)
        const b=Math.min(1664,round(right+(tip-right)*f)+4)
        // Keep the rope fixed and extend the adjacent background under the trailing edge.
        const edge=dx>0?a:b-1
        ctx.drawImage(sprites.base,edge,y,1,2,dx>0?a:b+dx,y,Math.abs(dx),2)
        ctx.drawImage(sprites.base,a,y,b-a,2,a+dx,y,b-a,2)
      }
    }
  }

  // Explicit meadow patches avoid the path, benches and picnic blanket.
  const patchesOfGrass = [
    [426,429,58,21],[632,403,63,19],[982,401,90,18],
    [170,609,193,55],[302,681,243,58],[130,729,65,47],
    [574,698,112,42],[878,755,165,68],[1070,701,154,52],
    [1265,635,120,51],[1228,741,228,68],[1511,684,120,43],
    [756,865,62,40],[1100,882,94,32],
  ]
  const tufts=patchesOfGrass.flatMap(([x,y,w,h])=>
    Array.from({length:Math.ceil(w*h/540)},(_,i)=>[
      x+round(w*cycle(i*.618+x*.71)), y+round(h*cycle(i*.413+y*.33)),
      (y<500?5:9)+i%6
    ]))
  function grass(t) {
    for(const [x,y,h] of tufts) {
      const wind=gust(t,x+y*.4)
      const lean=h*(.41*wind+.19*sin(3.7*t-x*.022+y*.04))
      for(let blade=-1;blade<=1;blade++){
        const length=h-Math.abs(blade)*3
        for(let j=0;j<length;j+=3){
          const f=j/length
          const bend=blade*(3+f*6)+lean*f*f
          rect(x+bend,y-j,f>.64?2:4,3,f>.64?'#e4f665':f>.28?'#9bcc2c':'#71ab29')
        }
      }
    }
  }

  // Patch only the original sprites. Keep the original clouds and skyline intact.
  const patches = [[529,28,62,34],[568,65,45,27],[1255,70,53,30],
    [1109,185,38,17],[1160,109,80,52],[1474,62,71,50]]
  function sky(t) {
    for (const [x,y,w,h] of patches)
      ctx.drawImage(sprites.sky,x+4,y,w,h,x,y,w,h)
    clouds(t)
    const x = 1163 - 275*(1-cos(t/18))
    const y = 112 + 7*sin(t*1.35) - 29*sin(t/15)**2
    ctx.drawImage(sprites.airship,round(x),round(y))
    for (let i=0;i<4;i++) {
      const u = cycle(t/31 + [0,.047,.79,.58][i])
      const scale = [1,.73,.88,.53][i]
      const gx = 528+754*u
      const gy = [47,81,64,160][i]+16*sin(u*PI*4+i)+4*sin(t*2+i)
      ctx.globalAlpha = Math.min(1,u*18,(1-u)*18)
      const flap = Math.round(sin(t*5+i)*2)
      // Pivot each wing around the body, keeping its position stable.
      for(let j=0;j<56;j+=2) {
        const lift = Math.abs(j-28)*flap*.32
        ctx.drawImage(sprites.gull,j,0,2,29,round(gx+j*scale),round(gy+(lift-15)*scale),Math.ceil(2*scale),round(29*scale))
      }
    }
    for(let i=0;i<4;i++){
      const u=cycle(t/5+i/4)
      const size=round(13+u*32)
      ctx.globalAlpha=.87*(1-u)
      ctx.drawImage(sprites.smoke,0,0,66,46,round(1533-u*u*100-size/2),round(112-95*u-size*.6),size,round(size*.68))
    }
    ctx.globalAlpha=1
  }

  // Highlight only water pixels. Stonework, boats and landscaping stay still.
  function highlights(mask,x,y,paint) {
    const layer=document.createElement('canvas')
    layer.width=mask.width
    layer.height=mask.height
    const c=layer.getContext('2d')
    return t=>{
      c.clearRect(0,0,layer.width,layer.height)
      paint(c,t)
      c.globalCompositeOperation='destination-in'
      c.drawImage(mask,0,0)
      c.globalCompositeOperation='source-over'
      ctx.drawImage(layer,x,y)
    }
  }
  const waves=highlights(sprites.sea,702,278,(c,t)=>{
    for(let i=0;i<100;i++){
      const u=cycle(t*(.44+i%3*.13)+i*.618)
      c.fillStyle=i%4?'#e2ffff':'#007fce'
      c.globalAlpha=sin(PI*u)**3*.92
      c.fillRect(round((i*137)%420+u*12),i*17%39,4+i%10,2)
    }
    c.globalAlpha=1
  })
  const falls=highlights(sprites.fountain,736,406,(c,t)=>{
    for(let i=0;i<183;i+=3){
      const offset=round(20*cycle(t*2.8+sin(i*.24)*.33))
      for(let j=offset-20;j<118;j+=20){
        c.fillStyle='#159afe99'
        c.fillRect(i,j,3,8)
        c.fillStyle='#ffffffef'
        c.fillRect(i,j+8,3,5)
      }
    }
  })
  function water(t){
    waves(t)
    falls(t)
    for(const [x,y] of [[763,506],[792,514],[865,514],[889,506],[793,450],[859,450]]){
      for(let i=0;i<6;i++){
        const u=cycle(t*1.65+i/6+x)
        rect(x+(i%2?1:-1)*u*(9+i),y-4*u*(1-u)*(5+i*1.6),3,3,i%2?'#fff':'#b3ffff')
      }
    }
    for(let i=0;i<15;i++){
      const u=cycle(t*.76+i*.387)
      const x=710+(i*113)%410, y=278+(i*29)%36
      ctx.globalAlpha=Math.max(0,sin(u*PI*2))**5
      rect(x-5,y,12,2,'white')
      rect(x,y-4,2,10,'white')
    }
    ctx.globalAlpha=1
  }

  // Each resident has a fixed contact point, atlas cells and cumulative frame end times.
  const walks=createWalking(townMotion),residents=walks.people
  // Draw back-to-front by ground contact; the vendor is behind the counter.
  const depth=p=>p.key==='luke'?-1:p.y
  // Top edge of fruit and counter in background coordinates, from left to right.
  const stallEdge = [[126,465],[144,463],[149,454],[165,453],[172,448],
    [182,449],[189,441],[199,441],[205,435],[216,438],[224,431],[232,433],
    [238,428],[248,435],[257,439],[266,450],[277,448],[289,450]]
  // One-shot greetings use the existing, anchor-aligned atlas frames plus individual pixel effects.
  const icons = {
    spark:['  #  ','  #  ','#####','  #  ','  #  '],
    book:[' ## ## ','#######','###+###','###+###',' ### ##'],
    apple:['  #+  ',' ###  ','######','######',' #### '],
    wind:['   ### ','      #','#######','       ','  #### '],
    flame:['  #  ',' ##  ',' ### ','#####','##+##',' ### '],
    note:['  ###','  # #','  #  ',' ##  ','###  ',' ##  '],
    flower:['  ##  ','# ## #','######','  ++  ','######',' #  # '],
    mail:['#######','#     #','##   ##','# # # #','#  #  #','#######'],
    heart:[' ## ## ','#######','#######',' ##### ','  ###  ','   #   '],
    bubble:[' ### ','#   #','#+  #','#   #',' ### '],
    mushroom:['  ###  ',' ##+## ','#######','  +++  ','  +++  '],
    leaf:['    ##','  ####',' #####','####+ ','##+   ','#     '],
  }
  const masks=Object.fromEntries(residents.map(p=>[p.key,hitMask(p)]))
  let hitParts=[], visible={}, reaction=null, selected=null, pointer=null
  const idleStarts={}
  let mirror=null
  function drawPart(key,sx,sy,sw,sh,dx,dy,dw,dh){
    if(sw<=0||sh<=0||dw<=0||dh<=0) return
    const flipped=mirror!==null
    if(flipped){
      ctx.save()
      ctx.translate(2*mirror,0)
      ctx.scale(-1,1)
    }
    ctx.drawImage(sprites[key],sx,sy,sw,sh,dx,dy,dw,dh)
    if(flipped){ctx.restore();dx=2*mirror-dx-dw}
    hitParts.push({key,sx,sy,sw,sh,dx,dy,dw,dh,flipped})
    const mask=masks[key]
    const col=Math.floor(sx/192), row=Math.floor(sy/192)
    const [x0,y0,x1,y1]=mask.bounds[row*(mask.width/192)+col]
    const a=Math.max(x0,sx), b=Math.max(y0,sy), c=Math.min(x1,sx+sw), d=Math.min(y1,sy+sh)
    if(c<=a||d<=b) return
    const l=dx+(flipped?sx+sw-c:a-sx)*dw/sw, r=dx+(flipped?sx+sw-a:c-sx)*dw/sw, t=dy+(b-sy)*dh/sh, bottom=dy+(d-sy)*dh/sh
    const old=visible[key]
    visible[key]=old?{left:Math.min(old.left,l),right:Math.max(old.right,r),top:Math.min(old.top,t),bottom:Math.max(old.bottom,bottom)}:{left:l,right:r,top:t,bottom}
  }
  function hitTest(x,y){
    for(let i=hitParts.length-1;i>=0;i--){
      const {key,sx,sy,sw,sh,dx,dy,dw,dh,flipped}=hitParts[i]
      if(x<dx||y<dy||x>=dx+dw||y>=dy+dh) continue
      const mask=masks[key]
      const local=Math.floor((x-dx)*sw/dw),px=sx+(flipped?sw-1-local:local), py=sy+Math.floor((y-dy)*sh/dh)
      if(mask.alpha[py*mask.width+px]>=128) return key
    }
    return null
  }
  function reactionEffect(key,elapsed){
    const g=greetings[key], box=visible[key]
    if(!box) return
    const center=(box.left+box.right)/2
    for(let i=0;i<3;i++){
      const u=(elapsed-i*.14)/Math.max(.1,g.duration-.35)
      if(u<0||u>=1) continue
      const x=center+(i-1)*36+(i===1?0:Math.sin(u*PI)*12*(i-1))
      const y=box.top+18-u*48+(i===1?-12:6)
      const scale=i===1?3:2
      ctx.globalAlpha=Math.min(1,u*8,(1-u)*5)
      const shape=icons[g.icon]
      shape.forEach((line,row)=>[...line].forEach((ch,col)=>{
        if(ch===' ')return
        const px=x+(col-line.length/2)*scale, py=y+row*scale
        rect(px+1,py+1,scale,scale,'#805034')
        rect(px,py,scale,scale,ch==='+'?'#fffbe9':g.color)
      }))
    }
    ctx.globalAlpha=1
  }
  // Two staggered bubble trails in the bowl, in 192px sprite coordinates.
  function bubbles(t,left,top,scale) {
    for(const [cx,bottom,travel,period,offset] of [[112,76,30,2.3,0],[109,77,30,2.3,.31],[66,77,17,1.9,.65]]){
      const u=cycle(t/period+offset)
      const bx=left+round((cx+1.8*sin(2*PI*u))*scale)
      const by=top+round((bottom-travel*u)*scale)
      ctx.globalAlpha=.9*Math.min(1,u*6,(1-u)*6)
      const d=cx===112?4:3
      rect(bx,by,d-1,1,'#ffffff')
      rect(bx-1,by+1,1,d-1,'#ffffff')
      rect(bx+d-1,by+1,1,d-1,'#a5eeff')
      rect(bx,by+d,d-1,1,'#a5eeff')
    }
    ctx.globalAlpha=1
  }
  const chats=createChats(stage,residents,townProfiles)
  function drawResidents(t) {
    hitParts=[]; visible={}
    if(reaction && t-reaction.start>=greetings[reaction.key].duration){
      idleStarts[reaction.key]=reaction.start+greetings[reaction.key].duration
      reaction=null
    }
    residents.sort((a,b)=>depth(a)-depth(b))
    for(const person of residents){
      const {key,columns,cells,ends,anchor,size,shadow,jump,walk}=person
      const x=round(person.x),y=round(person.y)
      mirror=null
      if(walk?.moving){
        ctx.globalAlpha=.28
        shadow.forEach((width,i)=>rect(x-width/2,y-7+i*3,width,3,'#352444'))
        ctx.globalAlpha=1
        if(walk.flip)mirror=x
        drawGait(person,drawPart)
        mirror=null
        if(key==='susan'){
          ctx.save()
          if(walk.flip){ctx.translate(2*x,0);ctx.scale(-1,1)}
          bubbles(t,x-round(anchor[0]*size/192),y-round(anchor[1]*size/192),size/192)
          ctx.restore()
        }
        continue
      }
      const elapsed=(t-(idleStarts[key]??0))%ends[ends.length-1]
      const g=reaction?.key===key?greetings[key]:null
      const progress=g?Math.min(.999,(t-reaction.start)/g.duration):0
      const pose=g?(paused?Math.floor(g.poses.length/2):Math.floor(progress*g.poses.length)):0
      const talking=chats.pose(key,t,paused&&t===chats.active?.start)??(!g&&!chats.active?climate.behavior(key,t):null)
      const cell=talking?talking.cell:g?g.poses[pose]:cells[ends.findIndex(end=>elapsed<end)]
      const u=talking?talking.progress:g?Math.max(0,Math.min(1,(progress-.20)/.58)):jump?Math.max(0,Math.min(1,(elapsed-jump.start)/jump.duration)):0
      const rise=paused&&g?0:4*u*(1-u)
      const lift=talking?round(rise*(talking.jump??0)):g?round(rise*(g.jump??0)):jump?round(rise*jump.height):0
      const shadowRise=lift?rise:0
      ctx.globalAlpha=.32-.15*shadowRise
      shadow.forEach((width,i)=>{
        const w=round(width*(1-.33*shadowRise))
        rect(x-w/2,y-7+i*3,w,3,'#352444')
      })
      ctx.globalAlpha=1
      if(key==='luke'){
        const left=x-anchor[0], top=y-anchor[1]
        const sx=cell%columns*192, sy=Math.floor(cell/columns)*192
        // Draw only the visible part behind the fruit, before painting Lindsay.
        for(let i=1;i<stallEdge.length;i++){
          const [start,a]=stallEdge[i-1], [end,b]=stallEdge[i]
          for(let px=start;px<end;px+=2){
            const w=Math.min(2,end-px), h=round(a+(b-a)*(px-start)/(end-start))-top
            drawPart(key,sx+px-left,sy,w,h,px,top,w,h)
          }
        }
        continue
      }
      if(key==='allen'){
        // Keep the flame moving independently above the fixed wick.
        const flicker=[0,5,2,0,4,1,5,0,2,3,0,5]
        const flame=flicker[Math.floor(t*6+gust(t,x))%flicker.length]
        const left=x-round(anchor[0]*size/192), top=y-round(anchor[1]*size/192)
        const cut=round(36*size/192)
        drawPart(key,flame%3*192,Math.floor(flame/3)*192,192,36,left,top,size,cut)
        drawPart(key,cell%3*192,Math.floor(cell/3)*192+36,192,156,left,top+cut,size,size-cut)
        continue
      }
      const left=x-round(anchor[0]*size/192), top=y-round(anchor[1]*size/192)-lift
      drawPart(key,cell%columns*192,Math.floor(cell/columns)*192,192,192,left,top,size,size)
      if(key==='susan') bubbles(g?t*2.4:t,left,top,size/192)
    }
  }

  function meadow(t) {
    for(let i=0;i<36;i++){
      const u=cycle(t/(8+i%7)+i*.618)
      const x=round((i*97)%345+u*(220+i%5*93)+33*sin(12*u+i))
      const y=round(93+i*47%125+u*(325+i*37%405)+12*sin(18*u))
      ctx.globalAlpha=Math.min(1,u*10,(1-u)*6)
      const w=round(4+3*sin(t*4+i))
      rect(x+1,y+2,w,4,'#ed6995')
      rect(x,y,w,4,'#ffb3cf')
      rect(x+w-2,y-2,3,3,'#fff1fa')
    }
    ctx.globalAlpha=1
    // Small hand-pixelled butterflies over the two flower beds.
    for(const [cx,cy,phase,color] of [[1064,755,0,'#ffce25'],[1510,690,4,'#89efff']]){
      const a=phase ? t*.68+phase : (t-2.2)*2*PI/4.8-PI/2
      const x=round(cx+80*sin(a)+13*sin(3*a))
      const y=round(cy+29*sin(2*a)+7*cos(6*a)+(phase?0:22*sin(a)))
      const spread=[.28,.65,1,.85,.52][Math.floor(t*21+phase)%5]
      const wings=['    ###','  ##+++#',' #+**++#',' #++++#',' #+++#',' #++##',' #+++#','  #++#','   ##']
      const colors={'#':'#492537','+':color,'*':'#fff7cc'}
      for(const d of [-1,1]) {
        wings.forEach((line,row)=>{
          for(let col=0;col<line.length;col++){
            const fill=colors[line[col]]
            if(fill) rect(x+(d<0?-2:1)+d*round(col*spread*2),y+row*2-11,2,2,fill)
          }
        })
      }
      rect(x-1,y-4,2,10,'#42223a')
      rect(x-3,y-6,2,2,'#42223a')
      rect(x+1,y-6,2,2,'#42223a')
    }
  }
  const plate=stage.querySelector('.nameplate')
  const profile=stage.querySelector('.profile')
  const rosterToggle=document.querySelector('#roster-toggle')
  const nav=document.querySelector('.site-nav')
  const panel=document.querySelector('.site-panel')
  const panelTitle=panel.querySelector('#site-panel-title')
  const header=document.querySelector('.site-header')
  const menuToggle=document.querySelector('#menu-toggle')
  const panelBack=panel.querySelector('.panel-back')
  const titles={stories:'世界故事',play:'玩法探索',works:'作品展示',roles:'身份图鉴',guide:'观战指南',offline:'进入剧场'}
  let menuOpen=false
  function setMenu(open){
    menuOpen=open
    if(open)header.setAttribute('data-menu-open','')
    else header.removeAttribute('data-menu-open')
    menuToggle.setAttribute('aria-expanded',String(open))
  }
  function focusNavigation(){
    (menuToggle.offsetWidth?menuToggle:rosterToggle).focus({preventScroll:true})
  }
  menuToggle.addEventListener('click',()=>{cancelTrip();setMenu(!menuOpen);if(menuOpen)chats.end(time)})
  function setPage(page){
    for(const item of nav.querySelectorAll('[data-page]')){
      if(item.dataset.page===page)item.setAttribute('aria-current','page')
      else item.removeAttribute('aria-current')
    }
  }
  const replay=profile.querySelector('.replay-action')
  const portrait=profile.querySelector('.portrait').getContext('2d')
  const names=plate.querySelector('strong'), line=plate.querySelector('span')
  function updatePlate(){
    const hover=pointer?hitTest(pointer.x,pointer.y):null
    world.style.cursor=trip?'crosshair':hover?'pointer':'default'
    const key=hover===chats.active?.key?null:hover??reaction?.key??selected
    const b=key&&visible[key]
    plate.hidden=!b
    if(!b)return
    names.textContent=townProfiles[key].name
    const reacting=reaction?.key===key
    plate.classList.toggle('reacting',reacting)
    line.textContent=reacting?greetings[key].line:''
    plate.style.left=Math.max(7,Math.min(93,(b.left+b.right)/2/1664*100))+'%'
    plate.style.top=Math.max(12,b.top/936*100-1.1)+'%'
  }
  function point(e){
    const r=world.getBoundingClientRect()
    return {x:(e.clientX-r.left)/r.width*1664,y:(e.clientY-r.top)/r.height*936}
  }
  function visitBook(key){
    setMenu(false)
    const file=document.documentElement.dataset.preview==='offline'?'Character-Book.html':'gallery.html'
    location.assign(file+'#'+(key||'joey'))
  }
  rosterToggle.addEventListener('click',()=>visitBook(selected))
  profile.querySelector('.visit-book').addEventListener('click',()=>visitBook(selected))
  function startGreeting(key){
    if(reaction) idleStarts[reaction.key]=time
    reaction={key,start:time}
    render()
  }
  function openProfile(key,keyboard=false){
    cancelTrip()
    const person=townProfiles[key], g=greetings[key], resident=residents.find(r=>r.key===key)
    if(!person||!g||!resident)return
    setMenu(false)
    climate.close();chats.end(time)
    selected=key
    setPage('cast')
    for(const field of ['name','tag','quote','style','likes','dislikes','habit','story']){
      profile.querySelector('#profile-'+field).textContent=person[field]
    }
    profile.style.setProperty('--accent',person.color)
    profile.dataset.side=resident.x>832?'left':'right'
    const cell=resident.cells[0]
    portrait.clearRect(0,0,192,192)
    portrait.imageSmoothingEnabled=false
    portrait.drawImage(sprites[key],cell%resident.columns*192,Math.floor(cell/resident.columns)*192,192,192,0,0,192,192)
    const chat=townChats.find(item=>item[0]===key)
    profile.querySelector('.chat-invite').textContent='和'+townProfiles[chat[1]].name+'聊聊 · '+chat[2]
    replay.textContent='再看一次 · '+g.label
    walkInvite.hidden=!resident.walk
    walkInvite.textContent='带'+person.name+'散步'
    walkHome.hidden=!resident.walk||resident.walk.mode==='idle'||resident.walk.mode==='return'
    profile.hidden=false
    profile.scrollTop=0
    if(keyboard) profile.querySelector('#profile-name').focus({preventScroll:true})
    startGreeting(key)
  }
  function closeProfile(restore=false){
    selected=null
    profile.hidden=true
    if(!panel.open)setPage('home')
    if(restore) focusNavigation()
    updatePlate()
  }
  // The compact HUD overlaps the empty sky without cropping or moving the artboard.
  function goHome(){
    cancelTrip()
    if(panel.open)panel.close()
    chats.end(time);setMenu(false);closeProfile();setPage('home')
  }
  const deferred={works:[],roles:[],play:[[panel.querySelector('.theater-art'),'../stage/lobby-day.webp']]}
  function showPanel(page){
    cancelTrip()
    if(!titles[page])return
    for(const [img,path] of deferred[page]??[])img.src=asset(path)
    delete deferred[page]
    chats.end(time)
    setMenu(false);closeProfile()
    for(const section of panel.querySelectorAll('[data-panel]'))section.hidden=section.dataset.panel!==page
    panelTitle.textContent=titles[page]
    if(!panel.open)panel.showModal()
    const nested=['roles','guide','offline'].includes(page)
    panelBack.hidden=!nested
    setPage(nested?'play':page)
    panel.scrollTop=0
    panelTitle.focus({preventScroll:true})
  }
  function enterTheater(){
    if(window.bitTheater)location.assign(window.bitTheater)
    else if(document.documentElement.dataset.preview||location.protocol==='file:')showPanel('offline')
    else location.assign('/?theater')
  }
  document.querySelector('#brand-home').addEventListener('click',goHome)
  for(const item of nav.querySelectorAll('[data-page]')){
    const page=item.dataset.page
    if(page==='cast')continue
    item.addEventListener('click',()=>page==='home'?goHome():showPanel(page))
  }
  panel.querySelector('.panel-close').addEventListener('click',()=>panel.close())
  panelBack.addEventListener('click',()=>showPanel('play'))
  for(const entry of panel.querySelectorAll('[data-play-page]'))entry.addEventListener('click',()=>showPanel(entry.dataset.playPage))
  panel.addEventListener('close',()=>{setPage(selected?'cast':'home');if(!selected&&menuToggle.offsetWidth)menuToggle.focus({preventScroll:true})})
  panel.addEventListener('click',e=>{if(e.target===panel){
    const r=panel.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close()
  }})
  document.querySelector('#enter-theater').addEventListener('click',enterTheater)
  for(const entry of panel.querySelectorAll('.panel-enter'))entry.addEventListener('click',enterTheater)
  panel.querySelector('.offline-guide').addEventListener('click',()=>showPanel('guide'))
  const roleGrid=panel.querySelector('.role-grid')
  for(const role of townRoles){
    const card=document.createElement('details');card.className='role-card'
    const summary=document.createElement('summary'),image=document.createElement('img'),info=document.createElement('span')
    deferred.roles.push([image,role.image]);image.alt='';image.loading='lazy'
    const name=document.createElement('strong');name.textContent=role.name
    const camp=document.createElement('small');camp.textContent=role.camp
    info.appendChild(name);info.appendChild(camp)
    summary.appendChild(image);summary.appendChild(info)
    const description=document.createElement('p');description.textContent=role.summary
    card.appendChild(summary);card.appendChild(description);roleGrid.appendChild(card)
  }
  // The public world and artwork use the same existing character data and original illustrations.
  const stories=panel.querySelector('.story-list'),gallery=panel.querySelector('.art-grid')
  for(const [key,person] of Object.entries(townProfiles)){
    const entry=document.createElement('details'),summary=document.createElement('summary')
    const tag=document.createElement('small');tag.textContent=person.tag
    summary.textContent=person.name;summary.appendChild(tag)
    const story=document.createElement('p');story.textContent=person.story
    entry.appendChild(summary);entry.appendChild(story);stories.appendChild(entry)
    const art=document.createElement('button');art.type='button'
    const img=document.createElement('img');deferred.works.push([img,person.art]);img.alt=person.name+' · 原创角色立绘';img.loading='lazy'
    const name=document.createElement('span');name.textContent=person.name
    art.appendChild(img);art.appendChild(name)
    art.addEventListener('click',()=>{panel.close();openProfile(key,true)})
    gallery.appendChild(art)
  }
  setPage('home')
  profile.querySelector('.close').addEventListener('click',()=>closeProfile(true))
  replay.addEventListener('click',()=>{if(selected)startGreeting(selected)})
  world.addEventListener('pointermove',e=>{pointer=point(e);updatePlate()})
  world.addEventListener('pointerleave',()=>{pointer=null;updatePlate()})
  world.addEventListener('click',e=>{
    setMenu(false)
    climate.close()
    const p=point(e)
    if(trip){chooseSpot(p);return}
    const key=hitTest(p.x,p.y)
    if(key)openProfile(key)
    else {closeProfile()}
  })

  let time=0, previous=0, request=0, timer
  let paused=matchMedia('(prefers-reduced-motion: reduce)').matches
  function prepareChat(){
    cancelTrip()
    reaction=null;pointer=null
    setMenu(false);closeProfile()
  }
  chats.bind(()=>time,render,prepareChat)
  profile.querySelector('.chat-invite').onclick=()=>{
    const key=selected
    prepareChat();chats.begin(time,key);render()
  }
  let trip=null
  const walkInvite=profile.querySelector('.walk-invite'),walkHome=profile.querySelector('.walk-home')
  const guide=stage.querySelector('#walk-guide'),notice=guide.querySelector('span')
  const autoWalk=stage.querySelector('#auto-walk')
  autoWalk.checked=true
  autoWalk.onchange=()=>{walks.automatic=autoWalk.checked;render()}
  stage.querySelector('#return-all').onclick=()=>{
    walks.reset();climate.close()
    if(paused){paused=false;sync()}else render()
  }
  function cancelTrip(){
    trip=null;guide.hidden=true
  }
  function chooseSpot(p){
    if(!trip)return
    if(!walks.send(trip,p)){
      notice.textContent=isGround(p)?'这里太挤，换个空位吧':'请点广场或草地'
      return
    }
    cancelTrip()
    pointer=null
    if(paused){paused=false;sync()}else render()
  }
  walkInvite.onclick=()=>{
    const key=selected
    prepareChat();climate.close()
    trip=key
    guide.hidden=false
    notice.textContent='点空地，让'+townProfiles[key].name+'走过去'
    guide.querySelector('#suggest').focus({preventScroll:true})
    render()
  }
  guide.querySelector('#suggest').onclick=()=>{
    for(const [x,y] of walkers[trip].stops){
      chooseSpot({x,y})
      if(!trip)break
    }
  }
  guide.querySelector('#cancel-walk').onclick=()=>{cancelTrip();render()}
  walkHome.onclick=()=>{
    walks.home(selected);prepareChat()
    if(paused){paused=false;sync()}else render()
  }
  function drawRoute(){
    if(trip){
      const p=residents.find(p=>p.key===trip)
      for(let i=0;i<22;i++){
        const a=(i/22+time*.1)*2*PI
        rect(p.x+cos(a)*59,p.y+sin(a)*17,9,5,'#ffed85')
      }
    }
    for(const p of residents){
      const w=p.walk
      if(!w?.manual||w.mode!=='out')continue
      let prev=p
      for(const goal of w.steps){
        const len=Math.hypot(goal.x-prev.x,goal.y-prev.y)
        for(let i=12;i<len;i+=20){
          const x=prev.x+(goal.x-prev.x)*i/len,y=prev.y+(goal.y-prev.y)*i/len
          rect(x-4,y-3,8,6,'#8a532f');rect(x-3,y-3,6,4,'#ffed91')
        }
        prev=goal
      }
      const {x,y}=prev
      rect(x-10,y-3,20,5,'#9b663b');rect(x-2,y-40,5,41,'#63382c')
      rect(x+3,y-39,23,16,'#844026');rect(x+3,y-38,21,12,'#f5693a')
      rect(x+3,y-38,21,3,'#ffdc65')
    }
  }
  const climate=createClimate(stage,ctx,rect,render)
  function render(){
    const weights=climate.update(time)
    chats.tick(time,!!selected||!!reaction||panel.open||menuOpen||!!trip,paused)
    const held=[selected,reaction?.key,chats.active?.chat[0],chats.active?.chat[1]]
    walks.tick(time,held,!!trip||panel.open||menuOpen)

    ctx.clearRect(0,0,1664,936)
    // The scene is complete even if the host drops the CSS background.
    ctx.globalAlpha=1
    ctx.drawImage(sprites.base,0,0,1664,936)
    sky(time)
    water(time)
    bunting(time)
    grass(time)
    climate.lightScene(time,weights)
    drawRoute()
    drawResidents(time)
    meadow(time)
    climate.finish(time)
    if(chats.active){
      const {key,start}=chats.active
      if(time-start<greetings[key].duration)reactionEffect(key,time-start)
    }
    if(reaction)reactionEffect(reaction.key,paused ? .55 : time-reaction.start)
    updatePlate()
  }
  function frame(now) {
    if(now-previous>=1000/30-1 || !previous){
      if(previous) time+=Math.min(.1,(now-previous)/1000)
      previous=now
      render()
    }
    if(!paused && !document.hidden) request=requestAnimationFrame(frame)
  }
  function reveal(){
    stage.classList.remove('quiet')
    clearTimeout(timer)
    if(!paused) timer=setTimeout(()=>stage.classList.add('quiet'),1600)
  }
  function sync(){
    cancelAnimationFrame(request)
    previous=0
    button.textContent=paused?'▶':'Ⅱ'
    button.ariaLabel=paused?'播放动画':'暂停动画'
    button.title=button.ariaLabel+'（空格）'
    reveal()
    frame(performance.now())
  }
  button.onclick=()=>{ paused=!paused; sync() }
  window.addEventListener('keydown',e=>{
    if(panel.open)return
    if(trip&&e.key==='Escape'){cancelTrip();render();return}
    if(e.key==='Escape'&&!climate.panel.hidden){climate.close();return}
    if(e.key==='Escape'){
      if(!profile.hidden)closeProfile(true)
      else if(menuOpen){setMenu(false);menuToggle.focus({preventScroll:true})}
      else if(chats.active){chats.end(time);render()}
      return
    }
    if(e.code==='Space' && !e.repeat && !e.target?.closest?.('button,input,select,textarea,a,[contenteditable]')){
      e.preventDefault();button.click()
    }
  })
  stage.addEventListener('pointermove',reveal)
  stage.addEventListener('pointerdown',reveal)
  document.addEventListener('visibilitychange',sync)
  sync()
  mountDirectory(townMotion,townProfiles,sprites,visitBook)
  stage.classList.add("ready")
}

window.townReady=startTown().catch(error=>{
  console.error(error)
  document.querySelector('main').querySelector('#loading-label').textContent='小镇加载失败，请重试或先浏览图鉴'
})
