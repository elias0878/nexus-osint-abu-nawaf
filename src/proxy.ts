// بوابة المصادقة الإلزامية: لا صفحة ولا واجهة برمجية بدون جلسة صالحة.
// - يتحقق من توقيع الرمز، ثم من المستخدم في قاعدة البيانات (نشِط · غير مقفل · نسخة الجلسة مطابقة) مع ذاكرة 15 ثانية.
// - يحقن هوية موثوقة في ترويسات الطلب (x-nexus-uid/role/caps/...) بعد حذف أي ترويسات مماثلة أرسلها العميل.
// - يجدّد الرمز تلقائياً بعد منتصف عمره (جلسة منزلقة).
import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { decisionCaps, effectiveCaps } from "@/lib/auth/perms";
import { cookieOptions, newSession, SESSION_COOKIE, verifySession } from "@/lib/auth/token";

const PUBLIC_PATHS = [/^\/login(?:\/|$)/, /^\/api\/auth\/login$/, /^\/api\/health(?:\/|$)/, /^\/api\/cron\//, /^\/api\/investigations\/\d+\/continue$/, /^\/brand\//, /^\/favicon\.ico$/, /^\/robots\.txt$/];
const PASSWORD_PATHS = [/^\/account(?:\/|$)/, /^\/api\/auth\//];
const IDENTITY_HEADERS = ["x-nexus-uid", "x-nexus-role", "x-nexus-user", "x-nexus-email", "x-nexus-owner", "x-nexus-caps", "x-nexus-decide"];

type U = typeof users.$inferSelect;
const cache = new Map<number, { at: number; u: U | null }>();
const TTL = 15_000;

async function loadUser(id: number): Promise<U | null> {
  const c = cache.get(id);
  if (c && Date.now() - c.at < TTL) return c.u;
  const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  cache.set(id, { at: Date.now(), u: u ?? null });
  if (cache.size > 500) cache.delete(cache.keys().next().value as number);
  return u ?? null;
}

function deny(req: NextRequest, reason: string, clear = true) {
  const p = req.nextUrl.pathname;
  let res: NextResponse;
  if (p.startsWith("/api/")) {
    res = NextResponse.json({ error: reason === "must_change_password" ? "يجب تغيير كلمة المرور أولاً" : "يلزم تسجيل الدخول", code: reason }, { status: reason === "must_change_password" ? 403 : 401 });
  } else {
    const url = req.nextUrl.clone();
    url.pathname = reason === "must_change_password" ? "/account" : "/login";
    url.search = reason === "must_change_password" ? "?force=1" : p && p !== "/" ? `?next=${encodeURIComponent(p + req.nextUrl.search)}` : "";
    res = NextResponse.redirect(url);
  }
  if (clear && reason !== "must_change_password") res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const headers = new Headers(req.headers);
  for (const h of IDENTITY_HEADERS) headers.delete(h);

  const tok = req.cookies.get(SESSION_COOKIE)?.value;
  const sess = verifySession(tok);

  if (PUBLIC_PATHS.some((r) => r.test(path))) {
    // صفحة الدخول لمن لديه جلسة صالحة → الرئيسية
    if (sess && path === "/login") {
      const u = await loadUser(sess.u).catch(() => null);
      if (u && u.active && u.sessionVersion === sess.v) return NextResponse.redirect(new URL(req.nextUrl.searchParams.get("next") || "/", req.url));
    }
    return NextResponse.next({ request: { headers } });
  }

  if (!sess) return deny(req, tok ? "session_invalid" : "unauthenticated", Boolean(tok));
  let u: U | null;
  try {
    u = await loadUser(sess.u);
  } catch {
    return NextResponse.json({ error: "تعذّر التحقق من الجلسة (قاعدة البيانات)" }, { status: 503 });
  }
  if (!u || !u.active || u.sessionVersion !== sess.v) return deny(req, "session_revoked");
  if (u.mustChangePassword && !PASSWORD_PATHS.some((r) => r.test(path))) return deny(req, "must_change_password", false);

  const caps = effectiveCaps({ role: u.role, isOwner: u.isOwner, permissions: u.permissions });
  const decide = decisionCaps({ role: u.role, isOwner: u.isOwner, permissions: u.permissions }, caps);
  headers.set("x-nexus-uid", String(u.id));
  headers.set("x-nexus-role", u.isOwner ? "admin" : u.role);
  headers.set("x-nexus-user", encodeURIComponent(u.name || u.email));
  headers.set("x-nexus-email", encodeURIComponent(u.email));
  headers.set("x-nexus-owner", u.isOwner ? "1" : "0");
  headers.set("x-nexus-caps", caps.join(","));
  headers.set("x-nexus-decide", decide.join(","));

  const res = NextResponse.next({ request: { headers } });
  // تجديد منزلق بعد منتصف عمر الرمز
  const now = Math.floor(Date.now() / 1000);
  if (sess.e - now < (sess.e - sess.i) / 2) {
    const n = newSession(u.id, u.sessionVersion, Boolean(sess.r));
    res.cookies.set(SESSION_COOKIE, n.token, cookieOptions(n.maxAge));
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|brand/|favicon.ico).*)"],
};
