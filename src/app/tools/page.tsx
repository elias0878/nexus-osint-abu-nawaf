"use client";
// الأدوات الداخلية — إدارة كاملة: تثبيت فردي · تحديد عدة أدوات وتثبيتها معاً · تثبيت الكل · اختبار · تحقّق
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import RoleBar from "@/components/RoleBar";
import { api, useCan } from "@/lib/client";
import { Card, Modal } from "@/components/ui";

interface ToolRow {
  bin: string;
  name: string;
  catalog: number[];
  accepts: string[];
  install: string;
  installed: boolean;
  path: string | null;
  canInstall: boolean;
  recorded?: { role: string; at: number; version: string } | null;
  live?: string | null;
}
interface Job {
  id: string;
  bin: string;
  name: string;
  kind: "install" | "reinstall" | "test" | "verify";
  state: "running" | "ok" | "fail";
  message: string;
  output: string;
  startedAt: number;
  endedAt?: number;
}
interface BatchResult {
  bin: string;
  ok: boolean;
  message: string;
}

const ACCEPT_AR: Record<string, string> = { username: "اسم مستخدم", email: "بريد", phone: "هاتف", domain: "نطاق", youtube_channel: "قناة يوتيوب", url: "رابط", image: "صورة" };
const KIND_AR: Record<Job["kind"], string> = { install: "تثبيت", reinstall: "إعادة تثبيت", test: "اختبار", verify: "تحقّق" };

