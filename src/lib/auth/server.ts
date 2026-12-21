// أدوات المصادقة على الخادم: قراءة هوية الطلب (من ترويسات proxy الموثوقة) + سجل التدقيق
import { db } from "@/db";
import { authEvents } from "@/db/schema";
import type { ActionId } from "@/lib/roles";

export interface ReqUser {
  id: number;
  email: string;
  name: string;
  role: string;
  isOwner: boolean;
  caps: Set<string>;
  decide: Set<string>;
}

/** هوية الطلب كما حقنها proxy بعد التحقق من الرمز وقاعدة البيانات (الترويسات القادمة من العميل تُستبدل دائماً) */
export function reqUser(req: Request): ReqUser | null {
  const h = req.headers;
  const id = Number(h.get("x-nexus-uid"));
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    id,
    email: decodeURIComponent(h.get("x-nexus-email") ?? ""),
    name: decodeURIComponent(h.get("x-nexus-user") ?? ""),
    role: h.get("x-nexus-role") ?? "operator",
    isOwner: h.get("x-nexus-owner") === "1",
    caps: new Set((h.get("x-nexus-caps") ?? "").split(",").filter(Boolean)),
    decide: new Set((h.get("x-nexus-decide") ?? "").split(",").filter(Boolean)),
  };
}

export function reqHas(req: Request, a: ActionId): boolean {
  return reqUser(req)?.caps.has(a) ?? false;
}

export function clientIp(req: Request): string {
  // x-real-ip (يضعه Vercel/الـ proxy الموثوق) هو الأعلى ثقة. ثم الطرف الأيمن من سلسلة XFF:
  // كل proxy موثوق يضيف IP المتصل به فعلياً، والطرف الأيسر يتحكم به العميل (سابقاً كان يُقرأ أولاً = قابل للتزييف).
  const real = (req.headers.get("x-real-ip") ?? "").trim();
  if (real) return real;
  const chain = (req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-forwarded-for") ?? "").split(",");
  for (let i = chain.length - 1; i >= 0; i--) {
    const v = chain[i].trim();
    if (v) return v;
  }
  return "";
}

export async function audit(req: Request | null, e: { userId?: number | null; email?: string; event: string; detail?: string; actor?: string }) {
  try {
    await db.insert(authEvents).values({
      userId: e.userId ?? null,
      email: (e.email ?? "").toLowerCase().slice(0, 200),
      event: e.event,
      detail: (e.detail ?? "").slice(0, 1000),
      actor: (e.actor ?? "").slice(0, 200),
      ip: req ? clientIp(req).slice(0, 80) : "",
      ua: req ? (req.headers.get("user-agent") ?? "").slice(0, 300) : "",
    });
  } catch {
    /* التدقيق لا يُفشل الطلب */
  }
}

export const EVENT_LABELS: Record<string, string> = {
  login_ok: "دخول ناجح",
  login_failed: "محاولة دخول فاشلة",
  login_locked: "قفل الحساب مؤقتاً",
  login_blocked: "حجب الدخول (تعطيل/قفل)",
  logout: "تسجيل خروج",
  password_changed: "تغيير كلمة المرور",
  user_created: "إنشاء مستخدم",
  user_updated: "تعديل مستخدم",
  user_deleted: "حذف مستخدم",
  user_disabled: "تعطيل مستخدم",
  user_enabled: "تفعيل مستخدم",
  password_reset: "إعادة تعيين كلمة المرور",
  sessions_revoked: "إنهاء كل الجلسات",
  permissions_changed: "تعديل الصلاحيات",
  owner_bootstrap: "تهيئة حساب المالك",
};
