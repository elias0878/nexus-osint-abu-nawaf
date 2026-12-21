import { NextResponse } from "next/server";
import { moduleInfos } from "@/lib/engine/registry";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ modules: moduleInfos() });
}