export default function ToolsPage() {
  const [tools, setTools] = useState<ToolRow[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [env, setEnv] = useState<{ root?: string; freeMB?: number; python?: boolean; uv?: boolean; venv?: boolean; version?: string; serverless?: boolean } | null>(null);
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [active, setActive] = useState<Job | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<{ running: boolean; done: number; total: number; results: BatchResult[]; cur?: string } | null>(null);
  const canEdit = useCan("edit_settings");

  const load = useCallback(async () => {
    const r = await api<{ tools: ToolRow[]; jobs: Job[]; env?: typeof env }>("/api/tools");
    if (r.ok) {
      setTools(r.data.tools ?? []);
      setJobs(r.data.jobs ?? []);
      if (r.data.env) setEnv(r.data.env);
    } else setMsg(String((r.data as { error?: string })?.error ?? "تعذّر تحميل الأدوات"));
  }, []);
  useEffect(() => {
    const t0 = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 20_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, [load]);

  // متابعة مخرجات المهمة المفردة
  const [watchId, setWatchId] = useState<string>("");
  useEffect(() => {
    if (!watchId) return;
    const t = setInterval(async () => {
      const r = await api<{ job: Job | null }>(`/api/tools?job=${watchId}`);
      if (r.ok && r.data.job) {
        setActive(r.data.job);
        if (r.data.job.state !== "running") {
          setWatchId("");
          void load();
        }
      }
    }, 2500);
    return () => clearInterval(t);
  }, [watchId, load]);

  async function run(t: ToolRow, action: Job["kind"]) {
    setBusy(`${t.bin}:${action}`);
    setMsg("");
    setActive({
      id: "pending",
      bin: t.bin,
      name: t.name,
      kind: action,
      state: "running",
      message: "جارٍ التنفيذ… (أول تثبيت يجهّز البيئة تلقائياً)",
      output: "",
      startedAt: Date.now(),
    });
    const r = await api<{ job: Job; ok?: boolean }>("/api/tools", { body: { bin: t.bin, action } });
    setBusy("");
    if (r.pendingApproval) {
      setActive(null);
      setMsg(`⏳ ${String((r.data as { message?: string }).message ?? "أُرسل الطلب إلى المراجعة")}`);
      return;
    }
    if (!r.ok && !(r.data as { job?: Job })?.job) {
      setActive(null);
      setMsg(String((r.data as { error?: string })?.error ?? "فشل الطلب"));
      return;
    }
    const job = (r.data as { job: Job }).job;
    setActive(job);
    if (job.state === "running") setWatchId(job.id);
    void load();
  }

  /** تثبيت مجموعة/الكل على دفعات (سقف 12 لكل طلب) مع عرض التقدم */
  async function runBulk(bins: string[], action: "install" | "reinstall") {
    if (!bins.length) return;
    setMsg("");
    setBatch({ running: true, done: 0, total: bins.length, results: [] });
    let rest = bins;
    const results: BatchResult[] = [];
    let guard = 0;
    while (rest.length && guard++ < 6) {
      setBatch((b) => b && { ...b, cur: rest[0] });
      const r = await api<{ ok: boolean; results: BatchResult[]; rest?: string[] }>("/api/tools", {
        body: { bins: rest, action },
      });
      if (r.pendingApproval) {
        setMsg("⏳ أُرسل الطلب الكامل إلى المراجعة");
        break;
      }
      if (!r.ok && !(r.data as { results?: BatchResult[] })?.results) {
        setMsg(String((r.data as { error?: string })?.error ?? "فشل طلب الدفعة"));
        break;
      }
      const got = (r.data as { results: BatchResult[] }).results ?? [];
      results.push(...got);
      rest = (r.data as { rest?: string[] }).rest ?? [];
      setBatch({ running: rest.length > 0, done: results.length, total: bins.length, results: [...results], cur: rest[0] });
    }
    setBatch({ running: false, done: results.length, total: bins.length, results });
    void load();
  }

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return tools.filter((t) => !qq || `${t.name} ${t.bin} ${t.accepts.join(" ")} ${t.catalog.join(" ")}`.toLowerCase().includes(qq));
  }, [tools, q]);

  const stats = useMemo(() => {
    const live = tools.filter((t) => t.installed).length;
    const rec = tools.filter((t) => t.recorded).length;
    return { total: tools.length, live, rec, missing: tools.filter((t) => !t.recorded).map((t) => t.bin) };
  }, [tools]);

  const allSel = list.length > 0 && list.every((t) => selected.has(t.bin));
  function toggle(bin: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(bin)) n.delete(bin);
      else n.add(bin);
      return n;
    });
  }

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/" className="text-lg font-black text-cyan-300">
          ◈ NEXUS
        </Link>
        <h1 className="text-base font-bold text-slate-200">🛠 الأدوات الداخلية</h1>
        <span className="text-[11px] text-slate-500">تثبيت · إعادة تثبيت · اختبار · تحقّق — من داخل الموقع</span>
        <div className="mr-auto">
          <RoleBar />
        </div>
      </header>

      <div className="grid gap-2 sm:grid-cols-4">
        {[
          ["أدوات الجسر", stats.total, "text-slate-100"],
          ["تعمل الآن", stats.live, "text-emerald-300"],
          ["مسجّلة (تُستأنف)", stats.rec, "text-amber-300"],
          ["قابلة للتثبيت آلياً", tools.filter((t) => t.canInstall).length, "text-cyan-300"],
        ].map(([l, v, c]) => (
          <div key={String(l)} className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
            <div className="text-[11px] text-slate-500">{l}</div>
            <div className={`mono mt-1 text-xl font-black ${c}`}>{v}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-800 bg-slate-900/30 px-3 py-2 text-[11px] text-slate-400">
        <span>
          البيئة: <b className="text-slate-200">{env ? (env.serverless ? "Vercel serverless" : "خادم Node") : "…"}</b>
        </span>
        <span>
          Python <b className={env?.python ? "text-emerald-300" : "text-slate-500"}>{env?.python ? "✓" : "—"}</b>
        </span>
        <span>
          uv <b className={env?.uv ? "text-emerald-300" : "text-slate-500"}>{env?.uv ? "✓" : "—"}</b>
        </span>
        <span>
          venv <b className={env?.venv ? "text-emerald-300" : "text-slate-500"}>{env?.venv ? "✓" : "—"}</b>
        </span>
        <span>
          المساحة الحرة <b className={(env?.freeMB ?? 0) > 120 ? "text-emerald-300" : "text-amber-300"}>{(env?.freeMB ?? -1) >= 0 ? `${env?.freeMB}MB` : "غير معروفة"}</b>
        </span>
        <button
          onClick={async () => {
            setMsg("⏳ تهيئة البيئة…");
            const r = await api<{ prewarm: { ms: number } }>("/api/tools?prewarm=1");
            setMsg(r.ok ? `✓ البيئة جاهزة (${Math.round((r.data.prewarm?.ms ?? 0) / 1000)}ث)` : "تعذّرت التهيئة");
            void load();
          }}
          className="mr-auto rounded border border-slate-700 px-2 py-0.5 hover:border-cyan-400"
        >
          ⚡ تهيئة سريعة
        </button>
      </div>

      {msg && <div className="rounded-lg border border-amber-700/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{msg}</div>}

      {batch && (
        <div className={`rounded-xl border p-3 ${batch.running ? "border-cyan-700/60 bg-cyan-500/5" : batch.results.every((r) => r.ok) ? "border-emerald-700/60 bg-emerald-500/5" : "border-amber-700/60 bg-amber-500/5"}`}>
          <div className="mb-1 flex items-center gap-2 text-xs">
            <b className="text-slate-200">{batch.running ? "⏳ تثبيت دفعة…" : "✓ انتهت الدفعة"}</b>
            <span className="mono text-slate-400">
              {batch.done}/{batch.total}
            </span>
            {batch.cur && batch.running && <span className="text-cyan-300">→ {batch.cur}</span>}
            <button onClick={() => setBatch(null)} className="mr-auto text-slate-500 hover:text-slate-200">✕</button>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded bg-slate-800">
            <div className="h-full bg-cyan-400 transition-all" style={{ width: `${batch.total ? (batch.done / batch.total) * 100 : 0}%` }} />
          </div>
          <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
            {batch.results.map((r) => (
              <span key={r.bin} title={r.message} className={`mono rounded px-1 py-0.5 ${r.ok ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                {r.ok ? "✓" : "✕"} {r.bin}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 اسم الأداة أو نوع الكيان…" className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5" />
        <span className="text-slate-500">
          {list.length} / {tools.length}
        </span>
        <button onClick={() => void load()} className="rounded-lg border border-slate-700 px-2.5 py-1.5 hover:border-cyan-400">↻ تحديث</button>
        <div className="mr-auto flex flex-wrap gap-1.5">
          <button
            onClick={() => void runBulk(stats.missing, "install")}
            disabled={!canEdit || !stats.missing.length || !!batch?.running}
            title="يثبّت كل الأدوات غير المسجّلة"
            className="rounded-lg border border-emerald-600/60 bg-emerald-500/10 px-2.5 py-1.5 font-bold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
          >
            ⬇ تثبيت الناقص ({stats.missing.length})
          </button>
          <button
            onClick={() => void runBulk(tools.filter((t) => t.canInstall).map((t) => t.bin), "install")}
            disabled={!canEdit || !!batch?.running}
            className="rounded-lg border border-cyan-600/60 bg-cyan-500/10 px-2.5 py-1.5 font-bold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
          >
            ⬇⬇ تثبيت الكل
          </button>
          <button
            onClick={() => void runBulk([...selected], "install")}
            disabled={!canEdit || !selected.size || !!batch?.running}
            className="rounded-lg border border-slate-600 px-2.5 py-1.5 text-slate-200 hover:border-cyan-400 disabled:opacity-40"
          >
            ⬇ تثبيت المحدد ({selected.size})
          </button>
          <button
            onClick={() => void runBulk([...selected], "reinstall")}
            disabled={!canEdit || !selected.size || !!batch?.running}
            className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:border-amber-400 disabled:opacity-40"
          >
            ↻ إعادة تثبيت المحدد
          </button>
        </div>
      </div>

      <Card title={`🧰 الأدوات (${list.length})`}>
        <div className="overflow-auto">
          <table className="w-full text-right text-[11px]">
            <thead className="text-slate-500">
              <tr className="border-b border-slate-800">
                <th className="w-6 p-1.5">
                  <input
                    type="checkbox"
                    checked={allSel}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setSelected((prev) => {
                        const n = new Set(prev);
                        for (const t of list) {
                          if (on) n.add(t.bin);
                          else n.delete(t.bin);
                        }
                        return n;
                      });
                    }}
                    className="accent-cyan-500"
                  />
                </th>
                <th className="p-1.5">الأداة</th>
                <th className="p-1.5">تقبل</th>
                <th className="p-1.5">الحالة</th>
                <th className="p-1.5">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.bin} className={`border-b border-slate-800/60 align-top ${selected.has(t.bin) ? "bg-cyan-500/5" : ""}`}>
                  <td className="p-1.5">
                    <input type="checkbox" checked={selected.has(t.bin)} onChange={() => toggle(t.bin)} className="accent-cyan-500" />
                  </td>
                  <td className="p-1.5">
                    <div className="font-bold text-slate-200">{t.name}</div>
                    <div className="mono text-[10px] text-slate-500" dir="ltr">{t.bin}</div>
                  </td>
                  <td className="p-1.5 text-slate-400">{t.accepts.map((a) => ACCEPT_AR[a] ?? a).join(" · ")}</td>
                  <td className="p-1.5">
                    {t.installed ? (
                      <span className="text-emerald-300" title={t.path ?? ""}>● تعمل</span>
                    ) : t.recorded ? (
                      <span className="text-amber-300" title={`آخر تثبيت: ${new Date(t.recorded.at).toLocaleString("ar")}`}>◐ مسجّلة — تُستأنف عند الاستخدام</span>
                    ) : (
                      <span className="text-slate-500">○ غير مثبّتة</span>
                    )}
                    {t.recorded?.version && <div className="mono text-[9px] text-slate-600" dir="ltr">{t.recorded.version.slice(0, 28)}</div>}
                  </td>
                  <td className="p-1.5">
                    <div className="flex flex-wrap gap-1">
                      <button
                        onClick={() => void run(t, t.recorded ? "reinstall" : "install")}
                        disabled={!!busy || !!batch?.running || !canEdit}
                        title={canEdit ? (t.recorded ? "إعادة تثبيت" : "تثبيت") : "يتطلب صلاحية تعديل الإعدادات"}
                        className="rounded border border-cyan-700/60 px-2 py-0.5 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-40"
                      >
                        {t.recorded ? "↻ إعادة تثبيت" : "⬇ تثبيت"}
                      </button>
                      <button onClick={() => void run(t, "test")} disabled={!!busy || !t.installed} title="اختبار تشغيلي" className="rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:border-cyan-500 disabled:opacity-40">
                        ⚡ اختبار
                      </button>
                      <button onClick={() => void run(t, "verify")} disabled={!!busy || !t.installed} title="تحقق شامل" className="rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:border-emerald-500 disabled:opacity-40">
                        ✓ تحقّق
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={`📋 سجل المهام (${jobs.length})`}>
        {!jobs.length ? (
          <div className="py-6 text-center text-xs text-slate-500">لا مهام بعد.</div>
        ) : (
          <div className="space-y-1">
            {jobs.map((j) => (
              <button key={j.id} onClick={() => setActive(j)} className={`flex w-full flex-wrap items-center gap-2 rounded border px-2 py-1 text-right text-[11px] ${j.state === "ok" ? "border-emerald-800/60" : j.state === "fail" ? "border-rose-800/60" : "border-slate-700"} bg-slate-950/40 hover:border-cyan-600`}>
                <span className={j.state === "ok" ? "text-emerald-300" : j.state === "fail" ? "text-rose-300" : "text-amber-300"}>{j.state === "ok" ? "✓" : j.state === "fail" ? "✕" : "⏳"}</span>
                <b className="text-slate-200">{j.name}</b>
                <span className="rounded bg-slate-800 px-1 text-[10px] text-slate-400">{KIND_AR[j.kind]}</span>
                <span className="truncate text-slate-400">{j.message}</span>
                <span className="mono mr-auto text-[10px] text-slate-600">{new Date(j.startedAt).toLocaleTimeString("ar")}</span>
              </button>
            ))}
          </div>
        )}
      </Card>

      {active && (
        <Modal wide onClose={() => setActive(null)}>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="text-sm font-bold text-cyan-300">
              🧪 {KIND_AR[active.kind]} — {active.name}
            </h3>
            <span className={`rounded px-2 py-0.5 text-[10px] ${active.state === "ok" ? "bg-emerald-500/15 text-emerald-300" : active.state === "fail" ? "bg-rose-500/15 text-rose-300" : "bg-amber-500/15 text-amber-300"}`}>
              {active.state === "ok" ? "نجحت" : active.state === "fail" ? "فشلت" : "قيد التنفيذ…"}
            </span>
            <button onClick={() => setActive(null)} className="mr-auto text-slate-500 hover:text-slate-200">✕</button>
          </div>
          <div className="mb-2 text-xs text-slate-300">{active.message}</div>
          <pre className="mono max-h-80 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 text-[10px] text-slate-300" dir="ltr">
            {active.output || "…"}
          </pre>
        </Modal>
      )}
    </main>
  );
}
