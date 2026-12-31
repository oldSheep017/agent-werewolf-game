import {greetings} from './motion.js'
// Each exchange alternates two speakers. The title also identifies it in the character profile.
export const townChats = [
  ['lindsay','luke','最酸的苹果','赌一把？我能一口吃下最酸的。','俺赌你吃完还想再来一个。','……再来一个。这次算我输。'],
  ['tracy','gavin','一朵小花','你头顶的花借我戴一天？','等它自己掉下来吧。','那我先在这儿搭个帐篷！'],
  ['hugh','sean','星星的地址','劳驾，北极星住几号？','要看你从哪颗星出发。','好极了。这封信又得退回去。'],
  ['bella','susan','第七块蛋糕','茶会上，第七块蛋糕给谁啦？','亲爱的，先把帽檐的奶油擦掉。','噢。那第八块呢？'],
  ['joey','wendy','借宿的种子','我的壳里长出一棵小芽。','要我帮它搬到溪边吗？','先等等。我想问问它。'],
  ['jessie','allen','灯塔值班','今晚借你的光引船进港。','那……照明费按小时算？','按身高算。给你补双份蜂蜡。'],
  ['luke','lindsay','歪歪的铁心','酒馆门上那颗心，客人都夸呢。','说了多少遍，那是马蹄铁！','好嘞。那再打一颗，凑一对？'],
  ['gavin','tracy','凉茶','茶凉了。','我就去林子里绕了一小圈呀！','嗯。树多长了一圈年轮。'],
  ['sean','hugh','丢失的铅笔','你捡到我的铅笔了吗？','左边羽冠一支，右边一支。','找到了！等等，第三支呢？'],
  ['susan','bella','铃铛的秘密','亲爱的，能让铃铛小声些吗？','它们在说悄悄话。','那麻烦你靠近点，我想听。'],
  ['wendy','joey','海边的声音','你把耳朵贴在壳上听什么？','听海。不过里面还有敲门声。','是你的小钳子在敲呀。'],
  ['allen','jessie','风向','船长，风往哪边吹？','你头顶的火苗比我清楚。','那请你站在上风口，拜托了。']
]
export function createChats(stage,people,profiles){
  const bubble=stage.querySelector('.chat-line'),text=bubble.querySelector('span'),name=bubble.querySelector('b')
  const start=stage.querySelector('#chat-start'),advance=stage.querySelector('#chat-next')
  const auto=stage.querySelector('#chat-auto'),stop=stage.querySelector('#chat-stop')
  let current=null,queue=[],due=3.5,enabled=true,lastPair=''
  const turnLength=3.6
  function controls(){
    advance.hidden=stop.hidden=!current
    start.textContent=current?'换一幕':'小镇对话'
    auto.setAttribute('aria-pressed',String(enabled))
    auto.textContent=enabled?'自动开':'自动关'
  }
  function choose(key){
    if(key)return townChats.find(chat=>chat[0]===key)
    if(!queue.length)queue=[...townChats]
    const choices=queue.filter(chat=>!chat.includes(lastPair))
    const pool=choices.length?choices:queue
    const chat=lastPair?pool[Math.floor(Math.random()*pool.length)]:townChats[0]
    queue=queue.filter(c=>c!==chat)
    return chat
  }
  function speak(now,turn){
    const chat=current.chat, key=chat[turn%2]
    current={chat,key,turn,start:now}
    name.textContent=profiles[key].name
    text.textContent=chat[3+turn]
    bubble.hidden=false
    const person=people.find(p=>p.key===key)
    bubble.style.setProperty('--x',person.x/1664*100+'%')
    bubble.style.setProperty('--y',(person.y-person.anchor[1]*person.size/192-(key==='bella'?43:9))/936*100+'%')
    advance.textContent=turn===2?'结束':'下一句'
  }
  function begin(now,key){
    const chat=choose(key)
    lastPair=chat[0]
    current={chat}
    speak(now,0);controls()
  }
  function end(now){
    current=null;bubble.hidden=true;due=now+13+Math.random()*9;controls()
  }
  function next(now){
    if(!current)return
    if(current.turn===2)end(now)
    else speak(now,current.turn+1)
  }
  function tick(now,blocked,paused){
    if(blocked){if(current)end(now);due=Math.max(due,now+5);return}
    if(paused)return
    if(current){if(now-current.start>=turnLength)next(now)}
    else if(enabled&&now>=due)begin(now)
  }
  function pose(key,now,still){
    if(!current||!current.chat.slice(0,2).includes(key))return null
    const active=current.key===key, g=greetings[key]
    const elapsed=now-current.start
    // The listener reacts half a beat after the speaker.
    const progress=still ? .48 :(elapsed-(active?0:.58))/(g.duration*(active?1:1.15))
    if(progress<0||progress>=1)return null
    const index=Math.min(g.poses.length-1,Math.floor(progress*g.poses.length))
    return {cell:active?g.poses[index]:g.poses[Math.floor(index*.72)],progress,jump:active&&!still?g.jump:0}
  }
  function bind(clock,redraw,prepare){
    start.onclick=()=>{prepare();begin(clock());redraw()}
    advance.onclick=()=>{next(clock());redraw()}
    stop.onclick=()=>{end(clock());redraw()}
    auto.onclick=()=>{
      enabled=!enabled
      if(!enabled)end(clock())
      else due=clock()+2
      controls();redraw()
    }
  }
  controls()
  return {begin,end,tick,pose,bind,get active(){return current}}
}
