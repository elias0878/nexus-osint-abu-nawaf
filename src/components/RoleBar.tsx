"use client";
// شريط التنقل + قائمة الحساب (المستخدم المسجّل ودوره الفعلي من الجلسة) + عدّاد طابور الموافقات
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { logout, useMe } from "@/lib/client";

export default function RoleBar() {
  const me = useMe();
  const pathname = usePathname();
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetch("/api/approvals?status=pending", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : []))
        .then((d) => Array.isArray(d) && setPending(d.length))
        .catch(() => {});
    };
    f();
    const t = setInterval(f, 15000);
    const onVis = () => {
      if (!document.hidden) f();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const canUsers = Boolean(me?.caps.includes("manage_users"));
  const initials = (me?.name || me?.email || "?").trim().slice(0, 1).toUpperCase();
  const navCls = (href: string, activeTone = "border-cyan-400/70 bg-cyan-500/12 text-cyan-200") =>
    `rounded-lg border px-2.5 py-1.5 transition-colors ${
      pathname === href || (href !== "/" && pathname?.startsWith(href))
        ? activeTone
        : "border-slate-700/80 bg-slate-900/45 text-slate-200 hover:border-cyan-400/60 hover:bg-slate-800/70"
    }`;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <Link href="/dashboard" className={navCls("/dashboard")} title="لوحة الأداء ومؤشرات القيادة">📊 اللوحة</Link>
      <Link href="/catalog" className={navCls("/catalog")} title="كتالوج الأدوات بلا API (110)">🧰 الكتالوج</Link>
      <Link href="/tools" className={navCls("/tools")} title="الأدوات الداخلية: تثبيت · إعادة تثبيت · اختبار · تحقّق">🛠 الأدوات</Link>
      <Link href="/approvals" className={`relative ${pending ? "rounded-lg border border-amber-500/70 bg-amber-500/10 px-2.5 py-1.5 text-amber-200 transition-colors hover:bg-amber-500/20" : navCls("/approvals")}`} title="طابور الموافقات">
        ✅ الموافقات{pending ? <span className="mono mr-1 rounded bg-amber-400 px-1 text-[10px] font-black text-slate-950">{pending}</span> : null}
      </Link>
      {canUsers && (
        <Link href="/admin/users" className={navCls("/admin/users", "border-violet-400/80 bg-violet-500/20 text-violet-100")} title="إدارة المستخدمين والصلاحيات">
          👥 المستخدمون
        </Link>
      )}
      <Link href="/help" className={navCls("/help")} title="الدليل المضمّن وRunbooks وRACI">❓ الدليل</Link>
      <span className="mx-1 h-5 w-px bg-slate-800" />
      <div ref={ref} className="relative">
        <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/60 px-2 py-1 hover:border-cyan-400" title="حسابي">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-gradient-to-br from-cyan-500 to-violet-600 text-[11px] font-black text-white">{initials}</span>
          <span className="max-w-[140px] truncate text-right">
            <span className="block text-[11px] text-slate-200">{me?.name || me?.email || "…"}</span>
            <span className="block text-[9px] text-violet-300">{me?.roleName ?? ""}</span>
          </span>
          <span className="text-slate-500">▾</span>
        </button>
        {open && me && (
          <div className="absolute left-0 z-50 mt-1 w-64 rounded-xl border border-slate-700 bg-slate-950 p-2 shadow-2xl">
            <div className="border-b border-slate-800 px-2 pb-2">
              <div className="truncate text-sm font-bold text-slate-100">{me.name || "—"}</div>
              <div className="mono truncate text-[11px] text-slate-400" dir="ltr">{me.email}</div>
              <div className="mt-1 text-[10px] text-violet-300">
                {me.roleName} · {me.caps.length} صلاحية
              </div>
            </div>
            <Link href="/account" className="mt-1 block rounded-lg px-2 py-1.5 hover:bg-slate-800">🔑 حسابي وتغيير كلمة المرور</Link>
            {canUsers && <Link href="/admin/users" className="block rounded-lg px-2 py-1.5 hover:bg-slate-800">👥 إدارة المستخدمين والصلاحيات</Link>}
            <button onClick={() => void logout()} className="mt-1 block w-full rounded-lg px-2 py-1.5 text-right text-rose-300 hover:bg-rose-500/10">⎋ تسجيل الخروج</button>
          </div>
        )}
      </div>
    </div>
  );
}
