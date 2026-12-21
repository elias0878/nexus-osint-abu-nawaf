import { NextResponse } from "next/server";
import { detectTypeExplained, normalizeEntity, parseSeeds } from "@/lib/detect";
import { MODULES } from "@/lib/engine/registry";
import { resolveOptions, type InvOptions } from "@/lib/types";

export const dynamic = "force-dynamic";

/** P-07: شارة «النوع المُكتشف (ثقة) + تعديل» + عرض الوحدات التي ستعمل قبل التشغيل */
export async function POST(req: Request) {
  let body: { seeds?: string | string[]; type?: string; options?: Partial<InvOptions> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const seeds = Array.isArray(body.seeds) ? body.seeds : parseSeeds(String(body.seeds ?? ""));
  const opts = resolveOptions(body.options ?? {});
  const rows = seeds.slice(0, 20).map((s) => {
    const ex = detectTypeExplained(s);
    const type = body.type && body.type !== "auto" ? body.type : ex.type;
    const n = normalizeEntity(type, s.replace(/^[a-z]+\s*:\s*/i, ""));
    const all = MODULES.filter((m) => !m.post && m.accepts.includes(n.type));
    const run = all.filter((m) => !opts.excludedModules.includes(m.id) && (!m.collect || opts.scope.collect[m.collect]));
    const off = all.filter((m) => !run.includes(m)).map((m) => ({ id: m.id, name: m.name, why: opts.excludedModules.includes(m.id) ? "مستبعدة يدوياً" : `فئة الجمع «${m.collect}» معطّلة` }));
    return { input: s, ...ex, effectiveType: n.type, value: n.value, overridden: Boolean(body.type && body.type !== "auto"), modules: run.map((m) => ({ id: m.id, name: m.name })), disabled: off };
  });
  const post = MODULES.filter((m) => m.post && !opts.excludedModules.includes(m.id)).map((m) => ({ id: m.id, name: m.name }));
  return NextResponse.json({ rows, post });
}
