// إحصاءات الأداء المعمّرة عبر دفعات serverless (تحيا الذاكرة وحدها مع كل instance جديدة):
// 1) حالة كاسر الدائرة للمحركات تُحفظ في api_status (engine:<id>) فتصمد عبر الدفعات/النسخ.
// 2) إحصاءات كل وحدة (تشغيلات/نجاح/خطأ/فارغ/زمن/إنتاجية + آخر 50 زمناً للـ p95) في جدول module_stats.
// ملاحظة: كل كتابة هنا best-effort — لا تُفشل التحقيق أبداً.
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { apiStatus, settings } from "@/db/schema";
import type { ModuleOutcome } from "./types";

const BLOCK_TTL_MS = 10 * 60_000;

/* ------------------------- كاسر دائرة المحركات (مستمر عبر القاعدة) ------------------------- */

let blockCache: { at: number; rows: Map<string, { until: number; reason: string }> } | null = null;

/** الحفاظ على الحجب بعد إعادة التشغيل/بين الدفعات — يُحمَّل من القاعدة مع كاش 15 ثانية */
export async function loadEngineBlocks(): Promise<Map<string, { until: number; reason: string }>> {
  if (blockCache && Date.now() - blockCache.at < 15_000) return blockCache.rows;
  const rows = new Map<string, { until: number; reason: string }>();
  try {
    const list = await db
      .select()
      .from(apiStatus)
      .where(sql`${apiStatus.key} LIKE 'engine:%'`);
    for (const r of list) {
      const id = r.key.slice("engine:".length);
      const t = r.lastTestedAt?.getTime() ?? 0;
      if (!r.ok && t && Date.now() - t < BLOCK_TTL_MS) rows.set(id, { until: t + BLOCK_TTL_MS, reason: r.message || "محجوب" });
    }
  } catch {
    /* القاعدة غير متاحة مؤقتاً — نكتفي بالذاكرة */
  }
  blockCache = { at: Date.now(), rows };
  return rows;
}

/** تثبيت الحجب في القاعدة (يُستدعى مع الحجب في الذاكرة) */
export async function persistEngineBlock(id: string, reason: string): Promise<void> {
  try {
    await db
      .insert(apiStatus)
      .values({ key: `engine:${id}`, ok: false, message: reason.slice(0, 200), lastTestedAt: new Date() })
      .onConflictDoUpdate({ target: apiStatus.key, set: { ok: false, message: reason.slice(0, 200), lastTestedAt: new Date(), updatedAt: new Date() } });
    blockCache = null;
  } catch {
    /* ignore */
  }
}

/** تسجيل نجاح محرك (ترقية 2026-12-21): يعيد ok=true عند أول نتائج حقيقية —
 *  يمنع قراءة «محجوب» الخاطئة في لوحة الحالة (محركات تعمل لكنها تُعلَّم ok:false للأبد) */
export async function recordEngineSuccess(id: string): Promise<void> {
  try {
    await db
      .insert(apiStatus)
      .values({ key: `engine:${id}`, ok: true, message: "", lastTestedAt: new Date() })
      .onConflictDoUpdate({
        target: apiStatus.key,
        set: { ok: true, message: "", lastTestedAt: new Date(), updatedAt: new Date() },
      });
    blockCache = null;
  } catch {
    /* best-effort */
  }
}

/** عدّاد استخدام محرك (يظهر في لوحة المفاتيح/المحركات) */
export async function recordEngineUse(id: string): Promise<void> {
  try {
    await db
      .insert(apiStatus)
      .values({ key: `engine:${id}`, uses: 1, lastUsedAt: new Date() })
      .onConflictDoUpdate({
        target: apiStatus.key,
        set: { uses: sql`${apiStatus.uses} + 1`, lastUsedAt: new Date(), updatedAt: new Date() },
      });
  } catch {
    /* ignore */
  }
}

/* ------------------------- إحصاءات الوحدات ------------------------- */

/** الجدول قد يغيب في مساحة قاعدة بيانات جديدة (nexus_alpha) — إنشاء تلقائي عند أول تسجيل:
 *  يعالج صامتاً «relation module_stats does not exist» دون أي تدخل يدوي. */
