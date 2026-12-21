"use client";
// حسابي: البيانات + الصلاحيات الفعلية + تغيير كلمة المرور (إلزامي عند أول دخول إن طلبه المدير)
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { hardNav, loadMe, logout, useMe } from "@/lib/client";
import { ACTION_LABELS, GATED_TOOLS } from "@/lib/roles";
import { fmtTs } from "@/lib/format";

function AccountInner() {
  const me = useMe();
  const force = useSearchParams().get("force") === "1" || Boolean(me?.mustChangePassword);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [next2, setNext2] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== next2) return setMsg({ ok: false, t: "تأكيد كلمة المرور غير مطابق" });
    setBusy(true);
    setMsg(null);
    const r = await fetch("/api/auth/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ current: cur, next }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, t: d.error ?? `HTTP ${r.status}` });
    setCur("");
    setNext("");
    setNext2("");
    setMsg({ ok: true, t: "✓ تم تغيير كلمة المرور وأُنهيت جلساتك على الأجهزة الأخرى" });
    await loadMe(true);
    if (force) setTimeout(() => hardNav("/"), 900);
  };

  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-black text-slate-100">🔑 حسابي</h1>
        <div className="flex gap-2 text-xs">
          {!force && <Link href="/" className="rounded-lg border border-slate-700 px-3 py-1.5 hover:border-cyan-400">← الرئيسية</Link>}
          <button onClick={() => void logout()} className="rounded-lg border border-rose-700/50 px-3 py-1.5 text-rose-300 hover:bg-rose-500/10">⎋ تسجيل الخروج</button>
        </div>
      </div>
      {force && <div className="rounded-xl border border-amber-600/50 bg-amber-500/10 p-3 text-sm text-amber-200">⚠ يجب تعيين كلمة مرور جديدة قبل متابعة استخدام المنصة.</div>}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-sm">
          <h2 className="mb-3 font-bold text-cyan-300">البيانات</h2>
          {me ? (
            <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-xs">
              <dt className="text-slate-500">الاسم</dt>
              <dd>{me.name || "—"}</dd>
              <dt className="text-slate-500">البريد</dt>
              <dd className="mono" dir="ltr">{me.email}</dd>
              <dt className="text-slate-500">الدور</dt>
              <dd className="text-violet-300">{me.roleName}</dd>
              <dt className="text-slate-500">آخر دخول</dt>
              <dd>{me.lastLoginAt ? fmtTs(me.lastLoginAt) : "—"}</dd>
            </dl>
          ) : (
            <div className="text-slate-500">…</div>
          )}
        </section>
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="mb-3 text-sm font-bold text-cyan-300">تغيير كلمة المرور</h2>
          <form onSubmit={change} className="space-y-2 text-xs">
            <input type="password" required autoComplete="current-password" placeholder="كلمة المرور الحالية" value={cur} onChange={(e) => setCur(e.target.value)} dir="ltr" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2" />
            <input type="password" required autoComplete="new-password" placeholder="كلمة المرور الجديدة (8+ حروف وأرقام)" value={next} onChange={(e) => setNext(e.target.value)} dir="ltr" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2" />
            <input type="password" required autoComplete="new-password" placeholder="تأكيد كلمة المرور الجديدة" value={next2} onChange={(e) => setNext2(e.target.value)} dir="ltr" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2" />
            {msg && <div className={`rounded-lg px-3 py-2 ${msg.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-rose-500/10 text-rose-300"}`}>{msg.t}</div>}
            <button disabled={busy} className="w-full rounded-lg bg-cyan-600 py-2 font-bold text-white hover:bg-cyan-500 disabled:opacity-60">{busy ? "…" : "حفظ كلمة المرور"}</button>
          </form>
        </section>
      </div>
      {me && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="mb-2 text-sm font-bold text-cyan-300">صلاحياتي الفعلية ({me.caps.length})</h2>
          <div className="grid gap-1 text-xs sm:grid-cols-2">
            {me.caps.map((c) => (
              <div key={c} className="flex items-center gap-2 rounded-lg bg-slate-950/60 px-2 py-1">
                <span className="text-emerald-400">✓</span>
                <span>{ACTION_LABELS[c]}</span>
                {GATED_TOOLS.includes(c) && <span className={`mr-auto text-[10px] ${me.decide.includes(c) ? "text-emerald-300" : "text-amber-300"}`}>{me.decide.includes(c) ? "قرار مباشر" : "بموافقة"}</span>}
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={null}>
      <AccountInner />
    </Suspense>
  );
}
