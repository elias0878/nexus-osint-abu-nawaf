import { NextResponse } from "next/server";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { authEvents } from "@/db/schema";
import { EVENT_LABELS, reqUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = reqUser(req);
  if (!me) return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
  if (!me.caps.has("view_audit") && !me.caps.has("manage_users")) return NextResponse.json({ error: "صلاحية «عرض سجل التدقيق» مطلوبة" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const limit = Math.min(500, Math.max(10, Number(sp.get("limit") ?? 200) || 200));
  const conds: SQL[] = [];
  if (sp.get("email")) conds.push(eq(authEvents.email, String(sp.get("email")).toLowerCase()));
  if (sp.get("event")) conds.push(eq(authEvents.event, String(sp.get("event"))));
  const rows = await db
    .select()
    .from(authEvents)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(authEvents.id))
    .limit(limit);
  return NextResponse.json({ events: rows.map((r) => ({ ...r, label: EVENT_LABELS[r.event] ?? r.event, createdAt: r.createdAt.toISOString() })), labels: EVENT_LABELS });
}
