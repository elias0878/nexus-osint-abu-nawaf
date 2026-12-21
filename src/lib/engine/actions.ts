// الإجراءات الحدّية المشتركة بين المسارات المباشرة وطابور الموافقات (P-04/P-10/P-21)
import { applyKeyEdits } from "./key-usage";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { approvals, edges, entities, investigations, results } from "@/db/schema";
import type { Retention } from "@/lib/roles";
import { addLog, blockKeysLive, controlRun, deleteInvestigation, maintenance, markOrphans, pushTimeline, setRetention } from "./runner";

/**
 * خطة الحذف المتسلسل: الكيانات المحددة + كل ما نتج عنها حصراً (فروعها).
 * الخوارزمية بالوصولية: يُحذف كل منحدر من الجذور المحددة لا يمكن الوصول إليه من البذرة (العمق 0) دون المرور بها —
 * فالكيان المكتشف أيضاً من مسار آخر سليم يبقى (تُزال حافته من الفرع المحذوف فقط). البذرة لا تُحذف أبداً.
 */
export async function planCascade(id: number, ids: number[]) {
  const ents = await db
    .select({ id: entities.id, depth: entities.depth, type: entities.type, value: entities.value, key: entities.key })
    .from(entities)
    .where(eq(entities.investigationId, id));
  const ed = await db.select({ s: edges.source, t: edges.target }).from(edges).where(eq(edges.investigationId, id));
  const byId = new Map(ents.map((e) => [e.id, e]));
  const out = new Map<number, number[]>();
  for (const e of ed) {
    if (e.s === e.t || !byId.has(e.s) || !byId.has(e.t)) continue;
    out.set(e.s, [...(out.get(e.s) ?? []), e.t]);
  }
  const seeds = ents.filter((e) => e.depth === 0).map((e) => e.id);
  // البذرة محميّة دائماً: حتى لو طُلبت مباشرة لا تُحذف (تُحذف مع التحقيق كاملاً فقط)
  const roots = new Set(ids.filter((x) => byId.has(x) && byId.get(x)!.depth > 0));
  // 1) كل المنحدرين من الجذور
  const desc = new Set<number>(roots);
  const stack = [...roots];
  while (stack.length) {
    const n = stack.pop()!;
    for (const c of out.get(n) ?? []) if (!desc.has(c)) (desc.add(c), stack.push(c));
  }
  // 2) ما يبقى قابلاً للوصول من البذور دون عبور الجذور المحذوفة
  const alive = new Set<number>();
  const st2 = seeds.filter((x) => !roots.has(x));
  for (const s0 of st2) alive.add(s0);
  while (st2.length) {
    const n = st2.pop()!;
    for (const c of out.get(n) ?? []) if (!roots.has(c) && !alive.has(c)) (alive.add(c), st2.push(c));
  }
  const del = [...desc].filter((x) => roots.has(x) || !alive.has(x)).filter((x) => byId.get(x)!.depth > 0);
  const kept = [...desc].filter((x) => !del.includes(x));
  const byType: Record<string, number> = {};
  for (const x of del) byType[byId.get(x)!.type] = (byType[byId.get(x)!.type] ?? 0) + 1;
  return {
    roots: [...roots],
    delete: del,
    keptShared: kept,
    byType,
    sample: del.slice(0, 40).map((x) => ({ id: x, type: byId.get(x)!.type, value: byId.get(x)!.value, root: roots.has(x) })),
    keys: del.map((x) => byId.get(x)!.key),
  };
}

