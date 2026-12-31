const $=selector=>document.querySelector(selector)
const pieces=['粒子潮汐','相位潮汐','引力回声']
const initial=0
let selected=0
$('#prev').onclick=()=>choose((selected+2)%3)
$('#next').onclick=()=>choose((selected+1)%3)
const control=mountField($('#field'),initial)
function choose(i){
  selected=i
  $('#count').textContent='0'+(i+1)
  $('#scene').textContent=pieces[i]
  $('.chooser').style.setProperty('--slide',i)
  control.select(i)
  $('#field').setAttribute('aria-label',pieces[i]+' · 互动生成艺术作品')
}
choose(initial)
for(const [i,name] of pieces.entries()){
  const link=document.createElement('button')
  link.className='row'
  link.innerHTML='<small class="meta">FIG. 0'+(i+1)+'</small><span>'+name+'</span><small class="meta">['+['TIDE','WAVE','ORBIT'][i]+']</small><svg class="icon" aria-hidden="true"><use href="#ne"/></svg>'
  link.onclick=()=>{choose(i);window.scrollTo(0,0)}
  $('#experiments').append(link)
}
const setMenu=open=>{
  $('#nav').classList.toggle('open',open)
  $('#menu').setAttribute('aria-expanded',String(open))
  $('#menu').setAttribute('aria-label',open?'收起菜单':'菜单')
}
$('#menu').onclick=()=>setMenu(!$('#nav').classList.contains('open'))
$('#nav').onclick=()=>setMenu(false)
const modal=$('dialog'),detail=$('#detail')
addEventListener('keydown',e=>{
  if(modal.open)return
  if(e.key==='Escape')setMenu(false)
})
const sheet=new Image(),crab=$('#crab')
function paint(canvas,n){
  const ctx=canvas.getContext('2d')
  ctx.clearRect(0,0,192,192)
  if(sheet.naturalWidth)ctx.drawImage(sheet,n%3*192,Math.floor(n/3)*192,192,192,0,0,192,192)
}

