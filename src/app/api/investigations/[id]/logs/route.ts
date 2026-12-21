import { NextResponse } from "next/server";
import { and, asc, eq, gte, ilike, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { investigations, logs } from "@/db/schema";
import { fmtIsoUtc } from "@/lib/format";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * P-05: الأرشيف الكامل للسجل (NDJSON/TXT قابل للتنزيل) — بلا اقتطاع للمحفوظ/الأرشيفي
 * P-23: فلترة منذ/حتى + وحدة + مستوى + هدف/نص
 */
export async function GET(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  const u = new URL(req.url);
  const inv = await db.select({ id: investigations.id, seed: investigations.seed, retention: investigations.retention }).from(investigations).where(eq(investigations.id, id)).limit(1);
  if (!inv.length) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
  const conds: SQL[] = [eq(logs.investigationId, id)];
  const since = u.searchParams.get("since");
  const until = u.searchParams.get("until");
  const unit = u.searchParams.get("unit");
  const level = u.searchParams.get("level");
  const q = u.searchParams.get("q");
  if (since && !Number.isNaN(Date.parse(since))) conds.push(gte(logs.createdAt, new Date(since)));
  if (until && !Number.isNaN(Date.parse(until))) conds.push(lte(logs.createdAt, new Date(until)));
  if (unit) conds.push(sql`(${logs.unit} = ${unit} OR ${logs.message} LIKE ${`%${unit}%`})`);
  if (level) conds.push(eq(logs.level, level));
  if (q) conds.push(ilike(logs.message, `%${q}%`));
  const rows = await db.select().from(logs).where(and(...conds)).orderBy(asc(logs.id)).limit(200_000);
  const format = u.searchParams.get("format") ?? "json";
  const name = `nexus-${id}-log`;
  if (format === "ndjson") {
    const header = JSON.stringify({ _meta: { investigation: id, seed: inv[0].seed, retention: inv[0].retention, exported_at: fmtIsoUtc(new Date()), count: rows.length, filters: { since, until, unit, level, q } } });
    const body = [header, ...rows.map((r) => JSON.stringify({ id: r.id, at: r.createdAt.toISOString(), level: r.level, unit: r.unit, message: r.message }))].join("\n");
    return new NextResponse(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "content-disposition": `attachment; filename="${name}.ndjson"` } });
  }
  if (format === "txt") {
    return new NextResponse(rows.map((r) => `${r.createdAt.toISOString()} [${r.level}]${r.unit ? ` {${r.unit}}` : ""} ${r.message}`).join("\n"), { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${name}.txt"` } });
  }
  const units = await db.selectDistinct({ unit: logs.unit }).from(logs).where(eq(logs.investigationId, id));
  return NextResponse.json({ total: rows.length, logs: rows.slice(-2000), units: units.map((x) => x.unit).filter(Boolean).sort() });
}
