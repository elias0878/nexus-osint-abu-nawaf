// P-04/P-10: بوابة الصلاحيات وطابور الموافقات (نمط SamiGPT gated tools)
// الهوية والدور والصلاحيات الفعلية يحقنها proxy.ts بعد التحقق من جلسة المستخدم (ولا يُقبل ما يرسله العميل)،
// والخادم يفرض المصفوفة: إجراء خارج القدرات = 403، إجراء حدّي بلا صلاحية قرار = طلب موافقة 202.
import { NextResponse } from "next/server";
import { db } from "@/db";
import { approvals } from "@/db/schema";
import { ACTION_LABELS, GATED_TOOLS, ROLE_MAP, type ActionId, type RoleId } from "@/lib/roles";
import { reqUser } from "@/lib/auth/server";

export function roleOf(req: Request): RoleId {
  const r = (req.headers.get("x-nexus-role") ?? "operator") as RoleId;
  return ROLE_MAP.has(r) ? r : "operator";
}

export function actorOf(req: Request): string {
  const u = reqUser(req);
  const role = roleOf(req);
  if (!u) return ROLE_MAP.get(role)!.name;
  const name = (u.name || u.email).trim().slice(0, 60);
  return `${name} (${u.isOwner ? "المالك" : ROLE_MAP.get(role)!.tier})`;
}

/** هل يملك صاحب الطلب الإجراء؟ (الصلاحيات الفعلية: الدور + المنح − السحب، والمالك كل شيء) */
export function canReq(req: Request, action: ActionId): boolean {
  return reqUser(req)?.caps.has(action) ?? false;
}

/** هل يملك صلاحية القرار المباشر (بلا طابور موافقة)؟ */
export function decidesReq(req: Request, action: ActionId): boolean {
  return reqUser(req)?.decide.has(action) ?? false;
}

/**
 * يعيد null إذا سُمح بالتنفيذ المباشر، وإلا استجابة جاهزة (403 أو 202 مع رقم طلب الموافقة).
 * الإجراءات الحدّية لمن لا يملك صلاحية القرار تُسجَّل في الطابور مع حمولتها لتُنفَّذ بعد الاعتماد.
 */
export async function gate(
  req: Request,
  action: ActionId,
  opts: { investigationId?: number | null; payload?: Record<string, unknown>; reason?: string } = {},
): Promise<NextResponse | null> {
  const role = roleOf(req);
  const u = reqUser(req);
  if (!u) return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
  if (GATED_TOOLS.includes(action) && !u.decide.has(action)) {
    const [row] = await db
      .insert(approvals)
      .values({
        investigationId: opts.investigationId ?? null,
        action,
        requestedBy: actorOf(req),
        payload: opts.payload ?? {},
        reason: opts.reason ?? "",
      })
      .returning({ id: approvals.id });
    return NextResponse.json(
      {
        pendingApproval: true,
        approvalId: row.id,
        message: `«${ACTION_LABELS[action]}» إجراء حدّي يتطلب موافقة المشرف (T3) — أُرسل الطلب #${row.id} إلى طابور الموافقات`,
      },
      { status: 202 },
    );
  }
  if (!u.caps.has(action)) {
    return NextResponse.json({ error: `صلاحية غير كافية: «${ACTION_LABELS[action]}» خارج قدرات ${ROLE_MAP.get(role)!.name}` }, { status: 403 });
  }
  return null;
}
