import {
  isPack,
  scenarios,
  type BattleSeat,
  type Scenario,
} from "../shared/competition";
import { detectAwareness } from "./awareness";
import { speechIndex } from "./public-record";
import { packetCognition, publicDeclarations, seatReview } from "./cognition";
import type { State } from "./engine";
import { seatQuality } from "./quality";
import { similarSpeech } from "./character-engine/dialogue";

// Never associate the leaderboard with a match ID, a persona or a seat in the API.
export function battleSeats(s: State): BattleSeat[] {
  if (
    s.mode !== "model" ||
    s.stage !== "finished" ||
    !["good", "wolves"].includes(s.result ?? "")
  )
    return [];
  const day = new Date(Date.parse(s.createdAt) + 8 * 3600000)
    .toISOString()
    .slice(0, 10);
  const board =
    scenarios[
      (s.board === "wolfKing" ? s.board : String(s.players.length)) as Scenario
    ];
  const people = new Map(s.players.map((p) => [p.id, p]));
  const declarations = publicDeclarations(s.events, s.players);
  const publicEvents = s.events.filter((e) => e.audience === "public");
  const ballots = publicEvents.filter((e) => e.type === "votes");
  const exits = publicEvents.filter((e) => e.type === "exile");
  return s.players.flatMap((p) => {
    const audits = (s.audits ?? []).filter((a) => a.playerId === p.id);
    const models = new Set(
      audits.flatMap((a) => (a.modelId ? [a.modelId] : []))
    );
    const versions = new Set(
      audits.filter((a) => a.response).map((a) => a.tacticsVersion)
    );
    if (p.agent?.modelId) models.add(p.agent.modelId);
    if (
      models.size !== 1 ||
      models.has("unknown") ||
      s.events.some(
        (e) =>
          e.playerId === p.id && e.type === "strategy" && e.text === "真人发言"
      )
    )
      return [];
    const wolf = isPack(p.role);
    const rounds = new Set<number>();
    let reviewedHits = 0, flaggedHits = 0;
    let votes = 0,
      hits = 0,
      misexiles = 0,
      days = 0;
    for (const e of ballots) {
      const cast = (e.data as { votes?: Record<string, string | null> })?.votes;
      if (!cast || !Object.hasOwn(cast, p.id)) continue;
      rounds.add(e.round);
      const target = people.get(cast[p.id] ?? "");
      if (!wolf && target) {
        votes++;
        if (!isPack(target.role)) continue;
        hits++;
        // Outcome comes from the revealed ballot. Review only the accepted
        // rationale at the same vote, never corrections, promises or later events.
        const runoff = !!(e.data as {runoff?:boolean})?.runoff || e.stage === "tie";
        const audit = audits.find(a => a.kind === "vote" && a.response?.targetId === target.id &&
          a.packet?.round === e.round && (a.packet.stage === "tie") === runoff);
        const action = audit?.response;
        const q = audit?.packet;
        if (!audit || !action || !q?.player || !q.task || !Array.isArray(q.roster) ||
            !Array.isArray(q.memory) || !(action.strategySummary || action.assessment)) continue;
        const memory = s.events.slice(0, audit.atEvent).filter(ev=>ev.audience==="public");
        const index = packetCognition(q.player,memory,q.roster,q.board);
        const issue = detectAwareness({
          ...q, speechIndex:speechIndex({...q,memory}),
          cognition:{...index,ownResults:q.cognition?.ownResults}
        },{...action,monologue:undefined});
        reviewedHits++;
        if (issue && ["01","02","11","12","15","23","40","41","96","97","98","99","102","103"].includes(issue))
          flaggedHits++;
      }
    }
    if (wolf)
      for (const e of exits) {
        if (!rounds.has(e.round)) continue;
        const exit = e.data as { exiled?: string; foolReveal?: boolean };
        const target = people.get(exit?.exiled ?? "");
        days++;
        if (target && !exit?.foolReveal && !isPack(target.role)) misexiles++;
      }
    const review = seatReview(p, s.events, declarations);
    const { reads, aligned } = seatQuality(s, p.id, review, {
      votes,
      correctVotes: hits,
    });
    const lines = publicEvents.filter(
      (e) => e.type === "speech" && e.playerId === p.id
    );
    const repeats = lines.filter(
      (e, i) => i > 0 && similarSpeech(e.text, lines[i - 1].text)
    ).length;
    return [
      {
        version:
          versions.size > 1 ? "混合" : versions.has("p0.1.4") ? "P0.1.4" : versions.has("p0.1.3") ? "P0.1.3" : versions.has("p0.1.2") ? "P0.1.2" : versions.has("p0.1.1") ? "P0.1.1" : versions.has("p1.4-r3") ? "P1.4-R3" : versions.has("p1.4") ? "P1.4" : versions.has("p1.3") ? "P1.3" : versions.has("p1.2") ? "P1.2" : versions.has("p1.1") ? "P1.1" : versions.has("p1") ? "P1" : "未标记",
        model: [...models][0],
        checks: {
          accepted: audits.filter(a => a.response).length,
          facts: audits.some(a => a.awareness && ["01","02","03","36","07","11","15","31","38","40","43","44","68","72","96","97","98","99","23","41","100","101","102","103","104"].includes(a.awareness)),
          cover: wolf && audits.some(a => a.awareness === "29"),
          format: audits.some(a => /JSON|私有局势判断格式|assessment|字段不合法/.test(a.error ?? "")),
        },
        role: p.role,
        day,
        board,
        won: (s.result === "wolves") === wolf,
        votes,
        hits,
        reviewedHits,
        flaggedHits,
        reads,
        aligned,
        days,
        misexiles,
        repeats,
        comparisons: Math.max(0, lines.length - 1),
      },
    ];
  });
}
