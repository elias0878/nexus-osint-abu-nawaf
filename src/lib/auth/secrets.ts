// مقارنة الأسرار بشكل آمن (ثابت الزمن) — تُستخدم في نقاط الرفض fail-closed
// (مسارات cron/continue/العقود) لتفادي التسريب الجانبي للسر عبر توقيت المقارنة.
import crypto from "node:crypto";

/** مقارنة نصين سريين بزمن ثابت — تعيد false دائماً عند غياب أي من الطرفين */
export function secretOk(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!expected || !provided) return false;
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/** السرّ التشغيلي المشترك (CRON_SECRET ثم AUTH_SECRET) — بلا قيمة افتراضية إطلاقاً */
export function opsSecret(): string | null {
  return process.env.CRON_SECRET || process.env.AUTH_SECRET || null;
}
