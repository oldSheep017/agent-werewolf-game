export type Metrics = {
  calls: number;
  failures: number;
  elapsedMs: number;
  inputTokens: number;
  outputTokens: number;
  unknownUsage: number;
};
export type Match = {
  awareness: import("./awareness").AwarenessRow[];
  inspected: number;
  id: string;
  created: string;
  mode: "model" | "demo";
  size: number;
  board: string;
  round: number;
  result: "good" | "wolves" | "draw" | "aborted" | null;
  speeches: number;
  chars: number;
  cost: number | null;
  usage: Metrics | null;
  models: { id: string; usage: Metrics }[];
  cast: {
    id: string | null;
    votes: number;
    hits: number;
    name: string;
    portrait: string;
    model: string | null;
    speeches: number;
    chars: number;
    won: boolean | null;
    mood: string[];
  }[];
};
export type VoiceEvent = {
  persona: string;
  voice: string;
  provider: string;
  model: string;
  source: "现场" | "试听" | "制作室" | "回放";
  outcome: "合成" | "命中" | "失败" | "未命中";
  chars: number;
  seconds: number;
  elapsed: number;
};
export type Snapshot = {
  levels: import("./model-level").ModelLevel[];
  battles: import("./competition").BattleSeat[];
  games: Match[];
  skipped: number;
  updated: string;
  voices: (VoiceEvent & { day: string; count: number })[];
};

// Use submitted text length. No vendor billing units or discounts are inferred.
export function voiceUsage(rows: Snapshot["voices"]) {
  let hits=0,generated=0,misses=0,failed=0,chars=0,savedChars=0;
  for(const r of rows){
    switch(r.outcome){
      case "合成": generated+=r.count; chars+=r.chars;break;
      case "命中": hits+=r.count;savedChars+=r.chars;break;
      case "未命中": misses+=r.count;break;
      case "失败": failed+=r.count;break;
    }
  }
  const total=hits+generated+misses+failed;
  return {total,hits,generated,misses,failed,chars,savedChars,hitRatio:total?hits/total:null};
}

export function voiceEstimate(chars:number, unitPrice:string) {
  if(!unitPrice.trim())return null;
  const price=Number(unitPrice);
  const estimate=chars*price/10000;
  return Number.isFinite(estimate) && price>=0?estimate:null;
}
