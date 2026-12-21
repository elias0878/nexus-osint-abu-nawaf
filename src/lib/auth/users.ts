// تمثيل المستخدم للواجهة + قواعد منع تصعيد الصلاحيات
import { users } from "@/db/schema";
import { cleanOverrides, decisionCaps, effectiveCaps, roleName } from "@/lib/auth/perms";
import type { ReqUser } from "@/lib/auth/server";
import { ROLE_MAP, type RoleId } from "@/lib/roles";

export type UserRow = typeof users.$inferSelect;

export function publicUser(u: UserRow) {
  const caps = effectiveCaps({ role: u.role, isOwner: u.isOwner, permissions: u.permissions });
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    roleName: u.isOwner ? "المالك" : roleName(u.role),
    isOwner: u.isOwner,
    permissions: cleanOverrides(u.permissions),
    caps,
    decide: decisionCaps({ role: u.role, isOwner: u.isOwner, permissions: u.permissions }, caps),
    active: u.active,
    mustChangePassword: u.mustChangePassword,
    locked: Boolean(u.lockedUntil && u.lockedUntil.getTime() > Date.now()),
    lockedUntil: u.lockedUntil?.toISOString() ?? null,
    failedLogins: u.failedLogins,
    note: u.note,
    createdBy: u.createdBy,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    lastLoginIp: u.lastLoginIp,
  };
}
export type PublicUser = ReturnType<typeof publicUser>;

export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

export function validRole(r: unknown): r is RoleId {
  return typeof r === "string" && ROLE_MAP.has(r as RoleId);
}

/** لا يمنح أحد صلاحية لا يملكها هو (إلا المالك) */
export function escalationProblem(actor: ReqUser, target: { role: string; permissions: { grant?: string[]; deny?: string[] } }): string | null {
  if (actor.isOwner) return null;
  const caps = effectiveCaps({ role: target.role, isOwner: false, permissions: target.permissions });
  const extra = caps.filter((c) => !actor.caps.has(c));
  return extra.length ? `لا يمكنك منح صلاحيات لا تملكها: ${extra.join("، ")}` : null;
}
