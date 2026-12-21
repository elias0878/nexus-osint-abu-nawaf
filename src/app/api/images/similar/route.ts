import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { entities, results } from "@/db/schema";
import { reverseSearchLinks } from "@/lib/engine/modules-web";
import { dHashDistance, fetchAvatarDhash } from "@/lib/engine/util";

export const dynamic = "force-dynamic";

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

    const seen = new Set<number>();
    for (const r of rows) {
      const d = r.data as { url?: string; sha256?: string; dhash?: string };
      if (!d?.url || d.url === url) continue;
      if (meResult?.sha256 && d.sha256 === meResult.sha256) {
        seen.add(r.entityId);
        matches.push({ entityId: r.entityId, url: urlOf.get(r.entityId) ?? d.url, reason: "تطابق بايت حرفي (SHA-256)", distance: 0 });
      } else if (myDhash && d.dhash) {
        const dist = dHashDistance(myDhash, d.dhash);
        if (dist <= 9) {
          seen.add(r.entityId);
          matches.push({
            entityId: r.entityId,
            url: urlOf.get(r.entityId) ?? d.url,
            reason: `تطابق بصري عبر dHash (${Math.round(((64 - dist) / 64) * 100)}%)`,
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
          if (dist <= 9) {
            matches.push({
              entityId: e.id,
              url: e.value,
              reason: `تطابق بصري عبر dHash (${Math.round(((64 - dist) / 64) * 100)}%)`,
              distance: dist,
            });
          }
        }
      }
    }
  }
  return NextResponse.json({ url, matches, reverse_search: reverseSearchLinks(url) });
}
