import { NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { entities, investigations } from "@/db/schema";
import { parseSeeds } from "@/lib/detect";
import { actorOf, gate, roleOf } from "@/lib/authz";
import { ROLE_MAP } from "@/lib/roles";
import { createInvestigation, ensureRecovery, isLive } from "@/lib/engine/runner";
import { fingerprint } from "@/lib/format";
import { configBrief, type InvOptions } from "@/lib/types";

export const dynamic = "force-dynamic";
// المشغّل يعمل بعد الاستجابة عبر after() حتى هذا السقف (Vercel Fluid: 300ث)
export const maxDuration = 300;

export async function GET() {
  await ensureRecovery();
  const rows = await db
    .select({
      id: investigations.id,
      seed: investigations.seed,
      seedType: investigations.seedType,
      status: investigations.status,
      createdAt: investigations.createdAt,
      finishedAt: investigations.finishedAt,
      keep: investigations.keep,
      expiresAt: investigations.expiresAt,
      retention: investigations.retention,
      owner: investigations.owner,
      options: investigations.options,
      timelineCount: sql<number>`jsonb_array_length(${investigations.timeline})`,
      entityCount: sql<number>`(select count(*)::int from ${entities} where ${entities.investigationId} = ${investigations.id} and ${entities.ignored} = false)`,
      pending: sql<number>`(select count(*)::int from ${entities} where ${entities.investigationId} = ${investigations.id} and ${entities.status} in ('pending','running') and ${entities.ignored} = false)`,
      done: sql<number>`(select count(*)::int from ${entities} where ${entities.investigationId} = ${investigations.id} and ${entities.status} not in ('pending','running') and ${entities.ignored} = false)`,
    })
    .from(investigations)
    .orderBy(desc(investigations.id))
    .limit(300);
  // P-09: ملخّص الإعدادات + بصمتها في القائمة
  return NextResponse.json(
    rows.map(({ options, ...r }) => {
      const live = isLive(r.id);
      const total = (r.done ?? 0) + (r.pending ?? 0);
      const elapsed = Date.now() - new Date(r.createdAt).getTime();
      // P-03 في القائمة: ETA تقديري = المتبقي ÷ معدّل الإنجاز منذ البدء
      const rate = r.done && elapsed > 0 ? r.done / elapsed : 0;
      const etaMs = live && r.pending ? (rate ? Math.round(r.pending / rate) : null) : r.pending ? null : 0;
      return { ...r, configBrief: configBrief(options as Partial<InvOptions>), configHash: fingerprint(options), live, etaMs, pct: total ? Math.round((r.done / total) * 100) : 0 };
    }),
  );
}

export async function POST(req: Request) {
  let body: { seeds?: string[] | string; type?: string; options?: Partial<InvOptions> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const seeds = Array.isArray(body.seeds) ? body.seeds.map((s) => String(s).trim()).filter(Boolean) : parseSeeds(String(body.seeds ?? ""));
  if (!seeds.length) return NextResponse.json({ error: "أدخل هدفاً واحداً على الأقل" }, { status: 400 });
  if (seeds.some((s) => s.length > 300)) return NextResponse.json({ error: "الهدف أطول من المسموح" }, { status: 400 });
  const g = await gate(req, "create_investigation");
  if (g) return g;
  // ملف الوكيل (4.3): max_concurrent_investigations لكل دور
  const role = ROLE_MAP.get(roleOf(req));
  const actor = actorOf(req);
  if (role) {
    const mine = await db
      .select({ id: investigations.id })
      .from(investigations)
      .where(and(eq(investigations.owner, actor), inArray(investigations.status, ["queued", "running"])));
    const liveMine = mine.length;
    // صلاحية الإنشاء تحققت عبر gate (قد تكون منحاً فردياً لدور لا يُنشئ افتراضياً → حد 3)
    const limit = role.max_concurrent_investigations || 3;
    if (liveMine >= limit) return NextResponse.json({ error: `بلغت الحد الأقصى للتحقيقات المتزامنة لدورك (${limit}) — أوقف أو انتظر اكتمال أحدها` }, { status: 429 });
  }
  try {
    const id = await createInvestigation(seeds.slice(0, 20), body.type ?? "auto", body.options ?? {}, actorOf(req));
    return NextResponse.json({ id });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "فشل إنشاء التحقيق" }, { status: 500 });
  }
}
