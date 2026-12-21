import { NextResponse } from "next/server";
import { gate } from "@/lib/authz";
import { defaultEngines, engineStatuses, mcpClient, saveEngines, type McpEngineConfig } from "@/lib/engine/external";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** P-12: قائمة المحركات البعيدة + حالة اتصال حيّة (connect=1 يتصل فعلاً ويجلب قائمة الأدوات) */
export async function GET(req: Request) {
  const connect = new URL(req.url).searchParams.get("connect") === "1";
  return NextResponse.json({ engines: await engineStatuses(connect) });
}

/** حفظ/إعادة ضبط المحركات أو استدعاء أداة تجريبية */
export async function POST(req: Request) {
  let body: { engines?: McpEngineConfig[]; reset?: boolean; call?: { engine: string; tool: string; args: Record<string, unknown> } };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  if (body.call) {
    const c = await mcpClient(body.call.engine);
    if (!c) return NextResponse.json({ error: "المحرك غير مفعّل" }, { status: 400 });
    try {
      await c.start();
      const r = await c.call(body.call.tool, body.call.args ?? {}, 45_000);
      return NextResponse.json({ ok: !r.isError, json: r.json, text: r.json ? undefined : r.text.slice(0, 20000) });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }
  const g = await gate(req, "edit_settings");
  if (g) return g;
  if (body.reset) await saveEngines(defaultEngines());
  else if (Array.isArray(body.engines)) {
    const clean = body.engines
      .filter((e) => e && typeof e.id === "string" && typeof e.command === "string")
      .map((e) => ({ id: e.id.slice(0, 40), name: String(e.name ?? e.id).slice(0, 80), command: e.command.slice(0, 300), args: (e.args ?? []).map(String).slice(0, 20), enabled: Boolean(e.enabled), autoTools: (e.autoTools ?? []).map(String).slice(0, 40) }));
    await saveEngines(clean);
  }
  return NextResponse.json({ ok: true, engines: await engineStatuses(false) });
}
