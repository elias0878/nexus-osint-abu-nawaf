import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { edges, entities } from "@/db/schema";
import { actorOf, gate } from "@/lib/authz";
import { normalizeEntity } from "@/lib/detect";
import { loadConnections } from "@/lib/engine/connections";
import { addLog, pushTimeline } from "@/lib/engine/runner";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** جدول المتابِعين/المتابَعين لتحقيق كامل أو لحساب واحد (?entity=ID) */
export async function GET(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  const eid = Number(new URL(req.url).searchParams.get("entity") ?? "");
  const { rows, perAccount } = await loadConnections(id, Number.isInteger(eid) && eid > 0 ? eid : undefined);
  const acc = Number.isInteger(eid) && eid > 0 ? perAccount.get(eid) : undefined;
  return NextResponse.json({
    rows,
    totals: {
      followers: rows.filter((r) => r.kind === "follower").length,
      following: rows.filter((r) => r.kind === "following").length,
      others: rows.filter((r) => r.kind === "connection").length,
      all: rows.length,
    },
    account: acc ?? null,
  });
}

interface PromoteItem {
  type: string;
  value: string;
  kind?: string;
  name?: string;
  avatar?: string | null;
  parentId?: number;
}

/**
 * ترقية صفوف من جدول الصلات إلى كيانات يمكن تشغيل الوحدات عليها وتظهر في الخريطة.
 * لا توسيع تلقائي (منع الانجراف): الكيان المرقّى «مكتمل» حتى يشغّل المحقق وحداته يدوياً.
 */
export async function POST(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  let body: { action?: string; items?: PromoteItem[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  if (body.action !== "promote") return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  const g = await gate(req, "add_elements", { investigationId: id });
  if (g) return g;
  const items = (body.items ?? []).slice(0, 200);
  if (!items.length) return NextResponse.json({ error: "لا صفوف محددة" }, { status: 400 });
  const ids: number[] = [];
  let created = 0;
  for (const it of items) {
    if (!it?.type || !it?.value) continue;
    const n = normalizeEntity(String(it.type), String(it.value));
    const kind = it.kind === "follower" ? "follower" : it.kind === "following" ? "following" : "connection";
    const relation = kind === "follower" ? "متابِع" : kind === "following" ? "يتابع" : "صلة";
    let parentDepth = 0;
    let parentId: number | null = null;
    if (it.parentId) {
      const p = await db.select({ id: entities.id, depth: entities.depth }).from(entities).where(and(eq(entities.investigationId, id), eq(entities.id, Number(it.parentId)))).limit(1);
      if (p.length) {
        parentDepth = p[0].depth;
        parentId = p[0].id;
      }
    }
    const patch = {
      origin: "engage",
      promoted_connection: kind,
      displayName: it.name || undefined,
      avatar: it.avatar || undefined,
      relevance: 45,
      relevance_band: "low",
      relevance_reason: `رُقّي يدوياً من جدول الصلات: ${relation} (ليس دليل هوية)`,
      corroborated: false,
    };
    const ins = await db
      .insert(entities)
      .values({ investigationId: id, type: n.type, value: n.value, key: n.key, label: relation, depth: parentDepth + 1, status: "done", sourceModule: "connections", confidence: 45, data: patch })
      .onConflictDoNothing()
      .returning({ id: entities.id });
    let eid: number;
    if (ins.length) {
      eid = ins[0].id;
      created++;
    } else {
      const ex = await db.select({ id: entities.id, data: entities.data }).from(entities).where(and(eq(entities.investigationId, id), eq(entities.key, n.key))).limit(1);
      if (!ex.length) continue;
      eid = ex[0].id;
      // كيان صلة قديم (origin=friend) → يُرقّى ليظهر في الخريطة؛ وكيان هوية موجود يبقى كما هو
      if ((ex[0].data as Record<string, unknown>)?.origin === "friend") {
        await db
          .update(entities)
          .set({ ignored: false, data: sql`${entities.data} || ${JSON.stringify({ origin: "engage", promoted_connection: kind, relevance_reason: patch.relevance_reason })}::jsonb` })
          .where(eq(entities.id, eid));
      }
    }
    ids.push(eid);
    if (parentId && parentId !== eid) {
      await db.insert(edges).values({ investigationId: id, source: parentId, target: eid, relation, module: "connections" }).onConflictDoNothing();
    }
  }
  if (ids.length) {
    await addLog(id, "info", `⬆ رُقّي ${ids.length} صف من جدول الصلات إلى كيانات (${created} جديد) بواسطة ${actorOf(req)}`);
    await pushTimeline(id, "promote", `${ids.length} صلة`);
  }
  return NextResponse.json({ ok: true, ids, created });
}
