import { duties } from "./wolf-plan";
import { MAX_SPEECH_CHARS, MAX_MONOLOGUE_CHARS, type ValidationPacket } from "./engine";

export function actionContract(packet: ValidationPacket) {
  const type = packet.task.type;
  const properties: Record<string, unknown> = {
    type: { const: type },
    strategySummary: { type: "string", maxLength: 80 },
    monologue: { type: "string", maxLength: MAX_MONOLOGUE_CHARS },
    assessment: {
      type: "object", additionalProperties: false,
      required: ["suspects", "trusted", "intent"],
      properties: {
        ...Object.fromEntries(["suspects", "trusted"].map(key => [key, {
          type: "array", maxItems: 2, items: {
            type: "object", additionalProperties: false, required: ["playerId", "reason"],
            properties: {playerId: {enum: packet.roster.filter(r => r.id !== packet.player.id).map(r => r.id)},
              reason: {type: "string", minLength: 1, maxLength: 60}}
          }
        }])),
        intent: {type: "string", minLength: 1, maxLength: 60}
      }
    },
  };
  if (type === "speak" || type === "lastWords" || type === "wolfDiscuss")
    properties.text = { type: "string", minLength: 1, maxLength: MAX_SPEECH_CHARS };
  else if (type === "sheriffSignup" || type === "sheriffWithdraw")
    properties.agree = { type: "boolean" };
  else if (type === "sheriffDirection")
    properties.direction = { enum: ["left", "right"] };
  else if (type === "potion") {
    const pot = packet.task.potions!;
    properties.potion = {
      enum: [
        "none",
        ...(pot.canSave ? ["antidote"] : []),
        ...(pot.poison ? ["poison"] : []),
      ],
    };
    properties.targetId = { enum: [null, ...packet.task.legalTargets] };
  } else
    properties.targetId = {
      enum: [
        ...packet.task.legalTargets,
        ...(packet.task.allowAbstain ? [null] : []),
      ],
    };
  if (type==="wolfDiscuss") {
    const alive=packet.roster.filter(x=>x.alive).map(x=>x.id);
    properties.wolfPlan={type:"object",additionalProperties:false,required:["duty"],properties:{
      duty:{enum:duties},attack:{enum:alive},push:{enum:alive.filter(id=>id!==packet.player.id)}
    }};
  }
  return {
    type: "object",
    additionalProperties: false,
    required: Object.keys(properties).filter(key => key !== "monologue" && key !== "wolfPlan"),
    properties,
  };
}

