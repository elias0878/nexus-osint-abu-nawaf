import { NextResponse } from "next/server";
import { and, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { edges, entities } from "@/db/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** من أين جاء هذا الرابط/الصورة؟ يعيد الكيان ومصدره والكيانات الأم والوحدة */
export async function GET(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  const url = new URL(req.url).searchParams.get("url") ?? "";
  if (!url) return NextResponse.json({ error: "url مطلوب" }, { status: 400 });
  const like = `%${url.replace(/[%_]/g, "")}%`;
  const found = await db
    .select()
    .from(entities)
    .where(and(eq(entities.investigationId, id), or(eq(entities.value, url), ilike(entities.value, like), sql`${entities.data}::text ilike ${like}`)))
    .limit(10);
  const out = [];
  for (const e of found) {
    const incoming = await db.select().from(edges).where(and(eq(edges.investigationId, id), eq(edges.target, e.id)));
    const parents = [];
    for (const ed of incoming) {
      const p = await db.select({ id: entities.id, type: entities.type, value: entities.value }).from(entities).where(eq(entities.id, ed.source)).limit(1);
      if (p[0]) parents.push({ ...p[0], relation: ed.relation, module: ed.module });
    }
    out.push({ entity: { id: e.id, type: e.type, value: e.value, label: e.label, sourceModule: e.sourceModule, confidence: e.confidence, data: e.data }, parents });
  }
  return NextResponse.json({ url, matches: out });
}
