import {walkers} from './walking.js'
import {drawGait} from './gait.js'
import {townProfiles} from './profiles.js'
import {townMotion,greetings} from './motion.js'
import {showDesign} from './design.js'
import {asset as src} from './resources.js'

(()=>{
  const $=s=>document.querySelector(s)
  const keys=Object.keys(townProfiles), sheets={}, links={}
  const tabs=[...document.querySelectorAll('.tabs button')]
  const zoom=$('dialog'), reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let speed=1,pinned=false,key, character, motion, action="idle", mode=0, step=0, playing=!reduced.matches, timer
  function draw(canvas,id,cell,walking=false){
    const img=sheets[id],ctx=canvas.getContext('2d')
    ctx.clearRect(0,0,192,192)
    if(!img||!img.complete||!img.naturalWidth)return
    const cols=img.naturalWidth/192
    ctx.imageSmoothingEnabled=false
    if(walking){
      const rig=walkers[id], [x,y]=character.anchor
      // Keep Bella's hat inside the 192 px player at the apex, pivoting at her feet.
      const size=id==='bella'?164:192
      drawGait({key:id,x,y,anchor:character.anchor,columns:cols,size,walk:{travel:cell*rig.stride/8}},
        (_,sx,sy,sw,sh,dx,dy,dw,dh)=>{if(dh>0)ctx.drawImage(img,sx,sy,sw,sh,dx,dy,dw,dh)})
      return
    }
    ctx.drawImage(img,cell%cols*192,Math.floor(cell/cols)*192,192,192,0,0,192,192)
  }
  function thumbnail(id,cell,walking=false){
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=192
    draw(canvas,id,cell,walking)
    return canvas
  }
  function showStep(){
    clearTimeout(timer)
    const cell=motion.cells[step]
    draw($('#mini'),key,cell,action==='walk')
    draw($('#current'),key,cell,action==='walk')
    const pin=$('#pin'),[x,y]=character.anchor
    pin.hidden=mode!==3||!pinned
    pin.style.left=x/192*100+'%';pin.style.top=y/192*100+'%'
    $('#anchor').textContent=pinned?'锚点 '+x+', '+y:'脚底锚点'
    $('#anchor').setAttribute('aria-pressed',String(pinned))
    if(mode===3){
      draw($('#sprite'),key,cell,action==='walk')
      if(zoom.open)draw($('dialog canvas'),key,cell,action==='walk')
      const frames=[...$('.film').children]
      frames.forEach(button=>button.setAttribute('aria-pressed',String(action!=='idle'?button===frames[step]:+button.dataset.cell===cell)))
      $('output').textContent=((action!=='idle'?step:frames.findIndex(b=>+b.dataset.cell===cell))+1)+' / '+frames.length+' 帧'
    }
    $('#pause').textContent=playing?'暂停':'播放'
    if(playing&&!document.hidden){
      const delay=motion.ends[step]-(motion.ends[step-1]??0)
      timer=setTimeout(()=>{step=(step+1)%motion.cells.length;showStep()},delay*1000/speed)
    }
  }
  function sequence(next){
    const g=greetings[key], rig=walkers[key]
    $('#walk').hidden=!rig||$('#hello').hidden
    action=next==='walk'&&$('#walk').hidden?'idle':next
    if(action==='walk'){
      const cells=Array.from({length:8},(_,i)=>i)
      motion={cells,ends:cells.map(i=>(i+1)*rig.stride/rig.speed/8)}
    }else if(action==='hello'){
      motion={cells:g.poses,ends:g.poses.map((_,i)=>g.duration*(i+1)/g.poses.length)}
    }else motion=character
    $('#hello').textContent=g.label
    for(const id of ['hello','idle','walk'])$('#'+id).setAttribute('aria-pressed',String(action===id))
    step=0
    const cells=action!=='idle'?motion.cells:[...new Set(motion.cells)]
    $('.film').replaceChildren(...cells.map((cell,i)=>{
      const b=document.createElement('button')
      b.dataset.cell=cell
      b.setAttribute('aria-label','查看第 '+(i+1)+' 帧')
      b.append(thumbnail(key,cell,action==='walk'))
      b.onclick=()=>{playing=false;step=action!=='idle'?i:motion.cells.indexOf(cell);showStep()}
      return b
    }))
    showStep()
  }
  function version(n){
    mode=n
    tabs.forEach((tab,i)=>tab.setAttribute('aria-pressed',String(i===n)))
    const img=$('#art')
    img.hidden=n===3
    $('#sprite').hidden=$('#player').hidden=n!==3
    if(n!==3){
      img.alt=townProfiles[key].name+' · '+tabs[n].textContent
      img.src=src([townProfiles[key].art,'../cast/'+key+'-idle-bust.webp','../cast/'+key+'-night.webp'][n])
    }
    showStep()
  }
  const originals={},fileInput=$('#studio')
  let revision=0
  function restore(){
    revision++
    if(originals[key])sheets[key]=originals[key]
    character=townMotion.find(r=>r.key===key)
    $('#hello').hidden=false
    $('#restore').hidden=true
    $('#status').textContent=''
    fileInput.value=''
  }
  $('#restore').onclick=()=>{restore();sequence('idle')}
  fileInput.onchange=async()=>{
    const token=++revision
    const files=Array.from(fileInput.files)
    try{
      const json=files.find(f=>f.name.endsWith('.json'))
      if(!json||json.size>65536)throw Error()
      const data=JSON.parse(await json.text())
      const png=files.find(f=>f.name===data.image&&f.name.endsWith('.png'))
      if(!png||png.size>8000000)throw Error()
      const {columns,rows,order}=data.grid
      const {x,y}=data.anchors.ground
      const cells=data.cells??data.durationsMs.map((_,i)=>i)
      if(data.schemaVersion!==1||data.characterKey!==key||data.style!=='pixel'||data.action!=='idle'||
        data.frameSize.width!==192||data.frameSize.height!==192||order!=='row-major'||data.loop!==true||
        ![columns,rows].every(v=>Number.isInteger(v)&&v>=1&&v<=16)||
        ![x,y].every(v=>Number.isFinite(v)&&v>=0&&v<=192)||
        !Array.isArray(cells)||!cells.length||cells.length>512||cells.length!==data.durationsMs.length||
        !cells.every(v=>Number.isInteger(v)&&v>=0&&v<columns*rows)||
        !data.durationsMs.every(v=>Number.isInteger(v)&&v>0&&v<=60000))throw Error()
      const img=new Image(),url=URL.createObjectURL(png)
      try{img.src=url;await img.decode()}finally{URL.revokeObjectURL(url)}
      if(token!==revision)return
      if(img.naturalWidth!==192*columns||img.naturalHeight!==192*rows)throw Error()
      let t=0
      originals[key]??=sheets[key]
      sheets[key]=img
      character={key,columns,anchor:[x,y],cells,ends:data.durationsMs.map(ms=>(t+=ms)/1000)}
      $('#hello').hidden=true
      $('#restore').hidden=false
      $('#status').textContent='本地预览 · '+cells.length+' 个节拍 · '+t+' ms'
      playing=!reduced.matches
      sequence('idle')
    }catch{
      if(token===revision)$('#status').textContent='请同时选择当前角色的 v1 待机 JSON 和对应的 192 像素分帧 PNG。'
    }
  }
  function select(){
    restore()
    key=keys.includes(location.hash.slice(1))?location.hash.slice(1):'joey'
    loadSheet(key)
    const p=townProfiles[key]
    character=townMotion.find(r=>r.key===key)
    for(const id of keys){
      if(id===key)links[id].setAttribute('aria-current','page')
      else links[id].removeAttribute('aria-current')
    }
    document.title=p.name+' · 角色图鉴 · 比特灵感'
    $('h2').textContent=p.name
    $('blockquote').textContent='「'+p.quote+'」'
    for(const field of ['tag','style','likes','dislikes','habit','story'])$('#'+field).textContent=p[field]
    if(zoom.open)zoom.close()
    showDesign(key,src,$)
    sequence(action)
    version(mode)
  }
  for(const id of keys){
    const a=links[id]=document.createElement('a')
    a.href='#'+id
    const first=townMotion.find(r=>r.key===id).cells[0]
    const icon=window.bitAssets?.['icon/'+id]
    const pic=icon?document.createElement('img'):thumbnail(id,first)
    if(icon){pic.src=icon;pic.alt=''}
    a.append(pic,townProfiles[id].name)
    $('nav').append(a)
    if(!icon)loadSheet(id)
  }
  function loadSheet(id){
    if(sheets[id])return
    const img=sheets[id]=new Image()
    const pic=links[id].firstChild
    img.onerror=()=>{
      delete sheets[id]
      if(id===key)$('#status').textContent='动画加载失败，请刷新页面重试。'
    }
    img.onload=()=>{
      if(pic.getContext)draw(pic,id,townMotion.find(r=>r.key===id).cells[0])
      if(key===id&&sheets[id]===img){
        for(const b of $('.film').children)draw(b.firstChild,key,+b.dataset.cell,action==='walk')
        showStep()
      }
    }
    img.src=src('characters/'+id+'/idle.png')
  }
  function move(dir){location.hash=keys[(keys.indexOf(key)+dir+keys.length)%keys.length]}
  $('#prev').onclick=()=>move(-1)
  $('#next').onclick=()=>move(1)
  tabs.forEach((t,i)=>t.onclick=()=>version(i))
  $('#pixel').onclick=()=>{version(3);$('figure').scrollIntoView({block:'nearest'})}
  for(const [id,dir] of [['#back',-1],['#forth',1]])$(id).onclick=()=>{
    playing=false;step=(step+dir+motion.cells.length)%motion.cells.length;showStep()
  }
  $('#rate').onclick=()=>{speed=speed===2?.5:speed*2;$('#rate').textContent=speed+'×';showStep()}
  $('#anchor').onclick=()=>{pinned=!pinned;showStep()}
  $('#pause').onclick=()=>{playing=!playing;showStep()}
  $('#hello').onclick=()=>{playing=!reduced.matches;sequence('hello')}
  $('#walk').onclick=()=>{playing=!reduced.matches;sequence('walk')}
  $('#idle').onclick=()=>{playing=!reduced.matches;sequence('idle')}
  $('#zoom').onclick=()=>{
    $('#face-view').hidden=true
    const img=$('dialog img')
    img.hidden=mode===3
    $('dialog canvas').hidden=mode!==3
    if(mode!==3){img.src=$('#art').src;img.alt=$('#art').alt}
    zoom.showModal();showStep()
  }
  $('.close').onclick=()=>zoom.close()
  zoom.onclick=e=>{if(e.target===zoom)zoom.close()}
  window.addEventListener('hashchange',select)
  document.addEventListener('visibilitychange',showStep)
  window.addEventListener('keydown',e=>{
    if(e.target?.closest?.('audio,input,select')||zoom.open||e.ctrlKey||e.metaKey||e.altKey)return
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}
  })
  select()
})()
