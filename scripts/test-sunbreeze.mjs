// Offline integration regression: actual embedded RGBA pixels, mocked DOM/Canvas/time.
// This tests the shipped script and hit-testing, not browser layout or GPU rendering.
import assert from 'node:assert/strict'
import {townProfiles as people,townRoles as roles} from '../client/public/sunbreeze-town/profiles.js'
import {townChats as lines} from '../client/public/sunbreeze-town/encounters.js'
import {readFileSync,existsSync} from 'node:fs'
import {hitMask} from '../client/public/sunbreeze-town/hit-masks.js'
import {townMotion} from '../client/public/sunbreeze-town/motion.js'
import {inflateSync} from 'node:zlib'
import vm from 'node:vm'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root))
const html=read('generated_images/sunbreeze-town/Bit-Inspiration.html').toString()
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1])
assert.equal(scripts.length,2)
assert(!/(?:src|href)="(?!data:|Bit-Inspiration.html"|Character-Book.html")/.test(html),'external dependency')
const allAssets=JSON.parse(scripts[0].split('window.bitAssets=')[1])
const assets=Object.fromEntries(Object.entries(allAssets).filter(([k])=>k.endsWith('.png')))
const imageByURI=new Map(Object.entries(assets).map(([name,uri])=>[uri,name]))
assert.equal(imageByURI.size,21)
for(const [uri,name] of imageByURI)assert(Buffer.from(uri.split(',')[1],'base64').equals(read('client/public/sunbreeze-town/'+name)),name)
if(existsSync(new URL('generated_images/sunbreeze-town/market-twelve.gif',root)))assert(Buffer.from(html.match(/src="data:image\/gif;base64,([^"]+)"/)[1],'base64').equals(read('generated_images/sunbreeze-town/market-twelve.gif')))
const decoded=new Map()
function png(name,uri){
  if(decoded.has(name))return decoded.get(name)
  const b=Buffer.from(uri.split(',')[1],'base64'), width=b.readUInt32BE(16), height=b.readUInt32BE(20)
  const obj={width,height}
  if(name.startsWith('characters/')){
    assert.deepEqual([...b.subarray(24,29)],[8,6,0,0,0])
    let offset=8, parts=[]
    while(offset<b.length){const len=b.readUInt32BE(offset),type=b.toString('ascii',offset+4,offset+8);if(type==='IDAT')parts.push(b.subarray(offset+8,offset+8+len));offset+=len+12}
    const raw=inflateSync(Buffer.concat(parts)),stride=4*width,rgba=new Uint8Array(stride*height)
    const paeth=(a,b,c)=>{let p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c}
    for(let y=0;y<height;y++){
      const f=raw[y*(stride+1)]
      for(let x=0;x<stride;x++){
        const i=y*stride+x,a=x>=4?rgba[i-4]:0,b=y?rgba[i-stride]:0,c=x>=4&&y?rgba[i-stride-4]:0
        rgba[i]=raw[y*(stride+1)+x+1]+[0,a,b,(a+b)>>1,paeth(a,b,c)][f]
      }
    }
    obj.rgba=rgba
  }
  decoded.set(name,obj);return obj
}
for(const resident of townMotion){
  const path='characters/'+resident.key+'/idle.png'
  const {rgba,width,height}=png(path,assets[path])
  const mask=hitMask(resident)
  assert.equal(mask.width,width)
  assert.equal(mask.alpha.length,width*height)
  for(let i=0;i<mask.alpha.length;i++){
    if((rgba[4*i+3]>=128)!==(mask.alpha[i]>=128))assert.fail(path+' hit mismatch at '+i)
  }
}
console.log('All 82 frame silhouettes match source alpha with Canvas readback disabled')
class Element{
  constructor(){this.hidden=false;this.children=[];this.events={};this.dataset={};this.style={setProperty(k,v){this[k]=v}};this.attrs={};this.classes=new Set();this.classList={add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k)};this.map=new Map()}
  querySelector(s){if(s==='button'&&this.children.length)return this.children[0];if(!this.map.has(s))this.map.set(s,new Element());return this.map.get(s)}
  addEventListener(k,fn){(this.events[k]??=[]).push(fn)}
  dispatch(k,e={}){for(const fn of this.events[k]??[])fn(e);this['on'+k]?.(e)}
  click(){this.dispatch('click')}
  appendChild(e){this.children.push(e)}
  setAttribute(k,v){this.attrs[k]=v}
  removeAttribute(k){delete this.attrs[k]}
  querySelectorAll(s){return this.map.get(s)??[]}
  showModal(){this.open=true}
  close(){this.open=false;this.dispatch('close')}
  focus(){this.focused=true}
  getBoundingClientRect(){return {left:10,top:20,width:832,height:468}}
}
function canvas(){
  const el=new Element(),ops=[]
  const ctx={ops,save(){},scale(){},translate(){},restore(){},globalAlpha:1,clearRect(){ops.length=0},drawImage(img,...args){ops.push({img,args});this.last=img},fillRect(...args){ops.push({fill:this.fillStyle,args})},getImageData(){throw new DOMException('Tainted canvas','SecurityError')}}
  el.getContext=()=>ctx;return el
}
async function run(reduced=false,missing=false){
  const stage=new Element(),world=canvas(),profile=stage.querySelector('.profile'),plate=stage.querySelector('.nameplate'),roster=stage.querySelector('.roster'),grid=roster.querySelector('.roster-grid')
  profile.hidden=plate.hidden=roster.hidden=true
  profile.map.set('.portrait',canvas());stage.map.set('.world',world)
  const doc=new Element(),win=new Element();doc.map.set('main',stage);doc.createElement=type=>type==='canvas'?canvas():new Element()
  const nav=doc.querySelector('.site-nav'),panel=doc.querySelector('.site-panel')
  panel.open=false
  const navItems=['home','cast','stories','play','works'].map(page=>{const e=new Element();e.dataset.page=page;return e})
  nav.map.set('[data-page]',navItems)
  doc.map.set('#roster-toggle',navItems[1])
  const sections=['stories','play','works','roles','guide','offline'].map(page=>{const e=new Element();e.dataset.panel=page;e.hidden=true;return e})
  panel.map.set('[data-panel]',sections)
  panel.map.set('.panel-enter',[new Element(),new Element()])
  const roleLinks=['roles','guide'].map(page=>{const e=new Element();e.dataset.playPage=page;return e})
  panel.map.set('[data-play-page]',roleLinks)
  doc.documentElement={dataset:{preview:'offline'}}
  let target=null
  const location={protocol:'file:',assign:url=>{target=url}}
  let next=null,now=1
  class Image{async decode(){if(missing&&this.src===assets['environment/sky.png'])throw Error('test failure');this.name=imageByURI.get(this.src);assert(this.name);Object.assign(this,png(this.name,this.src))}}
  const env=vm.createContext({atob,document:doc,window:win,location,Image,matchMedia:()=>({matches:reduced,addEventListener(){}}),performance:{now:()=>now},requestAnimationFrame:fn=>(next=fn,1),cancelAnimationFrame:()=>{next=null},setTimeout:()=>1,clearTimeout(){}})
  vm.runInContext(scripts[0],env)
  vm.runInContext(scripts[1],env)
  await win.townReady
  if(missing){
    assert(!stage.classes.has('ready'))
    assert.match(stage.querySelector('#loading-label').textContent,/失败/)
    return
  }
  if(reduced){
    const buttons=doc.querySelector('.directory-grid').children
    assert.equal(buttons.length,12)
    buttons[0].click()
    assert.equal(target,'Character-Book.html#tracy')
    target=null
  }
  assert(stage.classes.has('ready'));assert.equal(grid.children.length,0)
  const first=world.getContext().ops[0]
  assert.equal(first.img.name,'backgrounds/seaside-market.png')
  assert.deepEqual(first.args,[0,0,1664,936])
  const day=stage.querySelector('#daytime'),weather=stage.querySelector('#weather')
  for(let i=0;i<4;i++)for(let j=0;j<4;j++){
    day.value=String(i);weather.value=String(j);day.onchange()
    assert.equal(stage.querySelector('#forecast').textContent,['清晨','正午','黄昏','夜晚'][i]+' · '+['晴天','阴天','小雨','飘雪'][j]+' ▾')
  }
  day.value=weather.value='auto';weather.onchange()
  assert.equal(panel.querySelector('.role-grid').children.length,8)
  assert(!panel.querySelector('.theater-art').src)
  for(const role of roles){
    assert(Buffer.from(allAssets[role.image].split(',')[1],'base64').equals(read('client/public/cards/'+role.key+'.webp')))
  }
  const active=()=>navItems.filter(e=>e.attrs['aria-current']==='page').map(e=>e.dataset.page)
  assert.deepEqual(active(),['home'])
  for(const key of ['stories','play','works']){
    navItems.find(e=>e.dataset.page===key).click()
    assert(panel.open,key);assert.deepEqual(active(),[key])
    assert.deepEqual(sections.filter(e=>!e.hidden).map(e=>e.dataset.panel),[key])
    panel.querySelector('.panel-close').click();assert(!panel.open);assert.deepEqual(active(),['home'])
  }
  navItems.find(e=>e.dataset.page==='play').click()
  for(const link of roleLinks){
    link.click();assert.deepEqual(active(),['play'])
    assert.deepEqual(sections.filter(e=>!e.hidden).map(e=>e.dataset.panel),[link.dataset.playPage])
    assert.equal(panel.querySelector('.panel-back').hidden,false)
    panel.querySelector('.panel-back').click()
    assert.deepEqual(sections.filter(e=>!e.hidden).map(e=>e.dataset.panel),['play'])
  }
  doc.querySelector('#enter-theater').click();assert(panel.open)
  assert.deepEqual(sections.filter(e=>!e.hidden).map(e=>e.dataset.panel),['offline'])
  assert.equal(target,null)
  panel.querySelector('.offline-guide').click()
  assert.deepEqual(sections.filter(e=>!e.hidden).map(e=>e.dataset.panel),['guide'])
  panel.close()
  doc.documentElement.dataset.preview='';location.protocol='https:'
  doc.querySelector('#enter-theater').click();assert.equal(target,'/?theater')
  doc.documentElement.dataset.preview='offline';location.protocol='file:'
  doc.querySelector('#brand-home').click();assert.deepEqual(active(),['home'])
  assert(panel.querySelector('.theater-art').src.startsWith('data:image/webp'))
  assert.equal(panel.querySelector('.story-list').children.length,12)
  assert.equal(panel.querySelector('.art-grid').children.length,12)
  for(const [key,person] of Object.entries(people)){
    assert(Buffer.from(allAssets[person.art].split(',')[1],'base64').equals(read('client/public/cast/gallery/'+key+'.webp')))
  }
  const menu=doc.querySelector('#menu-toggle'),header=doc.querySelector('.site-header')
  menu.click();assert.equal(menu.attrs['aria-expanded'],'true');assert.equal(header.attrs['data-menu-open'],'')
  win.dispatch('keydown',{key:'Escape'});assert.equal(menu.attrs['aria-expanded'],'false')
  menu.click();navItems.find(e=>e.dataset.page==='stories').click()
  assert.equal(menu.attrs['aria-expanded'],'false');panel.close()
  navItems.find(e=>e.dataset.page==='works').click()
  panel.querySelector('.art-grid').children[5].click()
  assert(!panel.open);assert(!profile.hidden);assert.equal(profile.querySelector('#profile-name').textContent,people.joey.name)
  doc.querySelector('#brand-home').click();assert(profile.hidden)
  if(!reduced)for(let i=0;i<30;i++){const fn=next;next=null;now+=100;fn(now)}
  const tick=(n=1)=>{for(let i=0;i<n;i++){assert(next,'missing animation frame');const fn=next;next=null;now+=100;fn(now)}}
  const parts=()=>world.getContext().ops.filter(o=>o.img?.name?.startsWith('characters/'))
  const keyOf=o=>o.img.name.split('/')[1]
  const opaque=(part,x,y)=>{
    const [sx,sy,sw,sh,dx,dy,dw,dh]=part.args
    if(x<dx||x>=dx+dw||y<dy||y>=dy+dh)return false
    const px=sx+Math.floor((x-dx)*sw/dw),py=sy+Math.floor((y-dy)*sh/dh)
    return part.img.rgba[(py*part.img.width+px)*4+3]>=128
  }
  function pointFor(key){
    const all=parts()
    for(const p of all.filter(p=>keyOf(p)===key)){
      const [sx,sy,sw,sh,dx,dy,dw,dh]=p.args
      for(let y=dy+.5;y<dy+dh;y+=3)for(let x=dx+.5;x<dx+dw;x+=1){
        if(opaque(p,x,y)&&keyOf([...all].reverse().find(q=>opaque(q,x,y)))===key)
          return {clientX:10+x/2,clientY:20+y/2}
      }
    }
    throw Error('No visible pixel for '+key)
  }
  const empty={clientX:10+400,clientY:20+25}
  world.dispatch('pointermove',empty);if(!reduced)assert(plate.hidden,'sky must not hit')
  const bubble=stage.querySelector('.chat-line'), auto=stage.querySelector('#chat-auto')
  const chatStart=stage.querySelector('#chat-start'), advance=stage.querySelector('#chat-next')

  const who=()=>bubble.querySelector('b').textContent
  const words=()=>bubble.querySelector('span').textContent
  if(reduced){
    chatStart.click();assert(!bubble.hidden);assert.equal(who(),people.lindsay.name)
    advance.click();assert.equal(who(),people.luke.name)
    stage.querySelector('#chat-stop').click();assert(bubble.hidden)
    assert.equal(next,null)
    panel.querySelector('.art-grid').children[0].click();assert(!profile.hidden);assert.equal(next,null);assert(plate.classes.has('reacting'))
    return
  }
  for(let i=0;i<300&&bubble.hidden;i++)tick();assert(!bubble.hidden);assert.equal(who(),people.lindsay.name)
  const pause=stage.querySelector('#play')
  pause.click();assert.equal(next,null);assert.equal(words(),lines[0][3]);pause.click()
  tick(37);assert.equal(who(),people.luke.name)
  tick(37);assert.equal(words(),lines[0][5])
  tick(37);assert(bubble.hidden)
  auto.click();assert.equal(auto.attrs['aria-pressed'],'false')
  tick(240);assert(bubble.hidden)
  const seen=new Set([lines[0][3]])
  for(let i=0;i<11;i++){chatStart.click();seen.add(words())}
  assert.equal(seen.size,12)
  assert.equal(new Set(lines.map(l=>l[0])).size,12)
  for(const [index,key] of Object.keys(people).entries()){
    const scene=lines.find(l=>l[0]===key)
    panel.querySelector('.art-grid').children[index].click()
    assert(bubble.hidden)
    profile.querySelector('.chat-invite').click()
    assert(profile.hidden);assert(!bubble.hidden)
    assert.equal(who(),people[key].name);assert.equal(words(),scene[3])
    tick(10)
    advance.click();assert.equal(who(),people[scene[1]].name);assert.equal(words(),scene[4])
    advance.click();assert.equal(words(),scene[5])
    advance.click();assert(bubble.hidden)
  }
  auto.click();tick(23);assert(!bubble.hidden)
  win.dispatch('keydown',{key:'Escape'});assert(bubble.hidden)
  console.log('12 conversations, all 36 turns, auto cycle, manual selection, pause, cancellation verified')
  const roaming=stage.querySelector('#auto-walk')
  roaming.checked=false;roaming.onchange();tick(110)
  // Every idle atlas cell renders in 12 seconds (including split vendor/flame regions).
  const coverage=new Map()
  for(let i=0;i<120;i++){
    tick()
    for(const p of parts()){
      const k=keyOf(p),[sx,sy]=p.args
      if(!coverage.has(k))coverage.set(k,new Set())
      coverage.get(k).add(Math.floor(sx/192)+Math.floor(sy/192)*(p.img.width/192))
    }
  }
  assert.equal(coverage.size,12)
  assert.equal([...coverage.values()].reduce((sum,s)=>sum+s.size,0),82)
  // Hit the actual visible alpha of every resident, test profile, greeting and replay.
  for(const [key,p] of Object.entries(people)){
    const pos=pointFor(key)
    world.dispatch('pointermove',pos)
    assert(!plate.hidden,key);assert.equal(plate.querySelector('strong').textContent,p.name,key)
    world.dispatch('click',pos)
    world.dispatch('pointerleave')
    assert(!profile.hidden)
    for(const field of ['name','tag','quote','style','likes','dislikes','habit','story'])
      assert.equal(profile.querySelector('#profile-'+field).textContent,p[field],key+' '+field)
    assert(plate.classes.has('reacting'),key)
    const poses=new Set()
    for(let i=0;i<10;i++){tick();poses.add(parts().filter(o=>keyOf(o)===key).map(o=>o.args.join(',')).join(';'))}
    assert(poses.size>2,key+' reaction must animate')
    tick(20);assert(!plate.classes.has('reacting'),key+' reaction should finish')
    profile.querySelector('.replay-action').click();assert(plate.classes.has('reacting'),key+' replay')
    profile.querySelector('.close').click();assert(profile.hidden)
    tick(30)
  }
  const guide=stage.querySelector('#walk-guide')
  world.dispatch('click',pointFor('joey'))
  profile.querySelector('.walk-invite').click()
  assert(!guide.hidden&&profile.hidden)
  world.dispatch('click',{clientX:425,clientY:290})
  assert(!guide.hidden&&guide.querySelector('span').textContent.includes('广场'))
  world.dispatch('click',{clientX:10+530,clientY:20+355})
  assert(guide.hidden)
  tick(9)
  const foot=()=>parts().find(p=>keyOf(p)==='joey').args[4]
  const walked=foot()
  assert(walked>850)
  world.dispatch('click',pointFor('joey'));assert(!profile.hidden)
  assert(!profile.querySelector('.walk-home').hidden)
  tick(12);assert.equal(foot(),walked)
  profile.querySelector('.walk-home').click();tick(50);assert.equal(foot(),831)
  world.dispatch('click',pointFor('gavin'))
  assert(profile.querySelector('.walk-invite').hidden)
  profile.querySelector('.close').click()
  const toggle=doc.querySelector('#roster-toggle')
  toggle.click();assert.equal(target,'Character-Book.html#joey')
  panel.querySelector('.art-grid').children[0].click()
  profile.querySelector('.visit-book').click();assert.equal(target,'Character-Book.html#sean')
  doc.documentElement.dataset.preview=''
  toggle.click();assert.equal(target,'gallery.html#sean')
  win.dispatch('keydown',{key:'Escape'});assert(profile.hidden);assert.deepEqual(active(),['home'])
  const play=stage.querySelector('#play')
  play.click();assert.equal(next,null);play.click();assert(next)
  console.log('12/12 hover, alpha hit, full profile, one-shot multi-frame reaction, replay, close; 82/82 idle frames; roster, pause/resume and keyboard verified')
}
await run();await run(true);await run(false,true)
console.log('5 IP-first navigation sections, mobile menu, 12 gallery originals, 12 stories, 8 nested role cards, preview/live theater routing, reduced motion and standalone assets verified. Browser layout not exercised.')

// Exercise the exported gallery in isolation, using the embedded images' real dimensions.
const book=read('generated_images/sunbreeze-town/Character-Book.html').toString()
assert(!book.includes('<script src='))
assert(book.includes('url('+assets['backgrounds/seaside-market.png']+')'))
assert(!book.includes('var(--town-bg)')&&!html.includes('var(--town-bg)'))
assert(book.includes('href="Bit-Inspiration.html"'))
const bookScripts=[...book.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1])
assert.equal(bookScripts.length,2)
class BookElement extends Element{
  append(...items){this.children.push(...items);this.firstChild=this.children[0]}
  replaceChildren(...items){this.children=items}
  showModal(){this.open=true}
  close(){this.open=false}
  getContext(){return {clearRect(){},drawImage(img,x,y,w,h,dx,dy,dw,dh){
    if(w===undefined&&h===undefined)return
    if(img.bella)assert(dy>=0&&dy+dh<=192,'Bella jump exceeds player')
    assert(x>=0&&y>=0&&x+w<=img.naturalWidth&&y+h<=img.naturalHeight)
  }}}
}
const document=new BookElement(),window=new BookElement(),location={hash:''}
const tabs=Array.from({length:4},()=>new BookElement())
document.querySelectorAll=()=>tabs
document.createElement=()=>new BookElement()
const elements=new Map()
document.querySelector=s=>{if(!elements.has(s))elements.set(s,new BookElement());return elements.get(s)}
const get=document.querySelector
let scheduled
class Sprite{
  set src(value){
    this.bella=value===window.bitAssets['characters/bella/idle.png']
    const bytes=Buffer.from(value.split(',')[1],'base64')
    this.complete=true;this.naturalWidth=bytes.readUInt32BE(16);this.naturalHeight=bytes.readUInt32BE(20)
    this.onload()
  }
}
const context=vm.createContext({window,document,location,Image:Sprite,matchMedia:()=>({matches:false}),
  setTimeout(fn,ms){assert(ms>0);scheduled=fn},clearTimeout(){scheduled=null}})