/** حذف فروع: افتراضياً متسلسل (الكيان + كل ما نتج عنه + نتائجه وحوافه) مع منع إعادة الاكتشاف */
export async function deleteBranches(id: number, ids: number[], by: string, opts: { cascade?: boolean; block?: boolean } = {}) {
  const cascade = opts.cascade !== false;
  const block = opts.block !== false;
  if (!ids.length) return { deleted: 0, orphans: 0, results: 0, keptShared: 0 };
  let delIds = ids;
  let keys: string[] = [];
  let keptShared = 0;
  if (cascade) {
    const plan = await planCascade(id, ids);
    delIds = plan.delete;
    keys = plan.keys;
    keptShared = plan.keptShared.length;
  } else {
    const rows = await db.select({ id: entities.id, key: entities.key, depth: entities.depth }).from(entities).where(and(eq(entities.investigationId, id), inArray(entities.id, ids)));
    delIds = rows.filter((r) => r.depth > 0).map((r) => r.id);
    keys = rows.filter((r) => r.depth > 0).map((r) => r.key);
  }
  if (!delIds.length) return { deleted: 0, orphans: 0, results: 0, keptShared };
  const vals = await db.select({ id: entities.id, value: entities.value }).from(entities).where(and(eq(entities.investigationId, id), inArray(entities.id, delIds)));
  let resCount = 0;
  for (let i = 0; i < delIds.length; i += 500) {
    const chunk = delIds.slice(i, i + 500);
    await db.delete(edges).where(and(eq(edges.investigationId, id), inArray(edges.source, chunk)));
    await db.delete(edges).where(and(eq(edges.investigationId, id), inArray(edges.target, chunk)));
    const r = await db.delete(results).where(and(eq(results.investigationId, id), inArray(results.entityId, chunk))).returning({ id: results.id });
    resCount += r.length;
    await db.delete(entities).where(and(eq(entities.investigationId, id), inArray(entities.id, chunk)));
  }
  if (block && keys.length) {
    blockKeysLive(id, keys);
    // دمج مع القائمة الحالية (سقف 5000 مفتاح)
    // تمرير المصفوفة كـjsonb (لا كسجل) لتفادي فشل القوالب في تمرير text[]
    await db.execute(sql`
      UPDATE investigations SET blocked_keys = (
        SELECT COALESCE(jsonb_agg(DISTINCT k), '[]'::jsonb) FROM (
          SELECT jsonb_array_elements_text(COALESCE(blocked_keys, '[]'::jsonb)) AS k
          UNION SELECT jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb) AS k
        ) q
      ) WHERE id = ${id}`);
  }
  // تنظيف ما نتج عن الحذف نفسه: نتائج/حواف معلّقة لأي كيان غير موجود + أيتام من اقتطعهم القطع
  // (حذف كيان أب مشترك قد يترك أبناءه بلا أي حافة — هؤلاء «معلّقون» ويجب ألا يبقوا)
  const orphanSweep = await sweepDangling(id, by, cascade ? delIds : undefined);
  const orphans = cascade ? 0 : orphanSweep.orphans;
  await db.update(investigations).set({ updatedAt: new Date() }).where(eq(investigations.id, id));
  await addLog(
    id,
    "warn",
    `🗑 حذف ${cascade ? "متسلسل" : ""} لـ ${vals.length} كيان${cascade ? ` (${ids.length} محدد + ${Math.max(0, vals.length - ids.length)} فرعاً ناتجاً)` : ""} و${resCount} نتيجة بواسطة ${by}${keptShared ? ` — أُبقي ${keptShared} مشترك يصل إليه مسار آخر` : ""}${orphans ? ` — ${orphans} يتيمة` : ""}${block ? " · لن يُعاد اكتشافها" : ""}`,
  );
  await pushTimeline(id, "branch_deleted", `${vals.length} عنصر${cascade ? " (متسلسل)" : ""} · ${by}`);
  return { deleted: vals.length, orphans, results: resCount, keptShared };
}

/**
 * كنس التعليق (Dangling Sweep): بعد أي حذف نضمن ألّا يبقى شيء غير مرتبط:
 *  أ) نتائج/حواف/وسائط تشير لمسوّدات غير موجودة → تُحذف.
 *  ب) كيانات depth>0 بلا أي حافة (لا أب ولاابن) → تُعلَّم 'orphan' لتظهر للمحقق وللتنظيف.
 *  ج) ومن كان يتيماً سابقاً وما زال بلا حافة → يُحذف فعلياً لأنه غير مرتبط بشيء إطلاقاً.
 */
