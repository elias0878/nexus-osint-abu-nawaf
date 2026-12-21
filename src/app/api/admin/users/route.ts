import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { cleanOverrides } from "@/lib/auth/perms";
import { audit, reqUser } from "@/lib/auth/server";
import { EMAIL_RE, escalationProblem, publicUser, validRole } from "@/lib/auth/users";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = reqUser(req);
  if (!me) return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
  if (!me.caps.has("manage_users")) return NextResponse.json({ error: "صلاحية «إدارة المستخدمين» مطلوبة" }, { status: 403 });
  const rows = await db.select().from(users).orderBy(asc(users.id));
  return NextResponse.json(rows.map(publicUser));
}

/** إنشاء حساب — لا تسجيل ذاتي: المالك أو من يملك «إدارة المستخدمين» فقط */
export async function POST(req: Request) {
  const me = reqUser(req);
  if (!me) return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
  if (!me.caps.has("manage_users")) return NextResponse.json({ error: "صلاحية «إدارة المستخدمين» مطلوبة" }, { status: 403 });
  let body: { email?: string; name?: string; password?: string; role?: string; permissions?: { grant?: string[]; deny?: string[] }; mustChangePassword?: boolean; note?: string; active?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "بريد إلكتروني غير صالح" }, { status: 400 });
  const role = body.role ?? "operator";
  if (!validRole(role)) return NextResponse.json({ error: "دور غير معروف" }, { status: 400 });
  const permissions = cleanOverrides(body.permissions);
  const esc = escalationProblem(me, { role, permissions });
  if (esc) return NextResponse.json({ error: esc }, { status: 403 });
  const pw = String(body.password ?? "");
  const prob = passwordProblem(pw, email);
  if (prob) return NextResponse.json({ error: prob }, { status: 400 });
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (exists) return NextResponse.json({ error: "يوجد حساب بهذا البريد" }, { status: 409 });
  const [u] = await db
    .insert(users)
    .values({
      email,
      name: String(body.name ?? "").trim().slice(0, 80),
      passwordHash: await hashPassword(pw),
      role,
      permissions,
      active: body.active !== false,
      mustChangePassword: body.mustChangePassword !== false,
      note: String(body.note ?? "").slice(0, 500),
      createdBy: me.email,
    })
    .returning();
  await audit(req, { userId: u.id, email, event: "user_created", actor: me.email, detail: `الدور: ${role}${permissions.grant.length ? ` · منح: ${permissions.grant.join(",")}` : ""}${permissions.deny.length ? ` · سحب: ${permissions.deny.join(",")}` : ""}` });
  return NextResponse.json(publicUser(u), { status: 201 });
}
