import { NextResponse } from "next/server";
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { approvals, entities, investigations, results } from "@/db/schema";
import { computeModuleHealth, resultOutcome } from "@/lib/metrics";

export const dynamic = "force-dynamic";

/**
 * P-11/P-17/P-27: لوحة مقاييس عامة من مصدر واحد — حالات التحقيقات، الوحدات النشطة الآن، صحة الوحدات (24س)،
 * الأبطأ 5، مؤشرات القيادة. format=prom لتصدير نصي متوافق Prometheus.
 */
export async function GET(req: Request) {
  const since = new Date(Date.now() - 24 * 3600_000);
  const [byStatus, byRetention, running, res, pendingApprovals, totals, durations, sources, overdue] = await Promise.all([
    db.select({ status: investigations.status, c: sql<number>`count(*)::int` }).from(investigations).groupBy(investigations.status),
    db.select({ retention: investigations.retention, c: sql<number>`count(*)::int` }).from(investigations).groupBy(investigations.retention),
    db
      .select({ investigationId: entities.investigationId, type: entities.type, value: entities.value })
      .from(entities)
      .where(eq(entities.status, "running"))
      .limit(50),
    db
      .select({
        module: results.module,
        ok: results.ok,
        durationMs: results.durationMs,
        createdAt: results.createdAt,
        errorKind: results.errorKind,
        retries: results.retries,
        entityId: results.entityId,
        error: results.error,
        outcome: sql<string | null>`coalesce(${results.data}->>'outcome', case when ${results.ok} = 0 then case when ${results.errorKind} = 'policy' then 'blocked' else 'failed' end when coalesce(${results.data}->>'unavailable', 'false') = 'true' or (${results.data}->>'skipped') is not null then 'unavailable' when coalesce(${results.data}->>'empty', 'false') = 'true' then 'empty' else 'productive' end)`,
      })
      .from(results)
      .where(gte(results.createdAt, since)),
    db.select({ c: sql<number>`count(*)::int` }).from(approvals).where(eq(approvals.status, "pending")),
    db
      .select({
        entities: sql<number>`count(*)::int`,
        confirmed: sql<number>`count(*) filter (where (data->>'corroborated')::boolean is true)::int`,
        media: sql<number>`count(*) filter (where type = 'image' and coalesce(data->>'origin','') <> 'friend')::int`,
      })
      .from(entities)
      .where(and(eq(entities.ignored, false))),
    // P-27: الزمن الكلي للتحقيقات المكتملة
    db
      .select({
        n: sql<number>`count(*)::int`,
        avgMs: sql<number>`coalesce(avg(extract(epoch from (${investigations.finishedAt} - ${investigations.createdAt})) * 1000), 0)::float`,
        maxMs: sql<number>`coalesce(max(extract(epoch from (${investigations.finishedAt} - ${investigations.createdAt})) * 1000), 0)::float`,
      })
      .from(investigations)
      .where(sql`${investigations.finishedAt} is not null`),
    // P-27: أعلى مصادر النتائج + الجودة (عالية/متوسطة/ضعيفة)
    db
      .select({
        module: entities.sourceModule,
        n: sql<number>`count(*)::int`,
        high: sql<number>`count(*) filter (where ${entities.confidence} >= 70)::int`,
        medium: sql<number>`count(*) filter (where ${entities.confidence} >= 50 and ${entities.confidence} < 70)::int`,
        low: sql<number>`count(*) filter (where ${entities.confidence} < 50)::int`,
      })
      .from(entities)
      .where(and(eq(entities.ignored, false), sql`${entities.depth} > 0`))
      .groupBy(entities.sourceModule),
    // SLA الطبقة T3: موافقة ≤ ساعة
    db.select({ c: sql<number>`count(*)::int` }).from(approvals).where(and(eq(approvals.status, "pending"), sql`${approvals.createdAt} < now() - interval '1 hour'`)),
  ]);
  const quality = sources.reduce((q, r) => ({ high: q.high + r.high, medium: q.medium + r.medium, low: q.low + r.low }), { high: 0, medium: 0, low: 0 });
  const qTotal = quality.high + quality.medium + quality.low;
  const health = computeModuleHealth(res);
  const productiveRuns = res.filter((r) => resultOutcome(r) === "productive").length;
  const out = {
    generated_at: new Date().toISOString(),
    investigations: Object.fromEntries(byStatus.map((r) => [r.status, r.c])),
    retention: Object.fromEntries(byRetention.map((r) => [r.retention, r.c])),
    active_now: running,
    approvals_pending: pendingApprovals[0]?.c ?? 0,
    approvals_overdue: overdue[0]?.c ?? 0,
    leadership: {
      finished: durations[0]?.n ?? 0,
      avg_total_ms: Math.round(durations[0]?.avgMs ?? 0),
      max_total_ms: Math.round(durations[0]?.maxMs ?? 0),
      top_sources: [...sources].sort((a, b) => b.n - a.n).slice(0, 3).map((r) => ({ module: r.module, entities: r.n })),
      quality: { ...quality, label: !qTotal ? "—" : quality.high / qTotal >= 0.5 ? "عالية" : (quality.high + quality.medium) / qTotal >= 0.5 ? "متوسطة" : "ضعيفة" },
    },
    totals: totals[0],
    modules_24h: health,
    slowest5: [...health].sort((a, b) => b.avgMs - a.avgMs).slice(0, 5),
    failing: health.filter((h) => h.status === "failed" || h.status === "blocked" || h.status === "unavailable"),
    kpis: {
      runs_24h: res.length,
      // النسبة تعني «تشغيلات منتجة»، لا مجرد انتهاء request بلا throw.
      module_success_rate_24h: res.length ? Math.round((productiveRuns / res.length) * 100) : 0,
      errors_24h: { transient: res.filter((r) => !r.ok && r.errorKind === "transient").length, final: res.filter((r) => !r.ok && r.errorKind === "final").length, policy: res.filter((r) => !r.ok && r.errorKind === "policy").length },
      retries_24h: res.reduce((s, r) => s + (r.retries ?? 0), 0),
    },
  };
  if (new URL(req.url).searchParams.get("format") === "prom") {
    const L: string[] = [];
    for (const [k, v] of Object.entries(out.investigations)) L.push(`nexus_investigations{status="${k}"} ${v}`);
    for (const [k, v] of Object.entries(out.retention)) L.push(`nexus_investigations_retention{retention="${k}"} ${v}`);
    L.push(`nexus_active_entities ${running.length}`, `nexus_approvals_pending ${out.approvals_pending}`, `nexus_approvals_overdue ${out.approvals_overdue}`, `nexus_investigation_avg_total_ms ${out.leadership.avg_total_ms}`, `nexus_entities_total ${out.totals?.entities ?? 0}`, `nexus_entities_confirmed ${out.totals?.confirmed ?? 0}`);
    for (const h of health) {
      L.push(
        `nexus_module_runs_24h{module="${h.module}"} ${h.runs}`,
        `nexus_module_errors_24h{module="${h.module}"} ${h.errors}`,
        `nexus_module_avg_ms{module="${h.module}"} ${h.avgMs}`,
        `nexus_module_outcomes_24h{module="${h.module}",outcome="productive"} ${h.productive}`,
        `nexus_module_outcomes_24h{module="${h.module}",outcome="empty"} ${h.empty}`,
        `nexus_module_outcomes_24h{module="${h.module}",outcome="blocked"} ${h.blocked}`,
        `nexus_module_outcomes_24h{module="${h.module}",outcome="unavailable"} ${h.unavailable}`,
        `nexus_module_outcomes_24h{module="${h.module}",outcome="failed"} ${h.failed}`,
      );
    }
    return new NextResponse(L.join("\n") + "\n", { headers: { "content-type": "text/plain; version=0.0.4" } });
  }
  return NextResponse.json(out);
}
