// عقود الكشف الدورية (Detection-Rot Contract Tests) — التحديث 2026-12-20
// ---------------------------------------------------------------
// درس Snapchat RSC (2026-12): المنصات تغيّر صفحاتها فتتالف قواعد الكشف بصمت.
// هذه الصفحة تُشغّل عقوداً سريعة كل وقت (يدوياً أو من مراقبة خارجية) فتكشف الانهيار
// قبل المستخدم: كل عقد يتحقق من مسار كشف مرجعي (وجود/غياب/حلل) ويعيد JSON بالنتيجة.
//
// الحماية: سرّ تشغيلي (x-nexus-continue = CRON_SECRET أو AUTH_SECRET) أو جلسة مشرف.
// ملاحظة: المسار تحت /api/health/* العامة في proxy — الحماية داخل هذا الملف (fail-closed).

import { NextResponse } from "next/server";
import { opsSecret, secretOk } from "@/lib/auth/secrets";
import { reqUser } from "@/lib/auth/server";
import { http } from "@/lib/engine/util";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

interface Probe {
  id: string;
  target: string;
  ok: boolean;
  detail: string;
  ms: number;
}

async function probe(id: string, target: string, fn: () => Promise<string>): Promise<Probe> {
  const t0 = Date.now();
  try {
    const detail = await fn();
    return { id, target, ok: true, detail, ms: Date.now() - t0 };
  } catch (e) {
    return { id, target, ok: false, detail: e instanceof Error ? e.message.slice(0, 180) : String(e), ms: Date.now() - t0 };
  }
}

export async function GET(req: Request) {
  // fail-closed: سرّ مطابق أو مستخدم مسجّل (مالك/مسؤول) — لا استدعاءات عامة
  const secret = opsSecret();
  const bySecret = secretOk(req.headers.get("x-nexus-continue"), secret);
  const user = reqUser(req);
  const byUser = Boolean(user && (user.isOwner || user.role === "admin"));
  if (!bySecret && !byUser) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const probes = await Promise.all([
    // 1) قوائم WhatsMyName الحيّة (مصدر التغطية الأساسية)
    probe("wmn_live", "raw.githubusercontent.com/WebBreacher/WhatsMyName", async () => {
      const r = await http("https://raw.githubusercontent.com/WebBreacher/WhatsMyName/main/wmn-data.json", { trusted: true, timeout: 15000, maxBytes: 200_000 });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const m = r.text.match(/"sites"\s*:\s*\[/);
      if (!m) throw new Error("بنية wmn-data.json متغيّرة");
      return "القائمة الحيّة متاحة (sites[] موجود)";
    }),
    // 2) fxtwitter — مرآة X (معروفة بانهيارها: أعاد 404 حتى لحسابات ضخمة)
    probe("fxtwitter", "api.fxtwitter.com/elonmusk", async () => {
      const r = await http("https://api.fxtwitter.com/elonmusk", { trusted: true, timeout: 12000, maxBytes: 300_000 });
      let hasUser = false;
      try {
        hasUser = Boolean((JSON.parse(r.text) as { user?: unknown }).user);
      } catch {
        /* غير JSON */
      }
      if (hasUser) return "المرآة تعمل (user موجود)";
      throw new Error(`المرآة لا تعيد بيانات (HTTP ${r.status}) — وحدات X ستعتمد على syndication/API الرسمي`);
    }),
    // 3) Snapchat — عقد الوجود بالحالة (200/404) بعد تحوّل المنصة إلى RSC
    probe("snapchat_status", "snapchat.com/add/snapchat", async () => {
      const r = await http("https://www.snapchat.com/add/snapchat", { trusted: true, timeout: 12000, maxBytes: 100_000 });
      if (r.status === 200 || r.status === 404) return `فحص الحالة سليم (HTTP ${r.status})`;
      throw new Error(`المنصة تحجب/تغيّر (HTTP ${r.status}) — عقد الوجود بالحالة معطّل`);
    }),
    // 4) Wayback CDX — نبض الأرشيف
    probe("wayback_cdx", "web.archive.org/cdx/search/cdx", async () => {
      const r = await http("https://web.archive.org/cdx/search/cdx?url=example.com&output=json&limit=1", { trusted: true, timeout: 15000, maxBytes: 50_000 });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (!r.text.trim().startsWith("[")) throw new Error("استجابة CDX غير متوقعة");
      return "واجهة CDX سليمة";
    }),
    // 5) بروتوكول التغريدات المؤرشفة (Wayback Twitter API dumps)
    probe("wayback_timetravel", "web.archive.org/web/timemap", async () => {
      const r = await http("https://web.archive.org/web/timemap/link/https://twitter.com/jack", { trusted: true, timeout: 15000, maxBytes: 50_000 });
      if (r.status >= 200 && r.status < 400) return `خريطة الوقت متاحة (HTTP ${r.status})`;
      throw new Error(`HTTP ${r.status}`);
    }),
    // 6) حالة مفاتيح البحث المدفوعة (لا نتصل — نفحص الضبط فقط)
    probe("search_keys", "إعدادات SERPAPI/GOOGLE_CSE/SEARXNG", async () => {
      const { getKeys } = await import("@/lib/engine/util");
      const k = await getKeys(true);
      const have = [k.SERPAPI_KEY && "SerpAPI", k.GOOGLE_CSE_KEY && k.GOOGLE_CSE_CX && "Google CSE", k.SEARXNG_URL && "SearXNG"].filter(Boolean);
      if (have.length) return `مفاتيح مفعّلة: ${have.join("، ")}`;
      throw new Error("لا مفاتيح بحث مضبوطة — البحث يعتمد على محركات مجانية تُحجب من عناوين الخادم");
    }),
  ]);

  const okCount = probes.filter((p) => p.ok).length;
  return NextResponse.json({
    ok: okCount === probes.length,
    at: new Date().toISOString(),
    passed: okCount,
    total: probes.length,
    probes,
  });
}
