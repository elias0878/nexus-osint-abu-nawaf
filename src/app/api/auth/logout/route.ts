import { NextResponse } from "next/server";
import { audit, reqUser } from "@/lib/auth/server";
import { SESSION_COOKIE } from "@/lib/auth/token";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = reqUser(req);
  if (u) await audit(req, { userId: u.id, email: u.email, event: "logout" });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
