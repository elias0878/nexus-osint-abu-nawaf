import { NextResponse } from "next/server";
import { db } from "@/db";
import { actorOf, decidesReq } from "@/lib/authz";
import { approvals } from "@/db/schema";
import { EXTERNAL_TOOLS, detectTools, engineStatuses } from "@/lib/engine/external";
import { applyKeyEdits, keyStatuses } from "@/lib/engine/key-usage";
import { moduleInfos } from "@/lib/engine/registry";
import { getKeys } from "@/lib/engine/util";
import { SETTING_KEYS } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const [keys, st] = await Promise.all([getKeys(true), keyStatuses()]);
  // P-13: صف لكل مفتاح: الحالة + آخر اختبار + عدّاد استخدام + انتهاء + نسبة الحصة
  const out: Record<string, unknown> = {};
  for (const k of SETTING_KEYS) {
    const v = keys[k.key] ?? "";
    const s = st.get(k.key);
    const pct = k.quota && s ? Math.round((s.periodUses / k.quota) * 100) : 0;
    const expired = s?.expiresAt ? s.expiresAt.getTime() < Date.now() : false;
    out[k.key] = {
      set: !!v,
      preview: v ? (k.secret ? `${v.slice(0, 3)}••••${v.slice(-2)}` : v.slice(0, 60)) : "",
      status: !v ? "unset" : expired ? "expired" : s?.lastTestedAt ? (s.ok ? "ok" : "invalid") : "untested",
      message: s?.message ?? "",
      lastTestedAt: s?.lastTestedAt ?? null,
      lastUsedAt: s?.lastUsedAt ?? null,
      uses: s?.uses ?? 0,
      periodUses: s?.periodUses ?? 0,
      quota: k.quota,
      period: k.period,
      quotaPct: pct,
      warn80: pct >= 80,
      expiresAt: s?.expiresAt ?? null,
    };
  }
  const engines = [
    { id: "bing", name: "Bing (محلي)", active: true },
    { id: "duckduckgo", name: "DuckDuckGo HTML/Lite (محلي)", active: true },
    { id: "searxng", name: "SearXNG (مثيلك)", active: !!keys.SEARXNG_URL },
    { id: "serpapi", name: "SerpAPI (Google)", active: !!keys.SERPAPI_KEY },
    { id: "google-cse", name: "Google CSE", active: !!(keys.GOOGLE_CSE_KEY && keys.GOOGLE_CSE_CX) },
  ];
  // P-12: المحركات البعيدة الحيّة (MCP) + أدوات CLI المحلية — حالة اتصال حقيقية
  const bins = detectTools();
  const local = EXTERNAL_TOOLS.map((t) => ({ ...t, installed: Boolean(bins[t.bin]), path: bins[t.bin] ?? null }));
  const remote = await engineStatuses(false);
  return NextResponse.json({ keys: out, engines, remote, local, modules: moduleInfos() });
}

export async function POST(req: Request) {
  let body: Record<string, string>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  // P-13/RACI (4.1): «تعديل مفاتيح API» — المشغّل R والمشرف A: من لا يملك القرار يُرسَل طلبه للاعتماد
  if (!decidesReq(req, "edit_api_keys")) {
    const [row] = await db
      .insert(approvals)
      .values({ action: "edit_api_keys", requestedBy: actorOf(req), payload: { edits: body }, reason: `تعديل ${Object.keys(body).filter((k) => !k.endsWith("__expires")).join("، ") || "تواريخ انتهاء"}` })
      .returning({ id: approvals.id });
    return NextResponse.json({ pendingApproval: true, approvalId: row.id, message: `تعديل مفاتيح API يتطلب اعتماد المشرف (T3) — الطلب #${row.id} في طابور الموافقات` }, { status: 202 });
  }
  await applyKeyEdits(body);
  return NextResponse.json({ ok: true });
}
