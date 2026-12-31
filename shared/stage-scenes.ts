// Presentation is derived from the public event log. No private ballot or
// night action can start a cue, including when watching in the god view.
type StageEvent = {
  id: number; round: number; type: string; audience: unknown; playerId?: string; data?: unknown;
};
export type Ballot = { voter: string; target: string | null };
export type Scene = { id: number; round: number; ms: number } & (
  | { kind: "deal" | "night" | "dawn" | "burst" }
  | { kind: "ballot"; votes: Ballot[]; runoff: boolean; result: string }
  | { kind: "victory"; winner: "good" | "wolves" }
  | { kind: "departure"; ids: string[]; title: string }
);

export function stageScenes(events: readonly StageEvent[], count: number, result?: string | null): Scene[] {
  const scenes: Scene[] = [];
  for (const e of events) {
    if (e.audience !== "public") continue;
    const base = { id: e.id, round: e.round };
    const data = (e.data ?? {}) as {
      dead?: string[]; exiled?: string; foolReveal?: boolean; targetId?: string;
      votes?: Record<string, string | null>; runoff?: boolean;
    };
    const departure = (ids: string[], title: string) => {
      if (ids.length) scenes.push({...base, kind:"departure", ids, title, ms:2400});
    };
    switch (e.type) {
      case "result":
        if (result === "good" || result === "wolves")
          scenes.push({...base, kind:"victory", winner:result, ms:7600});
        break;
      case "night":
        if (e.round === 1) scenes.push({...base, kind:"deal", ms:2850 + count * 90});
        scenes.push({...base, kind:"night", ms:1800});
        break;
      case "dawn":
        scenes.push({...base, kind:"dawn", ms:1850});
        if (Array.isArray(data.dead)) departure(data.dead, "昨夜离席");
        break;
      case "votes": {
        const votes = Object.entries(data.votes ?? {}).map(([voter,target]) => ({voter,target}));
        if (votes.length) scenes.push({...base, kind:"ballot", votes, runoff:!!data.runoff,
          ms:700 + votes.length * 630 + 1450, result:"计票完毕"});
        break;
      }
      case "exile":
      case "tie": {
        const ballot = scenes.at(-1);
        if (ballot?.kind === "ballot") {
          if (e.type === "tie") ballot.result = "最高票平票 · 进入加赛";
          else if (!data.exiled) ballot.result = "本轮无人放逐";
          else if (data.foolReveal) ballot.result = "白痴翻牌 · 免于放逐";
        }
        if (data.exiled && !data.foolReveal) departure([data.exiled], "投票放逐");
        break;
      }
      case "hunterShoot":
        if (data.targetId) departure([data.targetId], "猎人带走");
        break;
      case "wolfBomb":
        if (e.playerId && data.targetId) {
          scenes.push({...base, kind:"burst", ms:1350});
          departure([e.playerId, data.targetId], "白狼王自爆");
        }
    }
  }
  return scenes;
}

export function duration(scene: Scene, simple: boolean) {
  if (simple && scene.kind==="victory") return 4200;
  return simple ? (scene.kind === "ballot" ? 1000 + scene.votes.length * 370 : 1100) : scene.ms;
}

// Inspect only previously opened votes. The final target must not influence the cut.
export function closeBallot(votes: Ballot[], sheriff?:string|null) {
  if (votes.length<2) return false;
  const totals=new Map<string,number>();
  for(const {voter,target} of votes.slice(0,-1)) {
    if (target) totals.set(target,(totals.get(target) ?? 0)+(voter===sheriff?1.5:1));
  }
  const [first,second=0]=[...totals.values()].sort((a,b)=>b-a);
  return first!==undefined && first-second <= (votes.at(-1)?.voter===sheriff ? 1.5 : 1);
}

export const suspenseMs=1050;
export function shotDuration(scene:Scene,simple:boolean,directed:boolean,sheriff?:string|null) {
  const base=duration(scene,simple);
  if(simple || !directed) return base;
  if(scene.kind==="departure") return base+900;
  if(scene.kind==="ballot" && closeBallot(scene.votes,sheriff)) return base+suspenseMs;
  return base;
}
