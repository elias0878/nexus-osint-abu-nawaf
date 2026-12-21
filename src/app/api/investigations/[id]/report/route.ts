import crypto from "node:crypto";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { investigations, reportFiles } from "@/db/schema";
import { gate, actorOf } from "@/lib/authz";
import { renderReportPdf } from "@/lib/engine/report-pdf";
import { addLog, pushTimeline } from "@/lib/engine/runner";
import { sanitizeReportSpec } from "@/lib/report-spec";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** مدة بقاء ملف PDF على الخادم (تُحدَّث مع كل توليد جديد) — يبقى جاهزاً للتنزيل في أي وقت خلالها */
const REPORT_KEEP_DAYS = 90;

/**
 * POST: يولّد تقرير PDF مخصّصاً داخل الخادم ويحفظه على الخادم، ويعيد رابط تنزيل جاهزاً (متاح دائماً بعد التوليد).
 * GET ?file=&t=: تنزيل ملف PDF الجاهز (يُبث على دفعات — لا حدّ لحجم الملف).
 * GET (بلا معاملات): قائمة ملفات PDF الجاهزة لهذا التحقيق — تظهر في الواجهة للتحميل في أي وقت.
 */
export async function GET(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });
  const sp = new URL(req.url).searchParams;
  const fid = Number(sp.get("file"));
  // بلا ?file ⇒ قائمة الملفات الجاهزة (يظهر بعد التوليد ويبقى قابلاً للتحميل)
  if (!sp.get("file")) {
    const g0 = await gate(req, "export", { investigationId: id });
    if (g0) return g0;
    const rows = await db
      .select({ id: reportFiles.id, filename: reportFiles.filename, size: reportFiles.size, pages: reportFiles.pages, createdAt: reportFiles.createdAt, createdBy: reportFiles.createdBy })
      .from(reportFiles)
      .where(eq(reportFiles.investigationId, id))
      .orderBy(desc(reportFiles.id))
      .limit(30);
    const files = rows.map((r) => ({ ...r, url: `/api/investigations/${id}/report?file=${r.id}` }));
    return NextResponse.json({ files, keepDays: REPORT_KEEP_DAYS });
  }
  const t = sp.get("t") ?? "";
  if (!Number.isInteger(fid)) return NextResponse.json({ error: "رابط غير صالح" }, { status: 400 });
  // التنزيل يتطلب جلسة مستخدمة مصرّحاً لها (الرابط من قائمة «التقارير المحفوظة» بلا رمز، أو مع رمز الملف)
  const g = await gate(req, "export", { investigationId: id });
  if (g) return g;
  const [f] = await db
    .select()
    .from(reportFiles)
    .where(and(eq(reportFiles.id, fid), eq(reportFiles.investigationId, id), t ? eq(reportFiles.token, t) : sql`true`))
    .limit(1);
  if (!f) return NextResponse.json({ error: "انتهت صلاحية الملف — أعد توليد التقرير" }, { status: 404 });
  const buf = Buffer.from(f.bytes);
  const CH = 1 << 20;
  let off = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (off >= buf.length) return c.close();
      c.enqueue(new Uint8Array(buf.subarray(off, off + CH)));
      off += CH;
    },
  });
  const inline = sp.get("inline") === "1";
  return new NextResponse(stream, {
    headers: {
      "content-type": "application/pdf",
      "content-length": String(buf.length),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${f.filename.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      "cache-control": "private, no-store",
    },
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const started = Date.now();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });
  const g = await gate(req, "export", { investigationId: id });
  if (g) return g;
  const [inv] = await db.select({ id: investigations.id, seed: investigations.seed }).from(investigations).where(eq(investigations.id, id)).limit(1);
  if (!inv) return NextResponse.json({ error: "التحقيق غير موجود" }, { status: 404 });
  const spec = sanitizeReportSpec(await req.json().catch(() => ({})));
  if (!spec.sections.length) return NextResponse.json({ error: "اختر قسماً واحداً على الأقل" }, { status: 400 });

  // تنظيف ملفات هذا التحقيق المنتهية مدة بقائها فقط (لا يمس ملفات التحقيقات الأخرى)
  await db
    .delete(reportFiles)
    .where(and(eq(reportFiles.investigationId, id), lt(reportFiles.createdAt, new Date(Date.now() - REPORT_KEEP_DAYS * 86400_000))))
    .catch(() => {});

  try {
    const r = await renderReportPdf(id, spec, { deadline: started + (maxDuration - 6) * 1000 });
    if (!r) return NextResponse.json({ error: "التحقيق غير موجود" }, { status: 404 });
    const token = crypto.randomBytes(18).toString("base64url");
    const filename = `${r.ref}.pdf`;
    const [row] = await db
      .insert(reportFiles)
      .values({ investigationId: id, token, filename, bytes: r.pdf, size: r.pdf.length, pages: r.pages, spec, createdBy: actorOf(req) })
      .returning({ id: reportFiles.id });
    const mb = Math.round((r.pdf.length / 1048576) * 10) / 10;
    await addLog(id, "info", `📄 تقرير PDF مخصّص: ${r.pages} صفحة · ${r.sections} قسماً · ${r.images.embedded}/${r.images.used} صورة · ${mb}MB · ${Math.round(r.ms.total / 1000)}ث — ${actorOf(req)}`).catch(() => {});
    await pushTimeline(id, "report_pdf", `${r.pages} صفحة`).catch(() => {});
    return NextResponse.json({
      ok: true,
      file: row.id,
      url: `/api/investigations/${id}/report?file=${row.id}&t=${token}`,
      filename,
      size: r.pdf.length,
      pages: r.pages,
      sections: r.sections,
      images: r.images,
      ms: r.ms,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("report pdf failed", id, msg);
    return NextResponse.json({ error: `تعذّر توليد PDF: ${msg.slice(0, 300)}` }, { status: 500 });
  }
}
