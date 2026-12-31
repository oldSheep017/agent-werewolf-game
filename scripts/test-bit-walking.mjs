import assert from 'node:assert/strict'
import {townMotion} from '../client/public/sunbreeze-town/motion.js'
import {createWalking,isGround,walkers} from '../client/public/sunbreeze-town/walking.js'
const snapshot=JSON.stringify(townMotion)
const pos=p=>[p.x,p.y]
const at=(sim,key)=>sim.people.find(p=>p.key===key)
const simulate=(sim,seconds,hz,held=[])=>{
  for(let i=1;i<=seconds*hz;i++)sim.tick(i/hz,held)
}
assert.equal(Object.keys(walkers).length,8)
const arrived=new Set()
const auto=createWalking(townMotion)
for(let frame=1;frame<=180*30;frame++){
  auto.tick(frame/30)
  const active=auto.people.filter(p=>p.walk&&p.walk.mode!=='idle')
  assert(active.length<=2)
  for(const p of active){
    assert(isGround(p),p.key)
    if(p.walk.mode==='rest')arrived.add(p.key)
    for(const q of auto.people)if(p!==q){
      assert(Math.hypot((p.x-q.x)/110,(p.y-q.y)/83)>.97,p.key+' overlaps '+q.key)
    }
  }
}
assert.deepEqual(arrived,new Set(Object.keys(walkers)))
auto.automatic=false
for(let i=1;i<=600;i++)auto.tick(180+i/30)
for(const p of auto.people)assert.deepEqual(pos(p),pos(at({people:townMotion},p.key)))
for(const [key,rig] of Object.entries(walkers))for(const [x,y] of rig.stops){
  const sim=createWalking(townMotion)
  sim.automatic=false
  for(const [x,y] of [[830,550],[200,480],[530,760],[1506,554],[650,535],[540,115]]){
    assert(!sim.send(key,{x,y}),key+' blocked destination')
  }
  assert(sim.send(key,{x,y}),key)
  simulate(sim,7,30)
  assert.deepEqual(pos(at(sim,key)),[x,y])
  assert.equal(at(sim,key).walk.mode,'rest')
  sim.home(key)
  for(let i=1;i<=300;i++)sim.tick(7+i/30)
  assert.deepEqual(pos(at(sim,key)),pos(at(sim,key).walk.home))
}
for(const hz of [20,30,60,120]){
  const sim=createWalking(townMotion)
  sim.automatic=false
  assert(sim.send('joey',{x:708,y:740}))
  assert(sim.send('jessie',{x:1186,y:720}))
  const captain=at(sim,'jessie')
  assert(captain.walk.steps.length>1)
  simulate(sim,1,hz)
  assert(Math.abs(captain.walk.travel-65)<.001)
  const here=pos(captain)
  sim.tick(2,['jessie'])
  sim.tick(3,[],true)
  assert.deepEqual(pos(captain),here)
  for(let i=1;i<=hz*11;i++){
    sim.tick(3+i/hz)
    assert(isGround(captain))
  }
  assert.deepEqual(pos(captain),[1186,720])
  sim.reset()
  for(let i=1;i<=hz*12;i++)sim.tick(14+i/hz)
  assert.deepEqual(pos(captain),[651,535])
}
assert.equal(snapshot,JSON.stringify(townMotion))
console.log('Walking: 8 gaits, 16 destinations, 180 s traffic, collision checks, fountain detour and suspend/resume at 20–120 Hz passed')
