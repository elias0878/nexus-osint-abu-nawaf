import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { approvals, investigations } from "@/db/schema";
import { actorOf, canReq } from "@/lib/authz";
import { executeApproval, rejectApproval } from "@/lib/engine/actions";

export const dynamic = "force-dynamic";
// المشغّل يعمل بعد الاستجابة عبر after() حتى هذا السقف (Vercel Fluid: 300ث)
export const maxDuration = 300;

/** P-10: طابور الموافقات (SamiGPT gated tools) */
export async function GET(req: Request) {
  const status = new URL(req.url).searchParams.get("status");
  const rows = await db
    .select({
      id: approvals.id,
      investigationId: approvals.investigationId,
      action: approvals.action,
      requestedBy: approvals.requestedBy,
      payload: approvals.payload,
      reason: approvals.reason,
      status: approvals.status,
      resolvedBy: approvals.resolvedBy,
      result: approvals.result,
      createdAt: approvals.createdAt,
      resolvedAt: approvals.resolvedAt,
      seed: investigations.seed,
    })
    .from(approvals)
    .leftJoin(investigations, eq(investigations.id, approvals.investigationId))
    .where(status ? eq(approvals.status, status) : undefined)
    .orderBy(desc(approvals.id))
    .limit(200);
  // لا تُعرض قيم المفاتيح المعلّقة — أسماؤها فقط
  return NextResponse.json(
    rows.map((r) => (r.action === "edit_api_keys" && r.payload && typeof r.payload === "object" && "edits" in r.payload ? { ...r, payload: { keys: Object.keys((r.payload as { edits: object }).edits) } } : r)),
  );
}

export async function POST(req: Request) {
  if (!canReq(req, "approve")) return NextResponse.json({ error: "الاعتماد للمشرف T3 أو القيادة فقط" }, { status: 403 });
  let body: { id?: number; decision?: "approve" | "reject"; reason?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const id = Number(body.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "رقم الطلب مطلوب" }, { status: 400 });
  const by = actorOf(req);
  try {
    if (body.decision === "reject") {
      await rejectApproval(id, by, body.reason);
      return NextResponse.json({ ok: true, status: "rejected" });
    }
    const result = await executeApproval(id, by);
    return NextResponse.json({ ok: true, status: "approved", result });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "فشل" }, { status: 400 });
  }
}
