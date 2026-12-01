import assert from "node:assert/strict";
import { test } from "node:test";
import { replayChapters, type State } from "../server/engine";

function frame(
  partial: Pick<State, "stage"> & Partial<Pick<State, "round" | "sheriffStage" | "tasks" | "events">>,
) {
  return {
    round: 0,
    sheriffStage: null,
    tasks: [],
    events: [],
    ...partial,
  };
}

test("replay chapters group a match into night, speech, vote and settlement", () => {
  const chapters = replayChapters([
    frame({ stage: "ready" }),
    frame({ stage: "night", round: 1 }),
    frame({ stage: "night", round: 1, tasks: [{ kind: "wolfVote", playerId: "p1" }] }),
    frame({ stage: "day", round: 1, tasks: [{ kind: "speak", playerId: "p2" }] }),
    frame({ stage: "day", round: 1, tasks: [{ kind: "vote", playerId: "p2" }] }),
    frame({ stage: "day", round: 1, tasks: [{ kind: "lastWords", playerId: "p3" }] }),
    frame({ stage: "finished", round: 1 }),
  ]);
  assert.deepEqual(
    chapters.map((chapter) => chapter.label),
    ["未开局", "第 1 夜", "第 1 日发言", "第 1 日投票", "第 1 日结算", "终局"],
  );
  assert.equal(chapters[1].cursor, 1);
  assert.equal(chapters[2].cursor, 3);
});
