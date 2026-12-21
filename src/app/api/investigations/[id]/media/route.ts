import { NextResponse } from "next/server";
import { getMedia, resizedMedia, verifyMedia } from "@/lib/engine/media-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * صورة واحدة من وسائط التحقيق (موقّعة HMAC — لا يمكن استخدامها وكيلاً لروابط عشوائية).
 * من الذاكرة فوراً، وإلا تُجلب من المصدر وتُحفظ. عند تعذّر الجلب: تحويل للرابط الأصلي ليحاول المتصفح مباشرة.
 * ?w=640 نسخة مصغّرة للعرض/الطباعة · بدونها الأصل الكامل.
 */
export async function GET(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  const sp = new URL(req.url).searchParams;
  const url = sp.get("u") ?? "";
  if (!Number.isInteger(id) || !/^https?:\/\//i.test(url) || !verifyMedia(id, url, sp.get("s") ?? "")) return NextResponse.json({ error: "رابط وسائط غير صالح" }, { status: 403 });
  const w = Math.max(0, Math.min(2048, Number(sp.get("w") ?? 0) || 0));
  const blob = await getMedia(id, url, { fetch: true, timeout: 20000, signal: AbortSignal.timeout(45000) }).catch(() => null);
  if (!blob) return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "no-store" } });
  const out = w ? await resizedMedia(blob, w) : blob;
  return new NextResponse(new Uint8Array(out.bytes), {
    headers: {
      "content-type": out.contentType || "image/jpeg",
      "content-length": String(out.bytes.length),
      // خاص بالمستخدم المسجّل (الصفحة خلف تسجيل الدخول) — يُعاد استخدامه عند التضمين/الطباعة دون طلب جديد
      "cache-control": "private, max-age=604800, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
