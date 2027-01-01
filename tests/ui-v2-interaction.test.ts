import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isLiveContext, confirmStart, startBlocker, replayTarget } from "../client/src/ui-v2/interaction";
import { resizeSeats, type Setup } from "../shared/lineup";
import type { Config } from "../client/src/api";
const setup:Setup={mode:"model",size:6,board:"standard",rounds:8,calls:80,seats:resizeSeats([],6)};
const config:Config={ready:true,model:"",agents:[{id:"a",modelId:"m",label:"Model",brand:"custom",jsonMode:false}],defaultBase:"",hasDefaultKey:false,priced:false,priceDate:null,rules:[],connections:[],requestBudgetDefaults:{calls:120,tokens:300000,unknown:5}};
test("mutations require the actual live state, not even a historical frame of the same game",()=>{
  const live={id:"live",liveId:"live"};
  assert.equal(isLiveContext(live,null,null),true);
  assert.equal(isLiveContext(live,"live",0),false);
  assert.equal(isLiveContext(live,null,0),false);
  assert.equal(isLiveContext({id:"archive",liveId:"live"},"archive",0),false);
  assert.equal(isLiveContext(null,null,null),false);
  assert.equal(isLiveContext({id:"archive",liveId:null},null,null),false);
});
test("every AI start requires independent confirmation even with replacement confirmation off",()=>{
  for(const preference of [false,true]) for(const existing of [false,true]) {
    assert.equal(confirmStart(setup,preference,existing),true);
    assert.equal(confirmStart({...setup,mode:"demo"},preference,existing),preference&&existing);
  }
});
test("quick AI start checks effective budget, unpriced random pool and stale model",()=>{
  assert.equal(startBlocker(setup,config),"");
  assert.match(startBlocker({...setup,maxCny:1},config),/核验/);
  assert.match(startBlocker(setup,{...config,requestBudgetDefaults:{...config.requestBudgetDefaults!,costMicros:1e6}}),/核验/);
  assert.match(startBlocker({...setup,maxTokens:300001},config),/Token/);
  assert.match(startBlocker({...setup,seats:resizeSeats([{person:"",model:"gone"}],6)},config),/失效/);
  assert.match(startBlocker(setup,null),/暂无可用模型/);
  assert.equal(startBlocker({...setup,mode:"demo"},null),"");
  assert.equal(startBlocker({...setup,maxCny:1},{...config,budgetPrices:[{agentId:"a",modelId:"m",price:{input:1,output:2}}]}),"");
});
test("historical previous/next stays inside the stored timeline",()=>{
  assert.equal(replayTarget(0,36,-1),0);
  assert.equal(replayTarget(35,36,1),35);
  assert.equal(replayTarget(10,36,1),11);
  assert.equal(replayTarget(10,36,-1),9);
});
test("integration gates live mutations and returns archive origin",()=>{
  const src=readFileSync("client/src/main.tsx","utf8");
  assert.match(src,/const pause = prefs\.pauseOnExit && live && !v\.result/);
  assert.match(src,/async function control[^]*?if \(!v \|\| !isLiveContext\(v,recordId,cursor\) \|\| busy \|\| controlLock.current\) return false/);
  assert.match(src,/setModal\(returnArchive \? "archive" : null\)/);
  assert.match(src,/onOpenArchiveRecord=\{\(id,frame\)=>void openReplay\(id,frame,"archive"\)\}/);
  const archive=readFileSync("client/src/ui-v2/ArchiveWorkspace.tsx","utf8");
  assert.match(archive,/list\.current\.scrollTop=memory\.listScroll/);
  assert.match(archive,/memory\?\.filters/);
  assert.match(archive,/chosen:id,listScroll:/);
});
