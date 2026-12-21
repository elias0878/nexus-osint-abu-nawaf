import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { reqUser } from "@/lib/auth/server";
import { publicUser } from "@/lib/auth/users";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const r = reqUser(req);
  if (!r) return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
  const [u] = await db.select().from(users).where(eq(users.id, r.id)).limit(1);
  if (!u) return NextResponse.json({ error: "المستخدم غير موجود" }, { status: 401 });
  return NextResponse.json(publicUser(u));
}
