import { NextResponse } from "next/server";
import { opsSecret, secretOk } from "@/lib/auth/secrets";
import { kickIfStale } from "@/lib/engine/runner";

export const dynamic = "force-dynamic";
// الدفعة الجديدة تعمل بعد الاستجابة عبر after() حتى هذا السقف
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** استكمال ذاتي (serverless): تستدعيه الدفعة السابقة بعد انتهاء ميزانيتها — العقد يمنع التشغيل المزدوج */
export async function POST(req: Request, { params }: Ctx) {
  // fail-closed: لا سرّ مُضبط ⇒ رفض (سابقاً كان القيمة الاحتياطية "nexus" — سرّ معروف!)
  const secret = opsSecret();
  if (!secret) return NextResponse.json({ error: "لا يوجد سرّ استكمال مُضبط — رفض مقصود (fail-closed)" }, { status: 503 });
  if (!secretOk(req.headers.get("x-nexus-continue"), secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = Number((await params).id);
  if (!Number.isFinite(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const started = await kickIfStale(id).catch(() => false);
  return NextResponse.json({ ok: true, started });
}