for(const script of bookScripts)vm.runInContext(script,context)
assert.equal(get('nav').children.length,12)
assert.equal(get('h2').textContent,'乔伊')
assert.equal(Object.keys(window.bitAssets).length,99)
for(const [path,data] of Object.entries(window.bitAssets)){
  assert(Buffer.from(data.split(',')[1],'base64').equals(read('client/public/sunbreeze-town/'+path)),path)
}
let frames=0,walkFrames=0
for(const entry of get('nav').children){
  location.hash=entry.href
  window.dispatch('hashchange')
  assert.equal(get('h2').textContent,entry.children[1])
  for(const tab of tabs){
    tab.onclick()
    if(tab!==tabs[3])assert(get('#art').src.startsWith('data:image/webp;base64,'))
    get('#zoom').onclick();assert(get('dialog').open);get('.close').onclick()
  }
  get('#idle').onclick()
  assert.equal(get('#faces').children.length,6)
  get('#faces').children[1].click()
  assert(get('dialog').open&&!get('#face-view').hidden&&get('dialog canvas').hidden)
  get('.close').click();get('#zoom').click()
  assert(get('#face-view').hidden&&!get('dialog canvas').hidden)
  get('.close').click()
  assert.equal(get('#palette').children.length,5)
  assert.equal(get('#ties').children.length,7)
  assert(get('#voice').src.startsWith('data:audio/wav'))
  get('#forth').onclick();get('#back').onclick();assert(!scheduled)
  get('#anchor').onclick();assert(!get('#pin').hidden);get('#anchor').onclick()
  get('#rate').onclick()
  frames+=get('.film').children.length
  for(const frame of get('.film').children){frame.onclick();assert(!scheduled)}
  if(!get('#walk').hidden){
    get('#walk').onclick()
    assert.equal(get('.film').children.length,8)
    for(const frame of get('.film').children){frame.click();walkFrames++;assert(!scheduled)}
  }
  get('#hello').onclick()
  for(let i=0;i<12;i++)scheduled()
  get('#pause').onclick();assert(!scheduled)
}
assert.equal(frames,82)
assert.equal(walkFrames,64)
console.log('Gallery: all 12 residents, 100 assets, 82 idle frames, 64 walking poses, greeting playback, zoom and pause passed')

