import { db, hasDatabaseUrl } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  // sha = بصمة البناء الحالية (VERCEL_GIT_COMMIT_SHA) — تُستخدم للتحقق من وصول نشر جديد
  const sha = process.env.VERCEL_GIT_COMMIT_SHA ?? null;
  if (!hasDatabaseUrl) {
    return Response.json({ ok: false, db_configured: false, message: "DATABASE_URL is not configured yet", sha }, { status: 503 });
  }
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, db_configured: true, sha });
  } catch {
    return Response.json({ ok: false, db_configured: true, sha }, { status: 500 });
  }
}
