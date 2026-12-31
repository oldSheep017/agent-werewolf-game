export const actionLabels = {
  speak: "公开发言", lastWords: "遗言", vote: "放逐投票",
  wolfDiscuss: "狼人夜聊", wolfVote: "狼人袭击", inspect: "预言家查验",
  potion: "女巫用药", guard: "守卫守护", hunterShoot: "猎人开枪", wolfBomb: "白狼王自爆",
  sheriffSignup: "上警", sheriffWithdraw: "退水", sheriffVote: "警长投票",
  sheriffDirection: "发言方向", badgeHandover: "警徽移交",
} as const;
export type ActionKind = keyof typeof actionLabels;
export const actionKinds = Object.keys(actionLabels) as ActionKind[];
export const admissionLabels = { strict: "严格通过", compatible: "兼容通过", blocked: "拒绝准入" } as const;
export type AdmissionStatus = keyof typeof admissionLabels;
export type ActionMatrix = Partial<Record<ActionKind, AdmissionStatus>>;

// A partial pass never certifies the untested actions.
export function summarizeAdmission(matrix: ActionMatrix) {
  const blocked = actionKinds.filter(k => matrix[k] === "blocked");
  const tested = actionKinds.filter(k => matrix[k] !== undefined).length;
  const status: AdmissionStatus | undefined = blocked.length ? "blocked" :
    tested !== actionKinds.length ? undefined :
    actionKinds.some(k => matrix[k] === "compatible") ? "compatible" : "strict";
  return { tested, blocked, status };
}
