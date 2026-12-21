import { db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  // sha = بصمة البناء الحالية (VERCEL_GIT_COMMIT_SHA) — تُستخدم للتحقق من وصول نشر جديد
  const sha = process.env.VERCEL_GIT_COMMIT_SHA ?? null;
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, sha });
  } catch {
    return Response.json({ ok: false, sha }, { status: 500 });
  }
}
