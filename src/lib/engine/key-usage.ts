// P-13: دورة حياة مفاتيح API — عدّاد استخدام + فترة الحصة + الاختبار الفوري
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { apiStatus, settings } from "@/db/schema";
import { SETTING_KEYS } from "@/lib/types";
import { getJson, http, invalidateKeys } from "./util";

const PERIOD_MS: Record<string, number> = { hour: 3600_000, day: 86400_000, month: 30 * 86400_000 };

export async function bumpKeyUse(keys: string[]) {
  for (const k of keys) {
    const def = SETTING_KEYS.find((x) => x.key === k);
    if (!def || !def.secret) continue;
    const per = PERIOD_MS[def.period] ?? 0;
    try {
      await db
        .insert(apiStatus)
        .values({ key: k, uses: 1, periodUses: 1, periodStart: new Date(), lastUsedAt: new Date() })
        .onConflictDoUpdate({
          target: apiStatus.key,
          set: {
            uses: sql`${apiStatus.uses} + 1`,
            periodUses: per
              ? sql`CASE WHEN ${apiStatus.periodStart} IS NULL OR ${apiStatus.periodStart} < now() - (${per} || ' milliseconds')::interval THEN 1 ELSE ${apiStatus.periodUses} + 1 END`
              : sql`${apiStatus.periodUses} + 1`,
            periodStart: per
              ? sql`CASE WHEN ${apiStatus.periodStart} IS NULL OR ${apiStatus.periodStart} < now() - (${per} || ' milliseconds')::interval THEN now() ELSE ${apiStatus.periodStart} END`
              : sql`COALESCE(${apiStatus.periodStart}, now())`,
            lastUsedAt: new Date(),
            updatedAt: new Date(),
          },
        });
    } catch {
      /* ignore */
    }
  }
}

/** اختبار فوري لمفتاح بطلب خفيف لا يستهلك حصة تُذكر */
export async function testKey(key: string, keys: Record<string, string>): Promise<{ ok: boolean; message: string }> {
  const v = keys[key];
  if (!v) return { ok: false, message: "غير مُعيَّن" };
  try {
    switch (key) {
      case "SERPAPI_KEY": {
        const r = await getJson<{ plan_searches_left?: number; searches_per_month?: number; error?: string; this_month_usage?: number }>(`https://serpapi.com/account.json?api_key=${encodeURIComponent(v)}`, { timeout: 12000, trusted: true });
        if (r.status !== 200 || !r.data || r.data.error) return { ok: false, message: r.data?.error ?? `HTTP ${r.status}` };
        return { ok: true, message: `متبقٍ ${r.data?.plan_searches_left ?? "?"} من ${r.data?.searches_per_month ?? "?"} هذا الشهر (مستخدم ${r.data?.this_month_usage ?? "?"})` };
      }
      case "GOOGLE_CSE_KEY":
      case "GOOGLE_CSE_CX": {
        if (!keys.GOOGLE_CSE_KEY || !keys.GOOGLE_CSE_CX) return { ok: false, message: "يلزم المفتاح وCX معاً" };
        const r = await getJson<{ error?: { message?: string }; searchInformation?: { totalResults?: string } }>(`https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(keys.GOOGLE_CSE_KEY)}&cx=${encodeURIComponent(keys.GOOGLE_CSE_CX)}&q=test&num=1`, { timeout: 12000, trusted: true });
        if (r.status !== 200 || !r.data || r.data.error) return { ok: false, message: r.data?.error?.message ?? `HTTP ${r.status}` };
        return { ok: true, message: "متصل (استُهلك طلب واحد)" };
      }
      case "GITHUB_TOKEN": {
        const r = await getJson<{ rate?: { limit?: number; remaining?: number; reset?: number } }>("https://api.github.com/rate_limit", { timeout: 12000, trusted: true, headers: { authorization: `Bearer ${v}`, "user-agent": "nexus-osint" } });
        if (r.status !== 200) return { ok: false, message: r.status === 401 ? "رمز غير صحيح أو منتهٍ" : `HTTP ${r.status}` };
        return { ok: true, message: `حدّ ${r.data?.rate?.limit} — متبقٍ ${r.data?.rate?.remaining} (لا يستهلك حصة)` };
      }
      case "HIBP_KEY": {
        const r = await http("https://haveibeenpwned.com/api/v3/subscription/status", { timeout: 12000, trusted: true, headers: { "hibp-api-key": v, "user-agent": "nexus-osint" } });
        if (!r.ok) return { ok: false, message: r.status === 401 ? "مفتاح غير صحيح" : `HTTP ${r.status}` };
        try {
          const j = JSON.parse(r.text) as { SubscriptionName?: string; SubscribedUntil?: string; Rpm?: number };
          return { ok: true, message: `${j.SubscriptionName ?? "اشتراك"} حتى ${j.SubscribedUntil?.slice(0, 10) ?? "?"} · ${j.Rpm ?? "?"} طلب/دقيقة` };
        } catch {
          return { ok: true, message: "متصل" };
        }
      }
      case "IPINFO_TOKEN": {
        const r = await getJson<{ ip?: string; error?: { title?: string } }>(`https://ipinfo.io/8.8.8.8?token=${encodeURIComponent(v)}`, { timeout: 12000, trusted: true });
        if (r.status !== 200 || !r.data || r.data.error) return { ok: false, message: r.data?.error?.title ?? `HTTP ${r.status}` };
        return { ok: true, message: "متصل" };
      }
      case "SEARXNG_URL": {
        const r = await getJson<{ results?: unknown[] }>(`${v.replace(/\/+$/, "")}/search?q=test&format=json`, { timeout: 12000, trusted: true });
        if (r.status !== 200) return { ok: false, message: r.status === 403 ? "مثيل SearXNG يرفض JSON — فعّل formats: json" : `HTTP ${r.status}` };
        return { ok: true, message: `متصل · ${r.data?.results?.length ?? 0} نتيجة` };
      }
      case "COMPREFACE_URL":
      case "COMPREFACE_KEY": {
        if (!keys.COMPREFACE_URL) return { ok: false, message: "العنوان غير مُعيَّن" };
        const r = await http(`${keys.COMPREFACE_URL.replace(/\/+$/, "")}/api/v1/detection/detect`, { timeout: 10000, trusted: true, method: "POST", headers: { "x-api-key": keys.COMPREFACE_KEY ?? "" } });
        return r.status === 401 || r.status === 403 ? { ok: false, message: "مفتاح الكشف غير صحيح" } : r.status ? { ok: true, message: `الخادم يستجيب (HTTP ${r.status})` } : { ok: false, message: "لا استجابة" };
      }
      default:
        return { ok: false, message: "لا اختبار لهذا المفتاح" };
    }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message.slice(0, 160) : "فشل" };
  }
}

