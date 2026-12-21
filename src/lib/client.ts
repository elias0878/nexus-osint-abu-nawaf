"use client";
// مساعد الواجهة: هوية المستخدم المسجّل وصلاحياته (P-10) + fetch يتعامل مع الجلسة وبوابة الموافقة (202)
import { useEffect, useState } from "react";
import type { ActionId, RoleId } from "@/lib/roles";

// الهوية تأتي من الجلسة الموثّقة على الخادم (/api/auth/me) — لا اختيار للدور من الواجهة
export interface Me {
  id: number;
  email: string;
  name: string;
  role: RoleId;
  roleName: string;
  isOwner: boolean;
  caps: ActionId[];
  decide: ActionId[];
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

let meCache: Me | null = null;
let mePromise: Promise<Me | null> | null = null;

export function loadMe(force = false): Promise<Me | null> {
  if (!force && meCache) return Promise.resolve(meCache);
  if (!force && mePromise) return mePromise;
  mePromise = fetch("/api/auth/me", { cache: "no-store" })
    .then(async (r) => {
      if (r.status === 401) {
        redirectToLogin();
        return null;
      }
      return r.ok ? ((await r.json()) as Me) : null;
    })
    .catch(() => null)
    .then((m) => {
      meCache = m;
      mePromise = null;
      if (typeof window !== "undefined") window.dispatchEvent(new Event("nexus-me"));
      return m;
    });
  return mePromise;
}

export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(meCache);
  useEffect(() => {
    let alive = true;
    void loadMe().then((m) => alive && setMe(m));
    const f = () => setMe(meCache);
    window.addEventListener("nexus-me", f);
    return () => {
      alive = false;
      window.removeEventListener("nexus-me", f);
    };
  }, []);
  return me;
}

/** توافق مع الصفحات القديمة: [الدور، الاسم] من الجلسة */
export function useRole(): [RoleId, string] {
  const me = useMe();
  return [me?.role ?? ("operator" as RoleId), me?.name || me?.email || ""];
}

/** هل يملك المستخدم الحالي الإجراء؟ (الصلاحيات الفعلية من الخادم) */
export function useCan(action: ActionId): boolean {
  const me = useMe();
  return Boolean(me?.caps.includes(action));
}

/** تنقل كامل (يعيد تحميل الصفحة) — لازم بعد تغيّر الجلسة كي تُعاد قراءة الهوية من الخادم */
export function hardNav(url: string) {
  window.location.href = url;
}

function redirectToLogin() {
  if (typeof window === "undefined" || window.location.pathname.startsWith("/login")) return;
  hardNav(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
}

export async function logout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  meCache = null;
  hardNav("/login");
}

/** الترويسات تُحقن على الخادم من الجلسة (proxy) — لا شيء يُرسل من العميل */
export function roleHeaders(): Record<string, string> {
  return {};
}

export interface ApiResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T & { error?: string; message?: string; pendingApproval?: boolean; approvalId?: number };
  pendingApproval: boolean;
}

/** fetch موحّد: JSON + ترويسات الدور + 202 = «أُرسل للموافقة» */
export async function api<T = Record<string, unknown>>(url: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  const r = await fetch(url, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: { "content-type": "application/json", ...roleHeaders() },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data = (await r.json().catch(() => ({}))) as ApiResult<T>["data"];
  if (r.status === 401) redirectToLogin();
  if (r.status === 403 && (data as { code?: string })?.code === "must_change_password" && typeof window !== "undefined") hardNav("/account?force=1");
  return { ok: r.ok, status: r.status, data, pendingApproval: r.status === 202 && Boolean(data?.pendingApproval) };
}

/** يرمي عند الفشل، ويعيد رسالة الموافقة إن كانت 202 */
export async function apiOrThrow<T = Record<string, unknown>>(url: string, init: { method?: string; body?: unknown } = {}) {
  const r = await api<T>(url, init);
  if (!r.ok) throw new Error(r.data?.error ?? `HTTP ${r.status}`);
  return r;
}
