import { NextResponse } from "next/server";
import { ADOPTION_BATCHES, BACKLOG, CATALOG, CATALOG_CATEGORIES, INTEGRATION_LABELS } from "@/lib/catalog";
import { EXTERNAL_TOOLS, detectTools } from "@/lib/engine/external";
import { MODULE_MAP } from "@/lib/engine/registry";

export const dynamic = "force-dynamic";

/** كتالوج الأدوات بلا API (110) + حالة دمج كل أداة في المنصة */
export async function GET() {
  const bins = detectTools();
  const items = CATALOG.map((c) => {
    const mods = (c.modules ?? []).filter((m) => MODULE_MAP.has(m));
    const bin = EXTERNAL_TOOLS.find((t) => c.bin && t.bin === c.bin);
    return { ...c, liveModules: mods, binInstalled: bin ? Boolean(bins[bin.bin]) : null };
  });
  return NextResponse.json({ items, categories: CATALOG_CATEGORIES, labels: INTEGRATION_LABELS, backlog: BACKLOG, batches: ADOPTION_BATCHES });
}
