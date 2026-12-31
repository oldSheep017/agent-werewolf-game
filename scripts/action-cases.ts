import { Game, type Packet, type Kind, type Task } from "../server/engine";
import { actionKinds, type AdmissionStatus } from "../shared/action-admission";
import { verifyAction } from "../server/admission";

type Fields = Record<string,unknown>;
type Scenario = { actor:string; valid:Fields; invalid:Fields; alternative?:Fields };
const target = (targetId:string|null) => ({targetId});
// A fixed wolf-king roster. The referee builds the legal targets, not the fixtures.
const scenarios: Record<Kind,Scenario> = {
  speak: { actor:"p9", valid:{text:"我想再核对报验时间。"}, invalid:{text:"  "} },
  lastWords: { actor:"p12", valid:{text:"回看昨天的票型。"}, invalid:{text:"遗".repeat(501)} },
  vote: { actor:"p9", valid:target("p2"), invalid:target("p9"), alternative:target(null) },
  wolfDiscuss: { actor:"p1", valid:{text:"今晚讨论刀口。",wolfPlan:{duty:"hide",push:"p6"}},
    invalid:{text:"计划",wolfPlan:{duty:"hide",push:"p1"}} },
  wolfVote: { actor:"p1", valid:target("p1"), invalid:target(null), alternative:target("p2") },
  inspect: { actor:"p5", valid:target("p1"), invalid:target("p5") },
  potion: { actor:"p6", valid:{potion:"antidote",targetId:"p9"}, invalid:{potion:"antidote",targetId:"p8"},
    alternative:{potion:"none",targetId:null} },
  guard: { actor:"p8", valid:target("p8"), invalid:target("p9") },
  hunterShoot: { actor:"p7", valid:target("p1"), invalid:target(null) },
  wolfBomb: { actor:"p4", valid:target("p1"), invalid:target("p4"), alternative:target(null) },
  sheriffSignup: { actor:"p2", valid:{agree:true}, invalid:{agree:"true"}, alternative:{agree:false} },
  sheriffWithdraw: { actor:"p2", valid:{agree:false}, invalid:{agree:0}, alternative:{agree:true} },
  sheriffVote: { actor:"p9", valid:target("p5"), invalid:target("p8"), alternative:target(null) },
  sheriffDirection: { actor:"p5", valid:{direction:"left"}, invalid:{direction:"clockwise"}, alternative:{direction:"right"} },
  badgeHandover: { actor:"p12", valid:target("p1"), invalid:target("p12"), alternative:target(null) },
};

export function actionCase(kind: Kind) {
  const { actor, valid, invalid, alternative } = scenarios[kind];
  const game = new Game("demo", undefined, undefined, 12, "wolfKing", undefined, undefined, n => n - 1);
  const s = game.s;
  s.round = 2;
  s.stage = ["wolfDiscuss","wolfVote","inspect","potion","guard"].includes(kind) ? "night" : "day";
  s.lastGuard = "p9";
  s.night.victim = "p9";
  s.players[11].alive = false;
  if (kind === "hunterShoot") {
    s.players[6].alive = false;
    s.hunter = {id:actor,after:"day"};
  }
  if (kind.startsWith("sheriff")) {
    s.round = 1;
    s.sheriffSignups = ["p2","p5"];
    s.sheriffCandidates = ["p2","p5"];
    if (kind === "sheriffDirection") s.sheriff = actor;
  }
  if (kind === "badgeHandover") s.badge = {from:actor,after:"night"};
  const task: Task = {kind, playerId:actor};
  s.tasks = [task];
  const make = (decision:Fields) => ({type:kind, strategySummary:"按当前信息自主选择",
    assessment:{suspects:[],trusted:[],intent:"根据已知线索判断"}, ...decision});
  return {game, task, packet:game.packet(task), valid:make(valid), invalid:make(invalid),
    alternative:alternative && make(alternative)};
}

export async function simulateProtocols() {
  const results = [];
  for (const kind of actionKinds) {
    const { valid, invalid, alternative, packet, game, task } = actionCase(kind);
    const json = JSON.stringify(valid);
    const counts = {strict:0, compatible:0, blocked:0};
    const failures:string[] = [];
    async function expect(name:string, expected:AdmissionStatus, text:string, finish="stop", p:Packet=packet) {
      counts[expected]++;
      const response = Response.json({choices:[{finish_reason:finish,message:{content:text}}]});
      const result = await verifyAction(p,response);
      if (result.status !== expected || result.pass !== (expected !== "blocked")) failures.push(name);
    }
    await expect("正常行动","strict",json);
    if (alternative) await expect("另一合法选择","strict",JSON.stringify(alternative));
    await expect("附加说明","compatible",json+"\n\n额外说明");
    await expect("代码围栏","compatible","```json\n"+json+"\n```");
    await expect("非法选择","blocked",JSON.stringify(invalid));
    await expect("包装非法行动","blocked",JSON.stringify(invalid)+"\n额外说明");
    await expect("阶段不符","blocked",JSON.stringify({...valid,type:kind==="speak"?"vote":"speak"}));
    await expect("额外字段","blocked",JSON.stringify({...valid,unexpected:1}));
    await expect("缺少快照","blocked",JSON.stringify({...valid,assessment:undefined}));
    await expect("重复字段","blocked",'{"type":"vote",'+json.slice(1));
    await expect("多行动","blocked",json+"\n"+json);
    await expect("截断","blocked",json.slice(0,-1));
    await expect("长度上限","blocked",json,"length");
    if (kind === "potion") {
      const drug = (potion:string,targetId:string) => JSON.stringify({...valid,potion,targetId});
      await expect("毒药","strict",drug("poison","p1"));
      game.s.potions.poison = false;
      await expect("毒药耗尽","blocked",drug("poison","p1"),"stop",game.packet(task));
      game.s.night.victim = task.playerId;
      await expect("非首夜自救","blocked",drug("antidote",task.playerId),"stop",game.packet(task));
      game.s.round = 1;
      await expect("首夜自救","strict",drug("antidote",task.playerId),"stop",game.packet(task));
    }
    if (kind === "vote") {
      game.s.candidates = ["p2","p3"];
      const runoff = game.packet({...task,runoff:true});
      await expect("平票重投","strict",json,"stop",runoff);
      await expect("重投越界","blocked",JSON.stringify({...valid,targetId:"p5"}),"stop",runoff);
    }
    results.push({kind, counts, failures});
  }
  return results;
}
