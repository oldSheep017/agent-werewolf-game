import assert from "node:assert/strict";
import {test} from "node:test";
import {Game} from "../server/engine";
import {demoProbe,dialogueBrief} from "../server/character-engine/dialogue";
import {demoProvider,messages} from "../server/provider";
import {initialSoul,soulReference} from "../server/souls";

function day(){
  const g=new Game();
  g.s.round=1;
  g.s.stage="day";
  g.s.players[2].role="villager";
  return g;
}
test("公开接话优先回应未答的点名，玩家原文仅作数据，私聊不参与",()=>{
  const g=day();
  const cue=()=>dialogueBrief(g.packet({kind:"speak",playerId:"p3"}));
  g.add("speech","3号，你怎么投？",["p3"],"p4");
  assert.match(cue(),/没有可接/);
  g.add("speech","3号，你最信谁？暗号甲乙丙","public","p4");
  const id=g.s.events.at(-1)!.id;
  g.add("speech","先听下一位。","public","p2");
  assert.ok(cue().includes("事件 "+id+"，先接住问题"));
  assert.doesNotMatch(messages(g.packet({kind:"speak",playerId:"p3"}))[0].content,/暗号甲乙丙/);
  g.add("speech","我先信4号。","public","p3");
  assert.doesNotMatch(cue(),/有人点名/);
});
test("按措辞检测换号复读、口头禅与情绪，投票不附加对白",()=>{
  const g=day();
  g.add("speech","我想问一下4号玩家，你怎么想？","public","p3");
  g.add("speech","我想问一下5号，你信谁？","public","p1");
  const p=g.packet({kind:"speak",playerId:"p3"});
  p.player.quote="你怎么想？";
  p.emotion={mood:"紧张",intensity:60};
  assert.match(dialogueBrief(p),/雷同.*口头禅.*顿一下/);
  assert.equal(dialogueBrief(g.packet({kind:"vote",playerId:"p3"})),"");
  assert.match(dialogueBrief(g.packet({kind:"lastWords",playerId:"p3"})),/遗言只剩/);
});
test("演示口吻绑定十二份原始人格，换座不换口吻，连续发言换句式",()=>{
  const g=day();
  const p=g.packet({kind:"speak",playerId:"p3"});
  const lines=new Set<string>();
  for(let i=1;i<=12;i++){
    Object.assign(p.player,soulReference("p"+i,initialSoul("p"+i)));
    const line=demoProbe(p,"4号玩家");
    lines.add(line);
    assert.equal(demoProbe({...p,player:{...p.player,id:"p1"}},"4号玩家"),line);
    const e={id:100,round:1,stage:p.stage,type:"speech",playerId:"p3",text:line,audience:"public" as const};
    assert.notEqual(demoProbe({...p,memory:[e]},"4号玩家"),line);
  }
  assert.equal(lines.size,12);
});
test("演示接话区分问信任和问票，回答通过裁判校验",async()=>{
  for(const [question,answer] of [["你最信谁？",/不敢保人/],["你怎么投？",/偏向投/]] as const){
    const g=day();
    g.add("speech","3号，"+question,"public","p5");
    const task={kind:"speak",playerId:"p3"} as const;
    const {action}=await demoProvider(g.packet(task),new AbortController().signal);
    g.validate(action as import("../server/engine").Action,task);
    assert.match((action as {text:string}).text,answer);
  }
});

test("规则冲突只定位公开原话，不把私聊或转述判为认狼", () => {
  const game = day();
  const cue = () => dialogueBrief(game.packet({ kind: "speak", playerId: "p3" }));
  game.add("wolfDiscuss", "作为狼人，我们刀的是6号", ["p1"], "p1");
  assert.doesNotMatch(cue(), /第一人称狼队措辞/);
  game.add("speech", "他说‘作为狼人’，我没信。预言家能挡刀吗？", "public", "p2");
  const text = cue();
  assert.match(text, /引述、否认、假设/);
  assert.match(text, /预言家只能验人/);
  assert.doesNotMatch(text, /我没信|我们刀的是6号/);
});