const layouts=[...document.querySelectorAll('.layout button')]
layouts.forEach((b,i)=>b.onclick=()=>{
  layouts.forEach(btn=>btn.setAttribute('aria-pressed',String(btn===b)))
  $('.projects').classList.toggle('compact',i===1)
})
let idleTimer,step=0,playing=!control.paused
const frames=Array.from({length:6},(_,i)=>{
  const btn=document.createElement('button')
  btn.setAttribute('aria-label','查看第'+(i+1)+'帧')
  btn.innerHTML='<canvas width="192" height="192"></canvas>'
  btn.onclick=()=>{playing=false;step=i;idle()}
  $('.timeline').append(btn)
  return btn
})
function idle(){
  clearTimeout(idleTimer)
  paint(crab,step)
  $('#frameNo').textContent='0'+(step+1)+'　/　06'
  $('#run').classList.toggle('running',playing)
  $('#run').setAttribute('aria-label',playing?'暂停乔伊动画':'播放乔伊动画')
  frames.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===step)))
  if(playing)idleTimer=setTimeout(()=>{step=(step+1)%6;idle()},[1550,390,270,400,150,2040][step])
}
function startPreview(){playing=!playing;idle()}
$('#run').onclick=startPreview
sheet.onload=()=>{frames.forEach((b,i)=>paint(b.firstChild,i));idle()}
sheet.src='@@crab@@'
const screens={
  reel:['BIT INSPIRATION   /   00:12','工作室短片','<div class="film"><div>从一粒光开始<i></i></div><div><canvas width="192" height="192" id="movieCrab"></canvas>遇见乔伊</div><div class="village">走进十二位居民的世界</div><div>比特灵感<i></i></div></div><button id="again">重新播放 ↻</button>'],
  studio:['02  /  CHARACTER STUDIO','角色工作室','<p>把一位角色的立绘、表情、动画和声音放在一起，让同一位居民可以走进不同的故事。这是制作工具的概念预览。</p><h3>乔伊的六帧待机动画</h3><canvas id="inspect" width="192" height="192" style="display:block;margin:auto;max-width:100%;image-rendering:pixelated"></canvas><div class="row"><button id="lastFrame">← 上一帧</button><output></output><button id="nextFrame">下一帧 →</button></div>'],
  making:['DESIGN  /  01','为什么乔伊要背着一个家？','<p>乔伊喜欢收集小东西。起初，这只是角色档案里的一句话。后来，我们想让人隔着整座广场，也能一眼认出这个小小的收藏家。</p><p>于是有了背上的螺旋贝壳。长着两只小钳子的乔伊，每走一步都带着他的收藏。把他缩到一枚小小的像素头像，最先看见的依然是那道弧线。</p><button data-view="studio">查看乔伊的动画帧 ↗</button>'],
  motion:['CODE  /  02','从一条线开始，画出流动的粒子','<p>把鼠标划过首页右侧的波浪，粒子会沿途散开。停住一秒，它们就会聚成 BIT。再动一动鼠标，字母会慢慢融回波浪。手机上可以按住一秒，再松手。</p><p>我们沿曲线布置密集的点，让它们看起来像一根连续的线。越接近右侧，点之间的距离越大，运动也越自由。切换作品时，同一批光点会逐渐找到它们在下一个形态里的位置。</p><button id="playArt">回到首屏体验 ↗</button>'],
  contact:['GET IN TOUCH','联系我们','<p>这里可以先整理一份合作想法。预览版尚未接入工作室邮箱，文字只保留在本页，不会发送。</p><textarea aria-label="合作想法" placeholder="想一起做什么？"></textarea><button id="copy">复制合作草稿 ↗</button><span id="feedback" role="status"></span>']
}
let draft=''
function openView(view){
  const [tag,title,content]=screens[view]
  $('#label').textContent=tag
  detail.innerHTML='<h2 id="modal-title">'+title+'</h2>'+content
  if(view==='studio'){
    let n=step
    function show(delta){
      n=(6+n+delta)%6;paint($('#inspect'),n);$('#detail output').textContent='0'+(n+1)+' / 06'
    }
    $('#lastFrame').onclick=()=>show(-1);$('#nextFrame').onclick=()=>show(1);show(0)
  }
  if(view==='motion')$('#playArt').onclick=()=>{modal.close();choose(0);window.scrollTo(0,0)}
  if(view==='contact'){
    const box=$('textarea')
    box.value=draft;box.oninput=()=>draft=box.value
    $('#copy').onclick=async()=>{
      const msg=$('#feedback')
      if(!draft.trim()){box.focus();msg.textContent='请先填写内容';return}
      try{await navigator.clipboard.writeText(draft);msg.textContent='已复制'}
      catch{box.select();msg.textContent=document.execCommand('copy')?'已复制':'已选中，请手动复制'}
    }
  }
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-view],.contact')
  if(b)openView(b.dataset.view||'contact')
})
$('#close').onclick=()=>modal.close()
modal.onclick=e=>{if(e.target===modal)modal.close()}

// Materialize the offline product only after entry.
const townPage=$('#townPage'),worldFrame=$('#townPage iframe')
let pages
function showTownPage(person){
  if(!pages)pages=JSON.parse($('#worlds').textContent)
  worldFrame.srcdoc=person
    ?pages[1].replace('<title>',()=>'<scr'+'ipt>location.hash='+JSON.stringify(person)+'<\/script><title>')
    :pages[0]
}
worldFrame.addEventListener('load',()=>{
  const doc=worldFrame.contentDocument
  doc?.querySelectorAll('a[href="Bit-Inspiration.html"],a[href="Character-Book.html"]').forEach(a=>{
    a.onclick=e=>{e.preventDefault();showTownPage(a.getAttribute('href')==='Character-Book.html'?'joey':null)}
  })
})
function routeTown(){
  if(location.hash==='#town'){
    townPage.hidden=false
    showTownPage()
    $('#townPage a').focus({preventScroll:true})
  }else if(!townPage.hidden){
    townPage.hidden=true
    worldFrame.removeAttribute('srcdoc')
    $('.town-entry a').focus({preventScroll:true})
  }
}
window.addEventListener('hashchange',routeTown)
routeTown()

let reelTimer
$('#reel').onclick=()=>{
  openView('reel')
  const show=()=>{
    clearInterval(reelTimer)
    const film=$('.film')
    film.classList.remove('running')
    void film.offsetWidth
    film.classList.add('running')
    const start=performance.now()
    const actor=$('#movieCrab')
    reelTimer=setInterval(()=>{
      const elapsed=performance.now()-start
      paint(actor,Math.floor(elapsed/280)%6)
      if(elapsed>12000)clearInterval(reelTimer)
    },80)
  }
  $('#again').onclick=show
  show()
}
modal.addEventListener('close',()=>clearInterval(reelTimer))