export async function recordTest(key: string, r: { ok: boolean; message: string }) {
  await db
    .insert(apiStatus)
    .values({ key, ok: r.ok, message: r.message, lastTestedAt: new Date() })
    .onConflictDoUpdate({ target: apiStatus.key, set: { ok: r.ok, message: r.message, lastTestedAt: new Date(), updatedAt: new Date() } });
}

export async function keyStatuses() {
  const rows = await db.select().from(apiStatus);
  return new Map(rows.map((r) => [r.key, r]));
}

export async function setKeyExpiry(key: string, iso: string | null) {
  await db
    .insert(apiStatus)
    .values({ key, expiresAt: iso ? new Date(iso) : null })
    .onConflictDoUpdate({ target: apiStatus.key, set: { expiresAt: iso ? new Date(iso) : null, updatedAt: new Date() } });
}


/** تطبيق تعديلات المفاتيح (مباشرة للمشرف، أو بعد اعتماد طلب edit_api_keys) */
export async function applyKeyEdits(body: Record<string, string>) {
  const allowed = new Set<string>(SETTING_KEYS.map((k) => k.key));
  const changed: string[] = [];
  for (const [k, v] of Object.entries(body)) {
    if (k.endsWith("__expires") && allowed.has(k.replace(/__expires$/, ""))) {
      await setKeyExpiry(k.replace(/__expires$/, ""), v || null);
      continue;
    }
    if (!allowed.has(k) || typeof v !== "string") continue;
    const val = v.trim();
    if (!val) await db.delete(settings).where(eq(settings.key, k));
    else await db.insert(settings).values({ key: k, value: val.slice(0, 500) }).onConflictDoUpdate({ target: settings.key, set: { value: val.slice(0, 500) } });
    changed.push(k);
  }
  invalidateKeys();
  return changed;
}