let statsTableEnsured = false;
async function ensureModuleStatsTable(): Promise<void> {
  if (statsTableEnsured) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS module_stats (
        module text PRIMARY KEY,
        runs integer NOT NULL DEFAULT 0,
        ok integer NOT NULL DEFAULT 0,
        err integer NOT NULL DEFAULT 0,
        empty integer NOT NULL DEFAULT 0,
        productive integer NOT NULL DEFAULT 0,
        blocked integer NOT NULL DEFAULT 0,
        unavailable integer NOT NULL DEFAULT 0,
        failed integer NOT NULL DEFAULT 0,
        total_ms bigint NOT NULL DEFAULT 0,
        max_ms integer NOT NULL DEFAULT 0,
        total_cands integer NOT NULL DEFAULT 0,
        recent_ms jsonb NOT NULL DEFAULT '[]'::jsonb,
        last_run_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    // ترقيات غير متلفة للمنشآت القائمة؛ schema.sql يغطي القواعد الجديدة، وهذا يغطي الإنتاج الحالي.
    await db.execute(sql`
      ALTER TABLE module_stats
        ADD COLUMN IF NOT EXISTS productive integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS blocked integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS unavailable integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS failed integer NOT NULL DEFAULT 0
    `);
    statsTableEnsured = true;
  } catch {
    /* اتصال/صلاحيات — نُعيد المحاولة في الاستدعاء القادم */
  }
}

export interface ModuleStatIn {
  ok: boolean;
  err: boolean;
  empty: boolean;
  outcome: ModuleOutcome;
  ms: number;
  cands: number;
}

/** upsert إحصاء وحدة واحدة — تشغيل/نجاح/خطأ/فارغ/زمن/مرشحين + آخر 50 زمناً (للـ p95) */
export async function recordModuleStat(mod: string, r: ModuleStatIn): Promise<void> {
  await ensureModuleStatsTable();
  try {
    const recent = JSON.stringify([Math.round(r.ms)]);
    const ok = r.ok ? 1 : 0;
    const err = r.err ? 1 : 0;
    const empty = r.empty ? 1 : 0;
    const productive = r.outcome === "productive" ? 1 : 0;
    const blocked = r.outcome === "blocked" ? 1 : 0;
    const unavailable = r.outcome === "unavailable" ? 1 : 0;
    const failed = r.outcome === "failed" ? 1 : 0;
    await db.execute(sql`
      INSERT INTO module_stats (module, runs, ok, err, empty, productive, blocked, unavailable, failed, total_ms, max_ms, total_cands, recent_ms, last_run_at, updated_at)
      VALUES (${mod}, 1, ${ok}, ${err}, ${empty}, ${productive}, ${blocked}, ${unavailable}, ${failed}, ${Math.round(r.ms)}, ${Math.round(r.ms)}, ${r.cands}, ${recent}::jsonb, now(), now())
      ON CONFLICT (module) DO UPDATE SET
        runs = module_stats.runs + 1,
        ok = module_stats.ok + ${ok},
        err = module_stats.err + ${err},
        empty = module_stats.empty + ${empty},
        productive = module_stats.productive + ${productive},
        blocked = module_stats.blocked + ${blocked},
        unavailable = module_stats.unavailable + ${unavailable},
        failed = module_stats.failed + ${failed},
        total_ms = module_stats.total_ms + ${Math.round(r.ms)},
        max_ms = GREATEST(module_stats.max_ms, ${Math.round(r.ms)}),
        total_cands = module_stats.total_cands + ${r.cands},
        recent_ms = (
          SELECT COALESCE(jsonb_agg(v ORDER BY ord ASC), '[]'::jsonb)
          FROM (
            SELECT t.v AS v, t.ord AS ord
            FROM jsonb_array_elements(COALESCE(module_stats.recent_ms, '[]'::jsonb) || ${recent}::jsonb)
              WITH ORDINALITY AS t(v, ord)
            ORDER BY t.ord DESC
            LIMIT 50
          ) s
        ),
        last_run_at = now(),
        updated_at = now()
    `);
  } catch {
    /* الإحصاءات لا تُفشل التحقيق أبداً */
  }
}

/* ------------------------- تهدئة الأدوات الخارجية ------------------------- */

const TOOLS_COOLDOWN_KEY = "TOOLS_COOLDOWN_MS";
export const TOOLS_COOLDOWN_MS = 10 * 60_000;

/** هل الأدوات الخارجية في فترة تهدئة (بعد فشل تثبيت/مهلة)؟ */
export async function toolsCoolingDown(): Promise<boolean> {
  try {
    const rows = await db.select().from(settings).where(sql`${settings.key} = ${TOOLS_COOLDOWN_KEY}`).limit(1);
    const t = Number(rows[0]?.value ?? 0);
    return t > 0 && Date.now() - t < TOOLS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export async function setToolsCooldown(): Promise<void> {
  try {
    await db
      .insert(settings)
      .values({ key: TOOLS_COOLDOWN_KEY, value: String(Date.now()) })
      .onConflictDoUpdate({ target: settings.key, set: { value: String(Date.now()) } });
  } catch {
    /* ignore */
  }
}
