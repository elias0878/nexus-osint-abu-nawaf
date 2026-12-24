import { NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { entities, results } from "@/db/schema";
import { reverseSearchLinks } from "@/lib/engine/modules-web";
import { confirmSame, fetchPrint, reverseImageSearch } from "@/lib/engine/reverse-image";
import { dHashDistance, fetchAvatarDhash, getKeys, http } from "@/lib/engine/util";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** البحث بالصورة على الويب: نتيجة الوحدة المحفوظة إن وُجدت، وإلا بحث حيّ بسقف زمني */
async function webMatches(invId: number, url: string): Promise<{ web: Record<string, unknown> | null; web_error?: string }> {
  if (Number.isInteger(invId)) {
    const [prev] = await db
      .select({ data: results.data })
      .from(results)
      .where(and(eq(results.investigationId, invId), eq(results.module, "image_reverse"), eq(results.ok, 1), sql`${results.data}->>'url' = ${url}`, sql`${results.data}->>'skipped' is null`))
      .orderBy(desc(results.id))
      .limit(1);
    if (prev?.data) return { web: prev.data as Record<string, unknown> };
  }
  try {
    const signal = AbortSignal.timeout(45_000);
    const r = await http(url, { timeout: 15_000, signal, maxBytes: 8_000_000, headers: { accept: "image/*,*/*;q=0.8" } }).catch(() => null);
    const x = await reverseImageSearch({ bytes: r?.ok && r.bytes?.length ? r.bytes : null, url, signal, keys: await getKeys() });
    if (!x.ok) return { web: null, web_error: x.error };
    const row = (h: (typeof x.hits)[number]) => ({ ...h, size: h.width ? `${h.width}×${h.height}` : undefined });
    return {
      web: {
        total: x.hits.length,
        matches: x.hits.filter((h) => h.verdict === "exact" || h.verdict === "near").map(row).slice(0, 40),
        unverified: x.hits.filter((h) => h.verdict === "unverified").map(row).slice(0, 12),
        look_alike: x.hits.filter((h) => h.verdict === "none").map(row).slice(0, 12),
        ocr_text: x.ocr_text || null,
        tags: x.tags,
      },
    };
  } catch (e) {
    return { web: null, web_error: e instanceof Error ? e.message : "فشل" };
  }
}

/** مطابقات بصرية داخلية للصورة عبر SHA-256 + البصمة الإدراكية 64-bit dHash + روابط البحث العكسي */
export async function POST(req: Request) {
  let body: { investigationId?: number; url?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const url = String(body.url ?? "");
  if (!/^https?:\/\//i.test(url)) return NextResponse.json({ error: "رابط صورة غير صالح" }, { status: 400 });
  const invId = Number(body.investigationId);
  const webP = webMatches(invId, url);
  const matches: { entityId: number; url: string; reason: string; distance?: number }[] = [];

  if (Number.isInteger(invId)) {
    const [rows, ents] = await Promise.all([
      db
        .select({ entityId: results.entityId, data: results.data })
        .from(results)
        .where(and(eq(results.investigationId, invId), eq(results.module, "image_osint"), eq(results.ok, 1))),
      db
        .select({ id: entities.id, value: entities.value, data: entities.data })
        .from(entities)
        .where(and(eq(entities.investigationId, invId), eq(entities.type, "image"))),
    ]);

    const urlOf = new Map(ents.map((e) => [e.id, e.value]));
    const meResult = rows.find((r) => (r.data as { url?: string })?.url === url)?.data as
      | { sha256?: string; dhash?: string; width?: number; height?: number; bytes?: number }
      | undefined;
    const myDhash = meResult?.dhash || (await fetchAvatarDhash(url));

    const mine = myDhash ? await fetchPrint(url) : null;
    const seen = new Set<number>();
    for (const r of rows) {
      const d = r.data as { url?: string; sha256?: string; dhash?: string };
      if (!d?.url || d.url === url) continue;
      if (meResult?.sha256 && d.sha256 === meResult.sha256) {
        seen.add(r.entityId);
        matches.push({ entityId: r.entityId, url: urlOf.get(r.entityId) ?? d.url, reason: "تطابق بايت حرفي (SHA-256)", distance: 0 });
      } else if (myDhash && d.dhash) {
        const dist = dHashDistance(myDhash, d.dhash);
        const pct = dist <= 9 ? await confirmSame(mine, d.url) : null;
        if (pct != null) {
          seen.add(r.entityId);
          matches.push({
            entityId: r.entityId,
            url: urlOf.get(r.entityId) ?? d.url,
            reason: `الصورة نفسها (${pct}%)`,
            distance: dist,
          });
        }
      }
    }
    // فحص بقية كيانات الصور التي تحمل dhash محفوظ في data
    if (myDhash) {
      for (const e of ents) {
        if (e.value === url || seen.has(e.id)) continue;
        const dh = (e.data?.dhash as string | undefined) || (e.data?.avatarDhash as string | undefined);
        if (dh) {
          const dist = dHashDistance(myDhash, dh);
          const pct = dist <= 9 ? await confirmSame(mine, /^https?:/.test(e.value) ? e.value : "") : null;
          if (pct != null) {
            matches.push({
              entityId: e.id,
              url: e.value,
              reason: `الصورة نفسها (${pct}%)`,
              distance: dist,
            });
          }
        }
      }
    }
  }
  return NextResponse.json({ url, matches, ...(await webP), reverse_search: reverseSearchLinks(url) });
}
