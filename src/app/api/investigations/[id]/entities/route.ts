import { NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { entities, investigations, results } from "@/db/schema";
import { actorOf, gate } from "@/lib/authz";
import { detectTypeExplained, normalizeEntity } from "@/lib/detect";
import { deleteBranches, planCascade, purgeOrphans, sweepDangling } from "@/lib/engine/actions";
import { MODULES } from "@/lib/engine/registry";
import { addLog, addManualEntities, pushTimeline, runManual } from "@/lib/engine/runner";
import { resolveOptions, type InvOptions } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  let body: { action?: string; ids?: number[]; modules?: string[]; items?: { type?: string; value: string }[]; ignored?: boolean; type?: string; kind?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const ids = (body.ids ?? []).map(Number).filter(Number.isInteger);
  const by = actorOf(req);
  try {
    switch (body.action) {
      case "preview": {
        // P-24: معاينة الفرز قبل الإضافة — النوع المكتشف + الثقة + تعارض الأنواع + الوحدات التي ستعمل
        const inv = await db.select({ options: investigations.options }).from(investigations).where(eq(investigations.id, id)).limit(1);
        const opts = resolveOptions((inv[0]?.options ?? {}) as Partial<InvOptions>);
        const rows = (body.items ?? []).slice(0, 200).map((it) => {
          const v = String(it.value ?? "").trim();
          const ex = detectTypeExplained(v);
          const chosen = it.type && it.type !== "auto" ? it.type : ex.type;
          const n = normalizeEntity(chosen, v);
          const conflict = it.type && it.type !== "auto" && it.type !== ex.type ? `اخترت «${it.type}» والمكتشف «${ex.type}»` : null;
          const mods = MODULES.filter((m) => !m.post && m.accepts.includes(n.type) && !opts.excludedModules.includes(m.id) && (!m.collect || opts.scope.collect[m.collect])).map((m) => m.id);
          return { input: v, type: n.type, value: n.value, detected: ex.type, confidence: ex.confidence, reason: ex.reason, alternatives: ex.alternatives, conflict, modules: mods };
        });
        const groups: Record<string, number> = {};
        for (const r of rows) groups[r.type] = (groups[r.type] ?? 0) + 1;
        return NextResponse.json({ rows, groups });
      }
      case "add": {
        const g = await gate(req, "add_elements", { investigationId: id });
        if (g) return g;
        const added = await addManualEntities(id, body.items ?? []);
        return NextResponse.json({ ok: true, added: added.length, ids: added });
      }
      case "run": {
        if (!ids.length || !body.modules?.length) return NextResponse.json({ error: "اختر عناصر ووحدات" }, { status: 400 });
        const r = await runManual(id, ids, body.modules);
        return NextResponse.json({ ok: true, ...r });
      }
      case "ignore": {
        if (!ids.length) return NextResponse.json({ error: "لا عناصر" }, { status: 400 });
        await db.update(entities).set({ ignored: body.ignored ?? true }).where(and(eq(entities.investigationId, id), inArray(entities.id, ids)));
        return NextResponse.json({ ok: true });
      }
      case "retype": {
        // P-07: تصحيح النوع وإعادة الفرز
        const g = await gate(req, "edit_entity", { investigationId: id });
        if (g) return g;
        if (ids.length !== 1 || !body.type) return NextResponse.json({ error: "اختر عنصراً واحداً ونوعاً" }, { status: 400 });
        const [e] = await db.select().from(entities).where(and(eq(entities.investigationId, id), eq(entities.id, ids[0]))).limit(1);
        if (!e) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
        const n = normalizeEntity(body.type, e.value);
        const clash = await db.select({ id: entities.id }).from(entities).where(and(eq(entities.investigationId, id), eq(entities.key, n.key))).limit(1);
        if (clash.length && clash[0].id !== e.id) return NextResponse.json({ error: "يوجد عنصر بنفس القيمة والنوع" }, { status: 409 });
        await db
          .update(entities)
          .set({ type: n.type, value: n.value, key: n.key, status: "pending", data: sql`${entities.data} || ${JSON.stringify({ retyped: { from: e.type, to: n.type, by, at: new Date().toISOString() } })}::jsonb` })
          .where(eq(entities.id, e.id));
        await addLog(id, "info", `✎ تصحيح النوع: ${e.value} ${e.type} → ${n.type} (${by}) — أُعيد إلى الطابور`);
        return NextResponse.json({ ok: true });
      }
      case "retry": {
        // P-06: «إعادة المؤقتات فقط» افتراضياً؛ النهائية تتطلب صلاحية retry_final_errors
        const kind = body.kind === "all" ? "all" : "transient";
        const g = await gate(req, kind === "all" ? "retry_final_errors" : "retry_transient_errors", { investigationId: id });
        if (g) return g;
        const failed = await db
          .select({ id: results.id, entityId: results.entityId, module: results.module, errorKind: results.errorKind })
          .from(results)
          .where(and(eq(results.investigationId, id), eq(results.ok, 0), ...(ids.length ? [inArray(results.entityId, ids)] : [])));
        const pick = failed.filter((f) => (kind === "all" ? f.errorKind !== "policy" : f.errorKind === "transient"));
        if (!pick.length) return NextResponse.json({ ok: true, ran: 0, found: 0, message: kind === "all" ? "لا أخطاء قابلة للإعادة" : "لا أخطاء مؤقتة" });
        const byMod = new Map<string, Set<number>>();
        for (const p of pick) {
          if (!byMod.has(p.module)) byMod.set(p.module, new Set());
          byMod.get(p.module)!.add(p.entityId);
        }
        await db.delete(results).where(inArray(results.id, pick.map((p) => p.id)));
        let ran = 0;
        let found = 0;
        for (const [m, set] of byMod) {
          const r = await runManual(id, Array.from(set), [m]);
          ran += r.ran;
          found += r.found;
        }
        await addLog(id, "info", `↻ إعادة ${kind === "all" ? "الأخطاء القابلة للإعادة" : "المؤقتات فقط"}: ${pick.length} تشغيل (${by})`);
        return NextResponse.json({ ok: true, ran, found });
      }
      case "delete_preview": {
        // معاينة الحذف المتسلسل (بلا تنفيذ): ما سيُحذف وما يُبقى لأنه مشترك
        if (!ids.length) return NextResponse.json({ error: "لا عناصر" }, { status: 400 });
        const plan = await planCascade(id, ids);
        return NextResponse.json({ ok: true, count: plan.delete.length, roots: plan.roots.length, keptShared: plan.keptShared.length, byType: plan.byType, sample: plan.sample });
      }
      case "delete": {
        // P-04: حذف الفروع بوابة موافقة — متسلسل افتراضياً (الكيان + كل ما نتج عنه)
        if (!ids.length) return NextResponse.json({ error: "لا عناصر" }, { status: 400 });
        const cascade = (body as { cascade?: boolean }).cascade !== false;
        const block = (body as { block?: boolean }).block !== false;
        const g = await gate(req, "delete_branches", { investigationId: id, payload: { ids, cascade, block }, reason: `حذف ${ids.length} عنصر${cascade ? " مع فروعه" : ""}` });
        if (g) return g;
        const r = await deleteBranches(id, ids, by, { cascade, block });
        return NextResponse.json({ ok: true, ...r });
      }
      case "purge_orphans": {
        const g = await gate(req, "purge_orphan", { investigationId: id, payload: ids.length ? { ids } : {}, reason: "إزالة يتيمة نهائية" });
        if (g) return g;
        const r = await purgeOrphans(id, by, ids.length ? ids : undefined);
        return NextResponse.json({ ok: true, ...r });
      }
      case "sweep_dangling": {
        // كنس التعليق يدوياً: حذف النتائج/الحواف المعلّقة وتنظيف الأيتام غير المرتبطين
        const g = await gate(req, "purge_orphan", { investigationId: id, payload: {}, reason: "كنس التعليق (dangling sweep)" });
        if (g) return g;
        const r = await sweepDangling(id, by);
        await addLog(id, "warn", `🧹 كنس التعليق: ${r.staleResults} نتيجة معلّقة، ${r.staleEdges} حافة معلّقة، ${r.newlyOrphans} يتيم جديد، ${r.orphans} يتيم أُزيل (${by})`);
        await pushTimeline(id, "dangling_swept", `${r.staleResults}/${r.staleEdges}/${r.orphans} · ${by}`);
        return NextResponse.json({ ok: true, ...r });
      }
      case "keep_orphans": {
        // إبقاء العقدة اليتيمة: إزالة العلامة مع توثيق القرار
        if (!ids.length) return NextResponse.json({ error: "لا عناصر" }, { status: 400 });
        await db.update(entities).set({ data: sql`(${entities.data} - 'orphan') || ${JSON.stringify({ orphan_kept: { by, at: new Date().toISOString() } })}::jsonb` }).where(and(eq(entities.investigationId, id), inArray(entities.id, ids)));
        await pushTimeline(id, "orphans_kept", `${ids.length} · ${by}`);
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "فشل" }, { status: 500 });
  }
}
