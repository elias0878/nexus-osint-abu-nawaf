// الصلاحيات الفعلية = صلاحيات الدور ∪ المنح الفردية − السحب الفردي · المالك = كل شيء
import { ACTION_LABELS, GATED_TOOLS, ROLE_MAP, type ActionId, type RoleId } from "@/lib/roles";

export const ALL_ACTIONS = Object.keys(ACTION_LABELS) as ActionId[];
export interface PermOverrides {
  grant?: string[];
  deny?: string[];
}
export interface PermSubject {
  role: string;
  isOwner: boolean;
  permissions: PermOverrides | null | undefined;
}

const isAction = (x: string): x is ActionId => (ALL_ACTIONS as string[]).includes(x);

export function cleanOverrides(p: PermOverrides | null | undefined): { grant: ActionId[]; deny: ActionId[] } {
  const grant = [...new Set((p?.grant ?? []).filter(isAction))];
  const deny = [...new Set((p?.deny ?? []).filter(isAction))].filter((a) => !grant.includes(a));
  return { grant, deny };
}

export function effectiveCaps(u: PermSubject): ActionId[] {
  if (u.isOwner) return [...ALL_ACTIONS];
  const r = ROLE_MAP.get(u.role as RoleId) ?? ROLE_MAP.get("operator")!;
  const o = cleanOverrides(u.permissions);
  const s = new Set<ActionId>(r.capabilities);
  for (const g of o.grant) s.add(g);
  for (const d of o.deny) s.delete(d);
  return ALL_ACTIONS.filter((a) => s.has(a));
}

/** صلاحية القرار المباشر في الإجراءات الحدّية (بلا طابور موافقة): من الدور، أو منح فردي صريح، أو المالك */
export function decisionCaps(u: PermSubject, caps = effectiveCaps(u)): ActionId[] {
  if (u.isOwner) return [...ALL_ACTIONS];
  const r = ROLE_MAP.get(u.role as RoleId) ?? ROLE_MAP.get("operator")!;
  const o = cleanOverrides(u.permissions);
  return caps.filter((a) => !GATED_TOOLS.includes(a) || r.decision_authority[a] === true || o.grant.includes(a));
}

export function roleName(role: string): string {
  return ROLE_MAP.get(role as RoleId)?.name ?? role;
}