// Feed each exported pair back through the actual local preview handler.
context.URL={createObjectURL:f=>f.url,revokeObjectURL(){}}
context.Image=class extends Sprite{onload(){} async decode(){}}
for(const entry of get('nav').children){
  location.hash=entry.href
  window.dispatch('hashchange')
  const key=entry.href.slice(1),prefix='generated_images/sunbreeze-town/Studio/'+key+'/idle.'
  const json=JSON.parse(read(prefix+'json'))
  const png=read(prefix+'png')
  assert(png.equals(read('client/public/sunbreeze-town/characters/'+key+'/idle.png')))
  const input=get('#studio')
  input.files=[{name:'idle.json',text:async()=>JSON.stringify(json)},{name:'idle.png',url:'data:image/png;base64,'+png.toString('base64')}]
  await input.onchange()
  assert.equal(get('#restore').hidden,false,key)
  assert(get('#status').textContent.includes(json.durationsMs.reduce((n,v)=>n+v,0)+' ms'))
  assert.equal(get('.film').children.length,new Set(json.cells).size)
  get('#restore').onclick()
  json.cells[0]=999
  await input.onchange()
  assert(get('#restore').hidden)
  assert(get('#status').textContent.includes('JSON'))
}
console.log('16 climate combinations, 12 Studio round trips and rejection of invalid frames passed')
