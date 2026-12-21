import { NextResponse } from "next/server";
import { buildSummary, summaryToMarkdown } from "@/lib/engine/summary";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  const s = await buildSummary(id);
  if (!s) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
  if (new URL(req.url).searchParams.get("format") === "md") {
    return new NextResponse(summaryToMarkdown(s), {
      headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename="nexus-${id}-report.md"` },
    });
  }
  return NextResponse.json(s);
}
