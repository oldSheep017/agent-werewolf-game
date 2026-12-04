import React from "react";
import type { Role } from "../../server/engine";
export const IDENTITY_CARDS: Record<
  Role,
  { name: string; camp: string; summary: string; count: number }
> = {
  wolf: {
    name: "狼人",
    camp: "狼人阵营",
    summary: "夜间与同伴讨论并选择袭击目标，白天自主伪装与说服。",
    count: 2,
  },
  witch: {
    name: "女巫",
    camp: "好人阵营",
    summary: "解药、毒药各一瓶，每夜最多使用一种，仅首夜可以自救。",
    count: 1,
  },
  seer: {
    name: "预言家",
    camp: "好人阵营",
    summary: "每夜查验一名其他存活玩家，只得到“狼人 / 好人”的结果。",
    count: 1,
  },
  villager: {
    name: "村民",
    camp: "好人阵营",
    summary: "根据公开发言与投票记录推理，投票寻找并放逐狼人。",
    count: 2,
  },
  guard: {
    name: "守卫",
    camp: "好人阵营",
    summary: "每夜守护一名存活玩家（可守护自己），不能连续两夜守护同一人，被守护者当夜免于狼人袭击。",
    count: 1,
  },
  hunter: {
    name: "猎人",
    camp: "好人阵营",
    summary: "无主动夜间行动；被放逐或被狼人夜杀时开枪带走一名存活玩家（被女巫毒杀不触发）。",
    count: 1,
  },
  fool: {
    name: "白痴",
    camp: "好人阵营",
    summary: "无主动夜间行动；被放逐时翻牌免于放逐但失去投票权，被夜杀或毒杀时正常死亡。",
    count: 1,
  },
  wolfKing: {
    name: "白狼王",
    camp: "狼人阵营",
    summary: "放逐发言时，可在任意一位玩家开口前自爆，带走场上任意一名其他存活玩家，并跳过剩余发言和投票，直接进入黑夜。被票出局、被毒或被猎人开枪都不能发动。",
    count: 1,
  },
};
export type CardVariant = "anime" | "flat" | "storybook";
export function cardImage(role: Role, variant: CardVariant = "flat") {
  if (variant === "storybook") return `/cards/${role}-storybook.jpg`;
  const version = role === "wolf" || role === "witch" || role === "seer" || role === "villager" ? "v1" : "v2";
  return `/cards/${role}-${variant}-${version}.png`;
}
export const IDENTITY_ORDER: Role[] = [
  "wolf",
  "witch",
  "seer",
  "villager",
  "guard",
  "hunter",
  "fool",
  "wolfKing",
];
export function RoleCard({
  role,
  detail = false,
  variant = "flat",
  count,
}: {
  role?: Role;
  detail?: boolean;
  variant?: CardVariant;
  /** Seats this role occupies in the current line-up; 0 means not dealt. */
  count?: number;
}) {
  if (!role)
    return (
      <figure
        className="identity-card identity-card-hidden"
        aria-label="身份未公开"
      >
        <div className="identity-card-back">
          <span aria-hidden="true">?</span>
          <b>身份未公开</b>
          <small>终局揭晓</small>
        </div>
      </figure>
    );
  const card = IDENTITY_CARDS[role];
  return (
    <figure
      className={`identity-card role-${role}`}
      data-role={role}
      aria-label={`${card.name}身份卡`}
    >
      <img
        src={cardImage(role, variant)}
        alt={`${card.name}${variant === "storybook" ? "绘本" : variant === "anime" ? "动画" : "扁平插画"}身份卡`}
        loading="lazy"
      />
      <figcaption>
        <span className="identity-card-name">{card.name}</span>
        <span>
          {detail
            ? card.summary
            : count === 0
              ? `${card.camp} · 本局未启用`
              : `${card.camp} · ${count ?? card.count} 席`}
        </span>
      </figcaption>
    </figure>
  );
}
export function RoleBadge({ role }: { role?: Role }) {
  return (
    <span className={`role-label role-${role ?? "hidden"}`}>
      <i aria-hidden="true" />
      {role ? IDENTITY_CARDS[role].name : "身份未公开"}
    </span>
  );
}
export function RoleGallery({
  variant = "flat",
  counts,
}: {
  variant?: CardVariant;
  counts?: Partial<Record<Role, number>>;
}) {
  return (
    <div className="identity-gallery">
      {IDENTITY_ORDER.map((role) => (
        <RoleCard
          key={role}
          role={role}
          variant={variant}
          count={counts ? (counts[role] ?? 0) : undefined}
        />
      ))}
    </div>
  );
}