export async function sweepDangling(id: number, by: string, justRemoved?: number[]) {
  // أ) نطاق غير موجود
  const delRes = await db.execute(sql`DELETE FROM results r WHERE r.investigation_id = ${id} AND NOT EXISTS (SELECT 1 FROM entities e WHERE e.id = r.entity_id AND e.investigation_id = ${id})`);
  const delE1 = await db.execute(sql`DELETE FROM edges x WHERE x.investigation_id = ${id} AND (NOT EXISTS (SELECT 1 FROM entities e WHERE e.id = x.source AND e.investigation_id = ${id}) OR NOT EXISTS (SELECT 1 FROM entities e WHERE e.id = x.target AND e.investigation_id = ${id}))`);
  // ب/ج) بلا أي حافة
  const born = await db.execute(sql`
    UPDATE entities e SET data = COALESCE(e.data, '{}'::jsonb) || ${JSON.stringify({ orphan: { at: new Date().toISOString(), by, cause: "كنس التعليق" } })}::jsonb
    WHERE e.investigation_id = ${id} AND e.depth > 0 AND NOT (COALESCE(e.data, '{}'::jsonb) ? 'orphan')
      AND NOT EXISTS (SELECT 1 FROM edges x WHERE x.investigation_id = ${id} AND (x.source = e.id OR x.target = e.id))`);
  // اليتامى القديمون السابقون (علّمتهم الاستدعاءات السابقة ولم يبقَ لهم حافة) → حذف نهائي الآن
  const dead = await db.execute(sql`
    SELECT e.id FROM entities e
    WHERE e.investigation_id = ${id} AND e.depth > 0 AND (COALESCE(e.data, '{}'::jsonb) ? 'orphan')
      AND NOT EXISTS (SELECT 1 FROM edges x WHERE x.investigation_id = ${id} AND (x.source = e.id OR x.target = e.id))
      AND COALESCE((e.data->'orphan'->>'at')::timestamptz, now() - interval '1 day') < now() - interval '10 minutes'`);
  const deadIds = (dead.rows as { id: number }[]).map((r) => Number(r.id)).filter((x) => !justRemoved?.includes(x));
  let purged = 0;
  let resCount = 0;
  if (deadIds.length) {
    for (let i = 0; i < deadIds.length; i += 500) {
      const chunk = deadIds.slice(i, i + 500);
      await db.delete(edges).where(and(eq(edges.investigationId, id), inArray(edges.source, chunk)));
      await db.delete(edges).where(and(eq(edges.investigationId, id), inArray(edges.target, chunk)));
      const rr = await db.delete(results).where(and(eq(results.investigationId, id), inArray(results.entityId, chunk))).returning({ id: results.id });
      resCount += rr.length;
      await db.delete(entities).where(and(eq(entities.investigationId, id), inArray(entities.id, chunk)));
    }
    purged = deadIds.length;
  }
  return {
    staleResults: delRes.rowCount ?? 0,
    staleEdges: delE1.rowCount ?? 0,
    newlyOrphans: born.rowCount ?? 0,
    orphans: purged,
    orphanResults: resCount,
  };
}

/** إزالة اليتامى نهائياً (أو المحدّدة منها) — بحث كامل: نتائجها + حوافها + أي وسائط/تقارير خاصة بها لا تبقى معلّقة */
export async function purgeOrphans(id: number, by: string, ids?: number[]) {
  const where = ids?.length
    ? and(eq(entities.investigationId, id), inArray(entities.id, ids), sql`${entities.data} ? 'orphan'`)
    : and(eq(entities.investigationId, id), sql`${entities.data} ? 'orphan'`);
  const rows = await db.select({ id: entities.id }).from(entities).where(where);
  const del = rows.map((r) => r.id);
  let resCount = 0;
  if (del.length) {
    for (let i = 0; i < del.length; i += 500) {
      const chunk = del.slice(i, i + 500);
      await db.delete(edges).where(and(eq(edges.investigationId, id), inArray(edges.source, chunk)));
      await db.delete(edges).where(and(eq(edges.investigationId, id), inArray(edges.target, chunk)));
      const rr = await db.delete(results).where(and(eq(results.investigationId, id), inArray(results.entityId, chunk))).returning({ id: results.id });
      resCount += rr.length;
      await db.delete(entities).where(and(eq(entities.investigationId, id), inArray(entities.id, chunk)));
    }
  }
  await addLog(id, "warn", `🧽 إزالة نهائية لـ ${del.length} عقدة يتيمة و${resCount} نتيجة بواسطة ${by}`);
  await pushTimeline(id, "orphans_purged", `${del.length} · ${by}`);
  return { purged: del.length, results: resCount };
}

