import { NextResponse } from "next/server";
import { gate } from "@/lib/authz";
import { maintenance, maintenancePreview } from "@/lib/engine/runner";

export const dynamic = "force-dynamic";

/** P-04: GET = معاينة الأثر فقط (لا تنفيذ) */
export async function GET() {
  const p = await maintenancePreview();
  return NextResponse.json({ preview: true, ...p });
}

/** P-04: التنفيذ يتطلب عبارة التأكيد المكتوبة + بوابة bulk_cleanup */
export async function POST(req: Request) {
  let body: { confirm?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty */
  }
  if ((body.confirm ?? "").trim() !== "تنظيف") return NextResponse.json({ error: "اكتب «تنظيف» للتأكيد" }, { status: 400 });
  const g = await gate(req, "bulk_cleanup", { reason: "تنظيف شامل (حذف المؤقت المنتهي + تقليم سجلات المؤقت)" });
  if (g) return g;
  return NextResponse.json(await maintenance());
}
