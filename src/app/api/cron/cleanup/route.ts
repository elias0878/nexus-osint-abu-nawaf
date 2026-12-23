import { NextResponse } from "next/server";
import { secretOk } from "@/lib/auth/secrets";
import { ensureRecovery, maintenance } from "@/lib/engine/runner";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * سياسة الاحتفاظ المُعلنة (P-15) ينفّذها «النظام الآلي» (RACI: R) يومياً عبر Vercel Cron:
 * حذف «المؤقت» المنتهي · خفض «المحفوظ» المنتهي إلى مؤقت 24س · تقليم سجل المؤقت فقط (لا يُقلَّم سجل محفوظ/أرشيفي — P-05).
 * التنظيف الشامل اليدوي يبقى بوابة موافقة في /api/maintenance.
 */
export async function GET(req: Request) {
  // fail-closed: لا سرّ مُضبط ⇒ لا استدعاءات مقبولة إطلاقاً (سابقاً كان الطلب مفتوحاً عند غياب CRON_SECRET)
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET غير مضبوط — رفض مقصود (fail-closed)" }, { status: 503 });
  if (!secretOk(req.headers.get("authorization"), `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // الاستكمال أولاً: تحقيق توقف في منتصفه يُستأنف (ويأخذ عقداً جديداً) بدل أن يُغلق كخطأ
  await ensureRecovery().catch(() => {});
  const r = await maintenance();
  return NextResponse.json({ ok: true, by: "system (cron)", ...r });
}
