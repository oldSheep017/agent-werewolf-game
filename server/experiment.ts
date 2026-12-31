import { setImmediate } from "node:timers/promises";
import {
  isPack,
  scenarios,
  type Experiment,
  type Scenario,
  type Trial,
} from "../shared/competition";
import { Game, type Action, type Packet } from "./engine";
import { demoAction } from "./provider";
import { tacticalSignals } from "./tactics";

export type Settings = Pick<Experiment, "scenario" | "camp" | "pairs" | "seed">;
export function parseExperiment(params: URLSearchParams): Settings {
  const scenario = params.get("scenario");
  const camp = params.get("camp");
  const pairs = Number(params.get("pairs"));
  const seed = Number(params.get("seed"));
  if (
    !scenario ||
    !Object.hasOwn(scenarios, scenario) ||
    !["good", "wolves"].includes(camp ?? "") ||
    !Number.isInteger(pairs) ||
    pairs < 1 ||
    pairs > 30 ||
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed > 999999
  )
    throw Error("模拟参数无效");
  return {
    scenario: scenario as Scenario,
    camp: camp as Settings["camp"],
    pairs,
    seed,
  };
}

// The baseline and variant restart the same shuffle and tie-break stream for every pair.
function draws(seed: number) {
  return (n: number) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
}

// A deterministic, testable approximation of selected tactics. No model, session or archive.
export function adjustment(p: Packet, a: Action): Partial<Action> | undefined {
  const signals = tacticalSignals(p);
  const legal = p.task.legalTargets;
  const { seers, team, margin, pivot, disputed, push } = signals;
  if (margin !== undefined) {
    if (a.type === "wolfVote") {
      const targetId = seers.find((id) => legal.includes(id) && !team.has(id));
      if (targetId) return { targetId };
    }
    if (a.type === "vote" && margin === 1) {
      const targetId = push ?? legal.find((id) => !team.has(id));
      if (targetId) return { targetId };
    }
    return;
  }
  if (a.type === "inspect" && pivot) return { targetId: pivot };
  if (a.type === "guard" && seers.length === 1 && legal.includes(seers[0]))
    return { targetId: seers[0] };
  if (a.type === "potion" && p.task.potions?.canSave && p.round === 1)
    return { potion: "antidote", targetId: p.task.potions.victim };
  if (
    a.type === "potion" &&
    a.potion === "poison" &&
    a.targetId &&
    disputed.has(a.targetId)
  )
    return { potion: "none", targetId: null };
  if (a.type === "vote" || a.type === "hunterShoot") {
    const results = p.cognition?.ownResults ?? [];
    const hit = results.find(
      (r) => r.alignment === "wolf" && legal.includes(r.targetId)
    );
    if (hit) return { targetId: hit.targetId };
    const independent = new Map<string, Set<string>>();
    for (const r of p.cognition?.reports ?? []) {
      if (
        r.claimed !== "wolf" ||
        disputed.has(r.targetId) ||
        !legal.includes(r.targetId) ||
        results.some((x) => x.targetId === r.targetId)
      )
        continue;
      const sources = independent.get(r.targetId) ?? new Set<string>();
      sources.add(r.playerId);
      independent.set(r.targetId, sources);
    }
    const agreed = [...independent].find(([, sources]) => sources.size >= 2);
    if (agreed) return { targetId: agreed[0] };
  }
}

function simulate(
  options: Settings,
  seed: number,
  variant: boolean,
  trial: Trial
) {
  const king = options.scenario === "wolfKing";
  const game = new Game(
    "demo",
    { rounds: 10, calls: 0 },
    undefined,
    king ? 12 : (Number(options.scenario) as 6 | 9 | 12),
    king ? "wolfKing" : "standard",
    undefined,
    undefined,
    draws(seed)
  );
  game.begin();
  let steps = 0;
  while (!game.s.result) {
    if (++steps > 1200) throw Error("模拟超出行动上限");
    if (!game.task()) {
      game.settle();
      continue;
    }
    const packet = game.packet();
    const pack = isPack(packet.player.role);
    const action = demoAction(packet, (choice) => {
      if (!variant || pack !== (options.camp === "wolves")) return;
      const change = adjustment(packet, choice);
      if (
        change &&
        Object.entries(change).some(([k, v]) => choice[k as keyof Action] !== v)
      ) {
        Object.assign(choice, change);
        choice.strategySummary = "离线对照策略";
        trial.changes++;
      }
    });
    game.apply(action);
    if (action.type === "vote" && !pack && action.targetId) {
      trial.votes++;
      if (isPack(game.s.players.find((x) => x.id === action.targetId)!.role))
        trial.hits++;
    }
  }
  trial.rounds += game.s.round;
  if (game.s.result === options.camp) trial.wins++;
  else if (game.s.result === "draw") trial.draws++;
  else if (game.s.result === "aborted") trial.aborted++;
  else trial.losses++;
}

export async function runExperiment(
  options: Settings,
  cancelled = () => false
): Promise<Experiment> {
  const empty = () => ({
    wins: 0,
    losses: 0,
    draws: 0,
    aborted: 0,
    rounds: 0,
    changes: 0,
    hits: 0,
    votes: 0,
  });
  const baseline = empty(),
    variant = empty();
  for (let i = 0; i < options.pairs; i++) {
    for (const trial of [baseline, variant]) {
      await setImmediate();
      if (cancelled()) throw Error("模拟已取消");
      simulate(options, options.seed + i, trial === variant, trial);
    }
  }
  return { ...options, baseline, variant };
}
