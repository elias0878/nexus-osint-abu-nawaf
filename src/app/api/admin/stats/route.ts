// لوحة إحصاءات الأداء المعمّرة (وحدة + محركات) — التحديث 2026-12-20
// تُقرأ من جدول module_stats (تُحدَّث بعد كل تشغيل وحدة) وحالة كاسرات الدائرة المحفوظة.
// الحماية: المالك/المسؤول فقط (المسار محميّ بالجلسة في proxy).

import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { reqUser } from "@/lib/auth/server";
import { engineBreakerState } from "@/lib/engine/search-engines";
import { loadEngineBlocks } from "@/lib/engine/module-stats";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = reqUser(req);
  if (!u || !(u.isOwner || u.role === "admin")) return NextResponse.json({ error: "unauthorized" }, { status: 403 });

  const rows = (await db.execute(sql`SELECT * FROM module_stats ORDER BY runs DESC`)).rows as Record<string, unknown>[];
  const modules = rows.map((r) => {
    const recent = (Array.isArray(r.recent_ms) ? r.recent_ms : []) as number[];
    const sorted = [...recent].sort((a, b) => a - b);
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    const runs = Number(r.runs ?? 0);
    return {
      module: r.module,
      runs,
      ok: Number(r.ok ?? 0),
      err: Number(r.err ?? 0),
      empty: Number(r.empty ?? 0),
      productive: Number(r.productive ?? 0),
      blocked: Number(r.blocked ?? 0),
      unavailable: Number(r.unavailable ?? 0),
      failed: Number(r.failed ?? 0),
      avg_ms: runs ? Math.round(Number(r.total_ms ?? 0) / runs) : 0,
      max_ms: Number(r.max_ms ?? 0),
      p95_ms: p95,
      avg_cands: runs ? Math.round((Number(r.total_cands ?? 0) / runs) * 10) / 10 : 0,
      last_run_at: r.last_run_at,
    };
  });

  const persisted = await loadEngineBlocks();
  const engines = { memory: engineBreakerState(), persisted: Object.fromEntries(persisted) };

  return NextResponse.json({ at: new Date().toISOString(), modules, engines });
}