export async function deleteWholeInvestigation(id: number, by: string) {
  // ترتيب محكم: كنس التعليق أولاً (نتائج/حواف/أيتام)، ثم إغلاق المشغّل وحذف التحقيق — cascade يزيل بقية الجداول
  const swept = await sweepDangling(id, by).catch(() => ({ staleResults: 0, staleEdges: 0, orphans: 0, newlyOrphans: 0, orphanResults: 0 }));
  await deleteInvestigation(id);
  await db.execute(sql`DELETE FROM media_cache WHERE investigation_id = ${id}`).catch(() => {});
  await db.execute(sql`DELETE FROM report_files WHERE investigation_id = ${id}`).catch(() => {});
  return { deleted: id, by, swept };
}

/** تنفيذ طلب موافقة معتمد */
export async function executeApproval(approvalId: number, by: string): Promise<string> {
  const [row] = await db.select().from(approvals).where(eq(approvals.id, approvalId)).limit(1);
  if (!row) throw new Error("الطلب غير موجود");
  if (row.status !== "pending") throw new Error("الطلب لم يعد معلّقاً");
  const p = row.payload ?? {};
  const inv = row.investigationId;
  let result = "";
  switch (row.action) {
    case "final_stop":
      if (!inv) throw new Error("لا تحقيق");
      await controlRun(inv, "stop");
      result = "أُوقف التحقيق نهائياً";
      break;
    case "bulk_cleanup": {
      const r = await maintenance();
      result = `حُذف ${r.investigations} تحقيقاً منتهياً، خُفّض ${r.demoted}، قُلّم ${r.logs} سطراً`;
      break;
    }
    case "delete_branches": {
      if (!inv) throw new Error("لا تحقيق");
      if (p.kind === "investigation") {
        await deleteWholeInvestigation(inv, by);
        result = `حُذف التحقيق #${inv}`;
      } else {
        const r = await deleteBranches(inv, (p.ids as number[]) ?? [], `${row.requestedBy} ✓ ${by}`, { cascade: p.cascade !== false, block: p.block !== false });
        result = `حُذف ${r.deleted} عنصراً (${r.orphans} يتيمة)`;
      }
      break;
    }
    case "purge_orphan": {
      if (!inv) throw new Error("لا تحقيق");
      const r = await purgeOrphans(inv, `${row.requestedBy} ✓ ${by}`, p.ids as number[] | undefined);
      result = `أُزيلت ${r.purged} عقدة يتيمة`;
      break;
    }
    case "retention_change":
      if (!inv) throw new Error("لا تحقيق");
      await setRetention(inv, p.retention as Retention, `${row.requestedBy} ✓ ${by}`);
      result = `سياسة الاحتفاظ: ${String(p.retention)}`;
      break;
    case "edit_api_keys": {
      const changed = await applyKeyEdits(((p.edits ?? {}) as Record<string, string>));
      result = `طُبّقت تعديلات المفاتيح: ${changed.join("، ") || "تواريخ انتهاء فقط"}`;
      // لا نُبقي القيم السرية في سجل الطلب بعد التطبيق
      await db.update(approvals).set({ payload: { keys: Object.keys((p.edits ?? {}) as object) } }).where(eq(approvals.id, approvalId));
      break;
    }
    default:
      throw new Error(`إجراء غير مدعوم: ${row.action}`);
  }
  await db.update(approvals).set({ status: "approved", resolvedBy: by, resolvedAt: new Date(), result }).where(eq(approvals.id, approvalId));
  if (inv && row.action !== "delete_branches") await pushTimeline(inv, "approval", `#${approvalId} ${row.action} ✓ ${by}`);
  return result;
}

export async function rejectApproval(approvalId: number, by: string, reason = "") {
  const [row] = await db.select().from(approvals).where(eq(approvals.id, approvalId)).limit(1);
  if (!row || row.status !== "pending") throw new Error("الطلب غير معلّق");
  await db.update(approvals).set({ status: "rejected", resolvedBy: by, resolvedAt: new Date(), result: reason || "مرفوض" }).where(eq(approvals.id, approvalId));
  if (row.investigationId) {
    const exists = await db.select({ id: investigations.id }).from(investigations).where(eq(investigations.id, row.investigationId)).limit(1);
    if (exists.length) await pushTimeline(row.investigationId, "approval_rejected", `#${approvalId} ${row.action} ✗ ${by}`);
  }
}
