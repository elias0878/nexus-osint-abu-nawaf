import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { results } from "@/db/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  const sp = new URL(req.url).searchParams;
  const entityId = sp.get("entityId");
  const mod = sp.get("module");
  const conds = [eq(results.investigationId, id)];
  if (entityId) conds.push(eq(results.entityId, Number(entityId)));
  if (mod) conds.push(eq(results.module, mod));
  const rows = await db.select().from(results).where(and(...conds)).orderBy(desc(results.id)).limit(entityId || mod ? 300 : 200);
  // ترتيب ذكي للعرض: الناجح وغير الفارغ أولاً (أغنى معلومات)، ثم المفيد بحجم البيانات، ثم الفشل؛ وداخل ذلك الأحدث أولاً
  const infoScore = (r: (typeof rows)[number]) => {
    const d = (r.data ?? {}) as Record<string, unknown>;
    let n = 0;
    for (const k of ["candidates", "items", "accounts", "found", "urls", "sample", "subdomains", "hosts", "emails", "used_on", "registered", "taken"]) {
      const v = d[k];
      if (Array.isArray(v)) n += v.length;
      else if (typeof v === "number") n += v;
    }
    return n;
  };
  const ranked = [...rows].sort((a, b) => {
    const av = a.ok ? 1 : 0;
    const bv = b.ok ? 1 : 0;
    if (av !== bv) return bv - av;
    const as = infoScore(a);
    const bs = infoScore(b);
    if (as !== bs) return bs - as;
    return b.id - a.id;
  });
  return NextResponse.json(ranked.map(({ investigationId: _i, ...r }) => { void _i; return r; }));
}
