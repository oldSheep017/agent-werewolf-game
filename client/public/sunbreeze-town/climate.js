import {asset,tracks} from './resources.js'
import {greetings} from './motion.js'
// All visual time comes from the town's pausable clock.
export function createClimate(stage,ctx,rect,refresh){
  const el=id=>stage.querySelector('#'+id)
  const phases=['清晨','正午','黄昏','夜晚'], skies=['晴天','阴天','小雨','飘雪']
  const panel=el('climate'),toggle=el('forecast'),music=el('town-music')
  const phase=el('daytime'),weather=el('weather')
  let light=1,sky=0,night=0,minute=-1,randomWeather=0,last='',audio,noise,gain,filter
  let eventAt=7,eventType=0
  const rand=n=>{const v=Math.sin(n*32.51+1)*4123;return v-Math.floor(v)}
  function close(){panel.hidden=true;toggle.setAttribute('aria-expanded','false')}
  close()
  toggle.onclick=()=>{if(!panel.hidden)return close();panel.hidden=false;toggle.setAttribute('aria-expanded','true')}
  el('climate-close').onclick=close
  phase.onchange=weather.onchange=refresh
  music.volume=.22
  function tune(){
    const path=tracks[light>=2?1:0]
    if(music.dataset.track===path)return
    music.dataset.track=path
    music.src=asset('../audio/'+path)
    if(el('bgm').checked)music.play().catch(()=>{el('bgm').checked=false})
  }
  el('bgm').onchange=()=>{
    if(!el('bgm').checked)return music.pause()
    music.play().catch(()=>{el('bgm').checked=false;el('sound-state').textContent='音乐未能播放，请重试'})
  }
  // Filtered surf and rain noise, generated locally without a microphone.
  el('ambience').onchange=async()=>{
    try{
      if(!el('ambience').checked){await audio?.suspend();return}
      if(!audio){
        audio=new AudioContext()
        const buffer=audio.createBuffer(1,audio.sampleRate*4,audio.sampleRate),samples=buffer.getChannelData(0)
        for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1
        noise=audio.createBufferSource();noise.buffer=buffer;noise.loop=true
        filter=audio.createBiquadFilter();gain=audio.createGain();gain.gain.value=0
        noise.connect(filter).connect(gain).connect(audio.destination);noise.start()
      }
      await audio.resume();refresh()
    }catch{el('ambience').checked=false;el('sound-state').textContent='当前浏览器无法播放环境声'}
  }
  function update(t){
    const cycle=Math.floor(t/60)
    if(cycle!==minute){minute=cycle;if(cycle)randomWeather=(randomWeather+1+Math.floor(Math.random()*3))%4}
    const hour=phase.value==='auto'||!phase.value?(1+t/60)%4:Number(phase.value)
    light=Math.floor(hour);sky=weather.value==='auto'||!weather.value?randomWeather:Number(weather.value)
    const blend=Math.max(0,(hour-light-.8)*5)
    const weights=phases.map((_,i)=>i===light?1-blend:i===(light+1)%4?blend:0)
    night=weights[3]
    const label=phases[light]+' · '+skies[sky]
    if(last!==label){toggle.textContent=label+' ▾';last=label;tune()}
    if(gain&&audio.state==='running'){
      filter.frequency.setTargetAtTime([440,630,2900,280][sky],audio.currentTime,.35)
      gain.gain.setTargetAtTime((.12+.04*Math.sin(t*1.15))*(sky===3?.5:1),audio.currentTime,.12)
    }
    return weights
  }
  function wash(color,alpha){if(alpha<=0)return;ctx.globalAlpha=alpha;rect(0,0,1664,936,color);ctx.globalAlpha=1}
  function glow(x,y,r,a){
    if(a<.01)return
    for(let i=4;i>0;i--){
      ctx.globalAlpha=a*(5-i)*.047
      const w=Math.round(r*i/4)
      rect(x-w,y-w*.65,w*2,Math.round(w*1.3),'#ffba44')
      rect(x-w*.65,y-w,Math.round(w*1.3),w*2,'#ffcf6a')
    }
    ctx.globalAlpha=a;rect(x-4,y-6,8,12,'#ffed95');ctx.globalAlpha=1
  }
  function lightScene(t,w){
    wash('#ffd5ae',w[0]*.19);wash('#fe7442',w[2]*.28);wash('#432456',w[2]*.18)
    wash('#0a184a',night*.74);wash('#415776',[0,.31,.39,.21][sky])
    if(night>.01){
      ctx.globalAlpha=night*(sky===0?1:.35)
      for(let i=0;i<74;i++){
        const x=360+rand(i)*910,y=rand(i+150)*172
        const size=2+Math.round(Math.sin(t*2+i))
        rect(x,y,size,size,'#fffad5')
      }
      for(let y=-21;y<=21;y+=3){
        const dx=Math.floor(Math.sqrt(22*22-y*y))
        rect(934-dx,94+y,dx*2,3,'#fff4c1')
      }
      ctx.globalAlpha=1
    }
    const power=night+.48*w[2]
    for(const [x,y] of [[106,414],[252,371],[497,329],[1238,332],[1412,361],[1507,266],[1592,335],[1310,246],[1456,217],[1103,226]])glow(x,y,32,power*(.94+.06*Math.sin(t*4+x)))
    if(t>=eventAt+4){eventAt=t+12+Math.random()*18;eventType=Math.random()}
    const u=(t-eventAt)/4
    if(u>=0&&u<1){
      ctx.globalAlpha=Math.sin(Math.PI*u)
      if(night>.3||eventType>.6){
        for(let i=0;i<15;i++)rect(1170-u*460+i*5,28+u*140-i*1.5,5-i*.25,4-i*.2,'#fff6bf')
      }else{
        const x=870+u*160,y=303-34*Math.sin(u*Math.PI)
        rect(x,y,22,6,'#244f72');rect(x+5,y-4,12,4,'#34769b');rect(x-6,y-4,7,9,'#244f72')
        for(let j=0;j<8;j++)rect(x-j*4,y+5+Math.sin(j)*3,3,3,'#fff')
      }
      ctx.globalAlpha=1
    }
  }
  function finish(t){
    wash('#11214f',night*.22)
    if(sky===2||sky===3){
      const rain=sky===2
      ctx.globalAlpha=rain?.55:.84
      for(let i=0;i<(rain?310:175);i++){
        const speed=(rain?640:47)*(1+rand(i+10)*.6)
        const y=(rand(i)*956+t*speed)%956-10
        const x=(rand(i+900)*1664+1664+(rain?-y*.18:Math.sin(t+i)*30))%1664
        if(rain){rect(x,y,2,6,'#c5e8ff');rect(x-1,y+6,2,5,'#c5e8ff')}
        else {const d=2+i%4;rect(x,y,d,d,'#fffefa')}
      }
      ctx.globalAlpha=1
    }else if(night>.08){
      for(let i=0;i<23;i++){
        const x=40+rand(i)*1550+18*Math.sin(t*.8+i),y=580+rand(i+80)*298+13*Math.cos(t+i)
        ctx.globalAlpha=night*(.5+.5*Math.sin(t*2+i))
        rect(x,y,4,4,'#fff877');rect(x+1,y-2,2,8,'#ffffb1')
      }
      ctx.globalAlpha=1
    }
  }
  function behavior(key,t){
    const special=sky===2?['susan','hugh','wendy']:sky===3?['bella','tracy','gavin']:sky===1?['jessie','lindsay','sean']:[['wendy','luke','lindsay'],['joey','bella','tracy'],['gavin','jessie','hugh'],['allen','sean','susan']][light]
    const i=special.indexOf(key)
    if(i<0)return null
    const u=((t+18-i*5)%18)/2.7
    if(u>=1)return null
    const g=greetings[key]
    return {cell:g.poses[Math.floor(u*g.poses.length)],progress:u,jump:g.jump}
  }
  return {update,lightScene,finish,behavior,close,panel}
}
