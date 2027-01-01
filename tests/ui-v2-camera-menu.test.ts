import {test} from "node:test";
import assert from "node:assert/strict";
import {cameraMenuPlacement} from "../client/src/ui-v2/camera-menu";
import {moonViewport} from "../client/src/ui-v2/viewport";

test("compact menu preserves the upward opening when the roster fits",()=>{
  const placement=cameraMenuPlacement({viewport:{left:0,top:0,right:1440,bottom:900},anchor:{left:560,top:820,right:680,bottom:856},panelWidth:285,panelHeight:290});
  assert.deepEqual(placement,{side:"above",offset:0,maxHeight:804});
});
test("menu near the right or top edge goes inward and flips below",()=>{
  const placement=cameraMenuPlacement({viewport:{left:0,top:0,right:390,bottom:844},anchor:{left:300,top:60,right:382,bottom:98},panelWidth:285,panelHeight:360});
  assert.equal(placement.side,"below");
  assert.equal(placement.offset,-203);
  assert.equal(placement.maxHeight,730);
});
test("menu uses visual viewport offsets and zoom-aware CSS coordinates",()=>{
  const placement=cameraMenuPlacement({viewport:{left:40,top:80,right:430,bottom:780},anchor:{left:300,top:640,right:410,bottom:686},panelWidth:285*1.2,panelHeight:300*1.2,zoom:1.2});
  assert.equal(placement.side,"above");
  assert.ok(Math.abs(placement.offset-((430-9.6-342-300)/1.2))<.001);
  assert.equal(placement.maxHeight,450);
});
test("6/9/12 roster menus are horizontally bounded at all four supported zoom levels and four target widths",()=>{
  for(const [width,height] of [[1440,900],[1024,768],[768,1024],[390,844]]){
    for(const percent of [90,100,110,120]){
      for(const players of [6,9,12]){
        const zoom=percent/100;
        const {width:effectiveWidth}=moonViewport(width,height,percent);
        const menuWidth=Math.min(285,effectiveWidth-16)*zoom;
        const menuHeight=(Math.ceil((players+2)/2)*44+16)*zoom;
        for(const anchor of [
          {left:width-100,top:height-66,right:width-8,bottom:height-30},
          {left:12,top:40,right:110,bottom:76},
        ]){
          const result=cameraMenuPlacement({viewport:{left:0,top:0,right:width,bottom:height},anchor,panelWidth:menuWidth,panelHeight:menuHeight,zoom});
          const left=anchor.left+result.offset*zoom;
          assert.ok(left>=8*zoom-.001);
          assert.ok(left+menuWidth<=width-8*zoom+.001);
          const visibleHeight=Math.min(menuHeight,result.maxHeight*zoom);
          if(result.side==="above") assert.ok(anchor.top-8*zoom-visibleHeight>=8*zoom-.001);
          else assert.ok(anchor.bottom+8*zoom+visibleHeight<=height-8*zoom+.001);
        }
      }
    }
  }
});
