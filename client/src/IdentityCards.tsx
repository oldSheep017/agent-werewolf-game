import React from "react";
import { FOOL_RULE, GUARD_WITCH_RULE, hunterRule, WOLF_KING_RULE, type Role } from "../../shared/boards";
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
    summary: "解药、毒药各一瓶，每夜最多用一种，也可不用。解药尚在时能看到刀口，仅首夜可以自救。" + GUARD_WITCH_RULE,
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
    summary: "每夜守护一名存活玩家，可以自守，不能连续两夜守同一人。守护能挡狼刀，不能挡毒药。" + GUARD_WITCH_RULE,
    count: 1,
  },
  hunter: {
    name: "猎人",
    camp: "好人阵营",
    summary: hunterRule(true),
    count: 1,
  },
  fool: {
    name: "白痴",
    camp: "好人阵营",
    summary: FOOL_RULE,
    count: 1,
  },
  wolfKing: {
    name: "白狼王",
    camp: "狼人阵营",
    summary: WOLF_KING_RULE,
    count: 1,
  },
};
export function cardImage(role: Role) {
  return `/cards/${role}.webp`;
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
  count,
}: {
  role?: Role;
  detail?: boolean;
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
          <span aria-hidden="true">✦</span>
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
        src={cardImage(role)}
        alt=""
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
  counts,
}: {
  counts?: Partial<Record<Role, number>>;
}) {
  return (
    <div className="identity-gallery">
      {IDENTITY_ORDER.map((role) => (
        <RoleCard
          key={role}
          role={role}
          count={counts ? (counts[role] ?? 0) : undefined}
        />
      ))}
    </div>
  );
}
