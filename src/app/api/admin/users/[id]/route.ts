import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { cleanOverrides } from "@/lib/auth/perms";
import { audit, reqUser } from "@/lib/auth/server";
import { escalationProblem, publicUser, validRole } from "@/lib/auth/users";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function load(req: Request, ctx: Ctx) {
  const me = reqUser(req);
  if (!me) return { err: NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 }) };
  if (!me.caps.has("manage_users")) return { err: NextResponse.json({ error: "صلاحية «إدارة المستخدمين» مطلوبة" }, { status: 403 }) };
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return { err: NextResponse.json({ error: "رقم غير صالح" }, { status: 400 }) };
  const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!u) return { err: NextResponse.json({ error: "المستخدم غير موجود" }, { status: 404 }) };
  if (u.isOwner && !me.isOwner) return { err: NextResponse.json({ error: "حساب المالك لا يُعدَّل إلا من المالك نفسه" }, { status: 403 }) };
  return { me, u };
}

export async function PATCH(req: Request, ctx: Ctx) {
  const l = await load(req, ctx);
  if ("err" in l) return l.err;
  const { me, u } = l;
  let body: { name?: string; role?: string; permissions?: { grant?: string[]; deny?: string[] }; active?: boolean; password?: string; mustChangePassword?: boolean; revokeSessions?: boolean; unlock?: boolean; note?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const self = u.id === me.id;
  const set: Omit<Partial<typeof users.$inferInsert>, "sessionVersion"> & { sessionVersion?: ReturnType<typeof sql> } = { updatedAt: new Date() };
  const changes: string[] = [];
  let bump = false;

  if (body.name !== undefined) {
    set.name = String(body.name).trim().slice(0, 80);
    changes.push("الاسم");
  }
  if (body.note !== undefined) set.note = String(body.note).slice(0, 500);
  if (body.role !== undefined || body.permissions !== undefined) {
    if (u.isOwner) return NextResponse.json({ error: "صلاحيات المالك كاملة دائماً ولا تُعدَّل" }, { status: 400 });
    const role = body.role ?? u.role;
    if (!validRole(role)) return NextResponse.json({ error: "دور غير معروف" }, { status: 400 });
    const permissions = body.permissions !== undefined ? cleanOverrides(body.permissions) : cleanOverrides(u.permissions);
    const esc = escalationProblem(me, { role, permissions });
    if (esc) return NextResponse.json({ error: esc }, { status: 403 });
    if (self && !me.isOwner && !(role === "admin" || permissions.grant.includes("manage_users")) && me.caps.has("manage_users"))
      return NextResponse.json({ error: "لا يمكنك سحب صلاحية إدارة المستخدمين من نفسك" }, { status: 400 });
    set.role = role;
    set.permissions = permissions;
    if (role !== u.role) changes.push(`الدور ${u.role}→${role}`);
    if (body.permissions !== undefined) changes.push(`الصلاحيات (منح: ${permissions.grant.join(",") || "—"} · سحب: ${permissions.deny.join(",") || "—"})`);
  }
  if (body.active !== undefined && body.active !== u.active) {
    if (self) return NextResponse.json({ error: "لا يمكنك تعطيل حسابك" }, { status: 400 });
    if (u.isOwner) return NextResponse.json({ error: "لا يمكن تعطيل المالك" }, { status: 400 });
    set.active = Boolean(body.active);
    bump = true;
    changes.push(body.active ? "تفعيل" : "تعطيل");
  }
  if (body.password) {
    const prob = passwordProblem(body.password, u.email);
    if (prob) return NextResponse.json({ error: prob }, { status: 400 });
    set.passwordHash = await hashPassword(body.password);
    set.mustChangePassword = self ? false : body.mustChangePassword !== false;
    set.failedLogins = 0;
    set.lockedUntil = null;
    bump = !self;
    changes.push("إعادة تعيين كلمة المرور");
  } else if (body.mustChangePassword !== undefined && !self) {
    set.mustChangePassword = Boolean(body.mustChangePassword);
    changes.push(body.mustChangePassword ? "إلزام بتغيير كلمة المرور" : "إلغاء إلزام تغيير كلمة المرور");
  }
  if (body.unlock) {
    set.failedLogins = 0;
    set.lockedUntil = null;
    changes.push("فك القفل");
  }
  if (body.revokeSessions) {
    if (self) return NextResponse.json({ error: "استخدم «تسجيل الخروج» لجلستك؛ هذا الإجراء للمستخدمين الآخرين" }, { status: 400 });
    bump = true;
    changes.push("إنهاء كل الجلسات");
  }
  if (bump) set.sessionVersion = sql`${users.sessionVersion} + 1`;
  const [fresh] = await db.update(users).set(set).where(eq(users.id, u.id)).returning();
  const ev = body.active === false ? "user_disabled" : body.active === true ? "user_enabled" : body.password ? "password_reset" : body.revokeSessions ? "sessions_revoked" : body.permissions !== undefined || body.role !== undefined ? "permissions_changed" : "user_updated";
  await audit(req, { userId: u.id, email: u.email, event: ev, actor: me.email, detail: changes.join(" · ") });
  return NextResponse.json(publicUser(fresh));
}

export async function DELETE(req: Request, ctx: Ctx) {
  const l = await load(req, ctx);
  if ("err" in l) return l.err;
  const { me, u } = l;
  if (u.isOwner) return NextResponse.json({ error: "لا يمكن حذف حساب المالك" }, { status: 400 });
  if (u.id === me.id) return NextResponse.json({ error: "لا يمكنك حذف حسابك" }, { status: 400 });
  await db.delete(users).where(eq(users.id, u.id));
  await audit(req, { userId: u.id, email: u.email, event: "user_deleted", actor: me.email, detail: `${u.name || u.email} (${u.role})` });
  return NextResponse.json({ ok: true });
}
