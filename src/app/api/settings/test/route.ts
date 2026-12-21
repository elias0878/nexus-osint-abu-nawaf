import { NextResponse } from "next/server";
import { recordTest, testKey } from "@/lib/engine/key-usage";
import { getKeys } from "@/lib/engine/util";
import { SETTING_KEYS } from "@/lib/types";

export const dynamic = "force-dynamic";

/** P-13: «اختبار فوري» لمفتاح */
export async function POST(req: Request) {
  let body: { key?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const k = String(body.key ?? "");
  if (!SETTING_KEYS.some((x) => x.key === k)) return NextResponse.json({ error: "مفتاح غير معروف" }, { status: 400 });
  const r = await testKey(k, await getKeys(true));
  await recordTest(k, r);
  return NextResponse.json(r);
}
