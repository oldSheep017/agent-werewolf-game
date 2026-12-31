import { closeBallot, suspenseMs, type Scene } from "../../shared/stage-scenes";

export const songs = {
  lobby: "Moonlit Village Secret",
  day: "Morning in the Willow Village",
  night: "The Breathing Void",
  vote: "bgm-voting",
  good: "bgm-victory-villagers",
  wolves: "bgm-victory-werewolves",
  review: "bgm-review",
};
export type Song = keyof typeof songs;
export const titles:Record<Song,string> = {
  lobby:"月下村庄",day:"柳村清晨",night:"虚空之息",vote:"投票时刻",
  good:"好人胜利",wolves:"狼人胜利",review:"赛后复盘",
};
export const songUrl = (key: Song | "none") => key === "none" ? "" : "/audio/" + songs[key] + ".mp3";

export function score(stage:string, task:string|null, result:string|null, scene?:Scene):Song {
  // Never announce a result while the last ballots or deaths are still on screen.
  if (scene?.kind==="victory") return scene.winner;
  if (scene?.kind==="ballot") return "vote";
  if (scene?.kind==="deal" || scene?.kind==="night") return "night";
  if (scene) return "day";
  if (stage==="finished") return result==="good" || result==="wolves" ? result : "review";
  if (task==="vote" || task==="sheriffVote") return "vote";
  return stage==="night" ? "night" : "day";
}

export const sounds = {
  good:songs.good+".mp3", wolves:songs.wolves+".mp3",
  deal:"card-deal.mp3", flip:"sfx-card-flip.mp3", night:"sfx-nightfall.mp3",
  dawn:"sfx-daybreak.mp3", departure:"sfx-player-eliminated.wav", wolf:"sfx-werewolf-action.wav",
};
export type Cue = {sound:keyof typeof sounds; at:number; gain:number};
export function ballotTime(i:number, simple:boolean, suspense:boolean) {
  return (simple ? 200 + i*370 : 700 + i*630) + (suspense ? suspenseMs : 0);
}
export function cues(scene:Scene, count:number, god:boolean, simple:boolean, directed:boolean, sheriff?:string|null):Cue[] {
  switch(scene.kind){
    case "deal": {
      const cards:Cue[]=Array.from({length:simple?1:count},(_,i)=>({sound:"deal",at:i*90,gain:simple ? .55 : .26}));
      if(god)cards.push({sound:"flip",at:simple?350:620+count*90,gain:.6});
      return cards;
    }
    case "ballot": {
      const slow=directed && !simple && closeBallot(scene.votes,sheriff);
      return scene.votes.map((_,i)=>({sound:"flip",at:ballotTime(i,simple,slow && i===scene.votes.length-1),gain:.34}));
    }
    case "victory": return []; // Music owns the fanfare when enabled.
    case "burst": return []; // The white wolf king already has a separate sting.
    default: return [{sound:scene.kind,at:0,gain:scene.kind==="departure" ? .36 : .46}];
  }
}
