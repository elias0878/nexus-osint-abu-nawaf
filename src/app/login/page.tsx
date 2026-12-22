"use client";
// صفحة الدخول — لا تسجيل ذاتي: الحسابات يُنشئها المالك أو من يملك صلاحية «إدارة المستخدمين»
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { hardNav } from "@/lib/client";

function LoginForm() {
  const sp = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, remember }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error ?? `HTTP ${r.status}`);
        return;
      }
      const next = sp.get("next");
      hardNav(d.mustChangePassword ? "/account?force=1" : next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch {
      setErr("تعذّر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-xs text-slate-400">
        البريد الإلكتروني
        <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-cyan-500" placeholder="name@example.com" />
      </label>
      <label className="block text-xs text-slate-400">
        كلمة المرور
        <div className="relative mt-1">
          <input type={show ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-cyan-500" />
          <button type="button" onClick={() => setShow((v) => !v)} className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 hover:text-cyan-300">
            {show ? "إخفاء" : "إظهار"}
          </button>
        </div>
      </label>
      <label className="flex items-center gap-2 text-xs text-slate-400">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-cyan-500" /> تذكّرني على هذا الجهاز (30 يوماً)
      </label>
      {err && <div className="rounded-lg border border-rose-700/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{err}</div>}
      <button disabled={busy} className="w-full rounded-lg bg-gradient-to-l from-cyan-600 to-violet-600 py-2.5 text-sm font-bold text-white shadow-lg shadow-cyan-900/30 hover:brightness-110 disabled:opacity-60">
        {busy ? "جارٍ التحقق…" : "تسجيل الدخول"}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-[radial-gradient(ellipse_at_top,rgba(8,145,178,0.18),transparent_60%),radial-gradient(ellipse_at_bottom,rgba(124,58,237,0.15),transparent_60%)] px-4">
      <div className="w-full max-w-md">
        <div className="mb-5 flex items-center justify-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/abunawaf-logo.png" alt="فريق ابونواف" className="h-16 w-16 rounded-xl bg-white object-contain p-1 ring-1 ring-slate-700" />
          <span className="h-10 w-px bg-slate-700" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/nexus-logo.svg" alt="NEXUS OSINT" className="h-16 w-16" />
        </div>
        <div className="nexus-glass rounded-2xl p-6 sm:p-7">
          <div className="mb-2 flex items-center justify-center gap-2">
            <h1 className="text-center text-2xl font-black tracking-tight text-slate-100">
              <span className="bg-gradient-to-l from-cyan-300 to-violet-400 bg-clip-text text-transparent">NEXUS</span> OSINT
            </h1>
            <span className="mono rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold text-cyan-300">v3</span>
          </div>
          <p className="mt-1 text-center text-xs text-slate-400">فريق ابونواف — قسم الاستخبارات مفتوحة المصدر OSINT</p>
          <p className="mb-5 text-center text-[11px] text-cyan-400/80" dir="ltr">ant.gav.ac</p>
          <Suspense fallback={null}>
            <LoginForm />
          </Suspense>
          <p className="mt-4 text-center text-[11px] text-slate-500">الدخول للمصرّح لهم فقط. لا يوجد تسجيل ذاتي — تُنشأ الحسابات من مدير النظام.</p>
        </div>
      </div>
    </main>
  );
}
