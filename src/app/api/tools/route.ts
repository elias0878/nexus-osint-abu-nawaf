import { NextResponse } from "next/server";
import { actorOf, gate } from "@/lib/authz";
import { getJob, listJobs, runBatch, runJob, toolsStatus, type JobKind } from "@/lib/engine/tool-jobs";
import { EXTERNAL_TOOLS } from "@/lib/engine/external";
import { prewarm, runtimeEnvSnapshot, runtimeToolOf } from "@/lib/engine/runtime-tools";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const KINDS: JobKind[] = ["install", "reinstall", "test", "verify"];

/**
 * إدارة الأدوات الداخلية:
 * GET: حالة كل أداة + المهام + البيئة (مسار/مساحة/إصدارات).
 * POST { bin, action }: تثبيت/إعادة تثبيت (صلاحية تعديل) · اختبار/تحقق (تصدير).
 * POST { bins:[...] | all:true, action }: تثبيت مجموعة أو الكل دفعة واحدة.
 * GET ?job=<id>: مخرجات مهمة جارية. GET ?prewarm=1: تهيئة البيئة مسبقاً.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (sp.get("job")) {
    const g = await gate(req, "export");
    if (g) return g;
    return NextResponse.json({ job: getJob(sp.get("job")!) ?? null });
  }
  const g = await gate(req, "export");
  if (g) return g;
  if (sp.get("prewarm") === "1") {
    const r = await prewarm();
    return NextResponse.json({ ok: true, prewarm: r });
  }
  const tools = await toolsStatus();
  return NextResponse.json({
    tools,
    jobs: listJobs(),
    env: { ...runtimeEnvSnapshot(), serverless: Boolean(process.env.VERCEL) },
  });
}

export async function POST(req: Request) {
  let body: { bin?: string; bins?: string[]; all?: boolean; action?: JobKind };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const action = body.action as JobKind;
  if (!KINDS.includes(action)) return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  const isWrite = action === "install" || action === "reinstall";
  const g = await gate(req, isWrite ? "edit_settings" : "export", {
    payload: { bin: body.bin ?? body.bins ?? "all", action },
    reason: `أداة داخلية: ${action}`,
  });
  if (g) return g;

  // دفعة: كل الأدوات أو قائمة محددة
  if (body.all || Array.isArray(body.bins)) {
    const known = EXTERNAL_TOOLS.map((t) => t.bin);
    const targets = body.all ? known.filter((b) => runtimeToolOf(b)) : (body.bins ?? []).map(String).filter((b) => known.includes(b));
    if (!targets.length) return NextResponse.json({ error: "لا أدوات صالحة" }, { status: 400 });
    // سقف 12 أداة لكل طلب (مهلة 300ث) — الواجهة تقسّم البقية تلقائياً
    const chunk = targets.slice(0, 12);
    const rest = targets.slice(12);
    const r = await runBatch(chunk, action as "install" | "reinstall", actorOf(req));
    return NextResponse.json({ ok: r.ok, results: r.results, rest, done: chunk.length, total: targets.length });
  }

  const bin = String(body.bin ?? "");
  if (!EXTERNAL_TOOLS.some((t) => t.bin === bin)) return NextResponse.json({ error: "أداة غير معروفة" }, { status: 400 });
  try {
    const job = await runJob(bin, action, actorOf(req));
    return NextResponse.json({ ok: job.state === "ok", job });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
