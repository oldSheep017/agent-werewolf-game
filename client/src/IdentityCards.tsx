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
};
export type CardVariant = "anime" | "flat";
export function cardImage(role: Role, variant: CardVariant = "flat") {
  return `/cards/${role}-${variant}-v1.png`;
}
export const IDENTITY_ORDER: Role[] = ["wolf", "witch", "seer", "villager"];
export function RoleCard({
  role,
  detail = false,
  variant = "flat",
}: {
  role?: Role;
  detail?: boolean;
  variant?: CardVariant;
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
        alt={`${card.name}${variant === "anime" ? "动画" : "扁平插画"}身份卡，卡底标注${card.name}`}
        loading="lazy"
      />
      <figcaption>
        <span className="identity-card-name">{card.name}</span>
        <span>{detail ? card.summary : `${card.camp} · ${card.count} 席`}</span>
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
export function RoleGallery({ variant = "flat" }: { variant?: CardVariant }) {
  return (
    <div className="identity-gallery">
      {IDENTITY_ORDER.map((role) => (
        <RoleCard key={role} role={role} variant={variant} />
      ))}
    </div>
  );
}
