"use client";
// P-11/P-17/P-27: لوحة الأداء العامة + مؤشرات القيادة — مصدر أرقام واحد (/api/metrics)
import Link from "next/link";
import { useEffect, useState } from "react";
import RoleBar from "@/components/RoleBar";
import { Card, Sparkline, StatusBadge, fmtNum } from "@/components/ui";
import { fmtDuration, fmtTs } from "@/lib/format";
import type { ModuleHealth } from "@/lib/metrics";
import { RETENTION, type Retention } from "@/lib/roles";

interface Metrics {
  generated_at: string;
  investigations: Record<string, number>;
  retention: Record<string, number>;
  active_now: { investigationId: number; type: string; value: string }[];
  approvals_pending: number;
  approvals_overdue: number;
  totals: { entities: number; confirmed: number; media: number };
  modules_24h: ModuleHealth[];
  slowest5: ModuleHealth[];
  failing: ModuleHealth[];
  kpis: { runs_24h: number; module_success_rate_24h: number; errors_24h: { transient: number; final: number; policy: number }; retries_24h: number };
  leadership: { finished: number; avg_total_ms: number; max_total_ms: number; top_sources: { module: string; entities: number }[]; quality: { high: number; medium: number; low: number; label: string } };
}

const HS: Record<string, string> = { productive: "text-emerald-300", empty: "text-slate-300", blocked: "text-violet-300", unavailable: "text-amber-300", failed: "text-rose-300", degraded: "text-amber-300", idle: "text-slate-500" };
const HL: Record<string, string> = { productive: "منتجة", empty: "فارغة", blocked: "محجوبة", unavailable: "غير متاحة", failed: "فاشلة", degraded: "متراجعة", idle: "خاملة" };

function Big({ label, value, tone = "text-slate-100", hint }: { label: string; value: React.ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`mono mt-1 text-2xl font-black ${tone}`}>{value}</div>
    </div>
  );
}

export default function Dashboard() {
  const [m, setM] = useState<Metrics | null>(null);
  const [err, setErr] = useState("");
  const [sort, setSort] = useState<"runs" | "avgMs" | "errors" | "successRate">("runs");
  useEffect(() => {
    const f = () =>
      fetch("/api/metrics", { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          setM(d);
          setErr("");
        })
        .catch(() => setErr("تعذّر تحميل المقاييس"));
    f();
    const t = setInterval(f, 5000);
    return () => clearInterval(t);
  }, []);

  const mods = m ? [...m.modules_24h].sort((a, b) => (sort === "successRate" ? a.successRate - b.successRate : (b[sort] as number) - (a[sort] as number))) : [];
  const q = m?.leadership.quality;
  const qT = q ? q.high + q.medium + q.low : 0;

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/" className="text-lg font-black text-cyan-300">
          ◈ NEXUS
        </Link>
        <h1 className="text-base font-bold text-slate-200">📊 لوحة الأداء ومؤشرات القيادة</h1>
        <span className="text-[11px] text-slate-500">تحديث كل 5 ث · {m ? fmtTs(m.generated_at) : "…"}</span>
        <div className="mr-auto">
          <RoleBar />
        </div>
      </header>
      {err && <div className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{err}</div>}
      {!m ? (
        <div className="py-20 text-center text-slate-500">جارٍ التحميل…</div>
      ) : (
        <>
          {/* P-27 مؤشرات القيادة */}
          <Card title="🎖 ملخص القيادة (KPIs)" hint="زمن كلي · نسبة نجاح الوحدات · أعلى 3 مصادر · الجودة">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <Big label="متوسط الزمن الكلي للتحقيق" value={m.leadership.avg_total_ms ? fmtDuration(m.leadership.avg_total_ms) : "—"} hint={`الأطول ${fmtDuration(m.leadership.max_total_ms)} · ${m.leadership.finished} تحقيقاً مكتملاً`} />
              <Big label="تشغيلات منتجة (24س)" value={`${m.kpis.module_success_rate_24h}%`} tone={m.kpis.module_success_rate_24h >= 80 ? "text-emerald-300" : m.kpis.module_success_rate_24h >= 50 ? "text-amber-300" : "text-rose-300"} hint={`${m.kpis.runs_24h} تشغيل — لا تُحتسب الفارغة/المحجوبة/غير المتاحة منتجة`} />
              <Big label="الجودة العامة" value={q?.label ?? "—"} tone={q?.label === "عالية" ? "text-emerald-300" : q?.label === "متوسطة" ? "text-amber-300" : "text-rose-300"} />
              <Big label="كيانات مؤكّدة / إجمالي" value={`${fmtNum(m.totals?.confirmed)} / ${fmtNum(m.totals?.entities)}`} />
              <Big label="طلبات موافقة معلّقة" value={m.approvals_pending} tone={m.approvals_overdue ? "text-rose-300" : m.approvals_pending ? "text-amber-300" : "text-slate-100"} hint={m.approvals_overdue ? `${m.approvals_overdue} تجاوزت SLA الساعة` : ""} />
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div>
                <div className="mb-1 text-xs font-bold text-slate-300">🏅 أعلى 3 مصادر نتائج</div>
                {m.leadership.top_sources.length ? (
                  m.leadership.top_sources.map((s, i) => (
                    <div key={s.module} className="flex items-center gap-2 py-0.5 text-xs">
                      <span className="w-4 text-slate-500">{i + 1}</span>
                      <span className="mono flex-1 text-cyan-300">{s.module}</span>
                      <span className="mono text-slate-300">{s.entities}</span>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-slate-600">لا بيانات بعد</div>
                )}
              </div>
              <div>
                <div className="mb-1 text-xs font-bold text-slate-300">⚖ توزيع الجودة (صلة الكيانات المكتشفة)</div>
                {qT ? (
                  <>
                    <div className="flex h-4 overflow-hidden rounded">
                      <div className="bg-emerald-500" style={{ width: `${(q!.high / qT) * 100}%` }} title={`عالية ${q!.high}`} />
                      <div className="bg-amber-500" style={{ width: `${(q!.medium / qT) * 100}%` }} title={`متوسطة ${q!.medium}`} />
                      <div className="bg-slate-600" style={{ width: `${(q!.low / qT) * 100}%` }} title={`ضعيفة ${q!.low}`} />
                    </div>
                    <div className="mt-1 flex gap-3 text-[11px] text-slate-400">
                      <span className="text-emerald-300">عالية {q!.high}</span>
                      <span className="text-amber-300">متوسطة {q!.medium}</span>
                      <span>ضعيفة {q!.low}</span>
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-slate-600">لا بيانات بعد</div>
                )}
              </div>
            </div>
          </Card>

          <div className="grid gap-3 lg:grid-cols-3">
            <Card title="🗂 التحقيقات حسب الحالة">
              <div className="flex flex-wrap gap-2">
                {Object.entries(m.investigations).map(([s, c]) => (
                  <span key={s} className="flex items-center gap-1 text-xs">
                    <StatusBadge s={s} size="sm" /> <b className="mono">{c}</b>
                  </span>
                ))}
                {!Object.keys(m.investigations).length && <span className="text-xs text-slate-600">لا تحقيقات</span>}
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {Object.entries(m.retention).map(([r, c]) => {
                  const R = RETENTION[r as Retention];
                  return R ? (
                    <span key={r} className={`rounded px-1.5 py-0.5 ring-1 ${R.style}`}>
                      {R.icon} {R.label} {c}
                    </span>
                  ) : null;
                })}
              </div>
            </Card>
            <Card title={`⚡ وحدات نشطة الآن (${m.active_now.length})`}>
              <div className="max-h-40 space-y-0.5 overflow-auto text-[11px]">
                {m.active_now.length ? (
                  m.active_now.map((a, i) => (
                    <Link key={i} href={`/inv/${a.investigationId}`} className="flex gap-2 hover:text-cyan-300">
                      <span className="mono text-slate-600">#{a.investigationId}</span>
                      <span className="text-slate-500">{a.type}</span>
                      <span className="mono truncate" dir="ltr">
                        {a.value}
                      </span>
                    </Link>
                  ))
                ) : (
                  <span className="text-slate-600">لا شيء قيد التشغيل</span>
                )}
              </div>
            </Card>
            <Card title="🧯 الأخطاء (24س)" hint="مؤقت يُعاد تلقائياً · نهائي يحتاج إقراراً · سياسة استبعاد مُعلن">
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                <div>
                  <div className="mono text-lg font-bold text-amber-300">{m.kpis.errors_24h.transient}</div>مؤقت
                </div>
                <div>
                  <div className="mono text-lg font-bold text-rose-300">{m.kpis.errors_24h.final}</div>نهائي
                </div>
                <div>
                  <div className="mono text-lg font-bold text-violet-300">{m.kpis.errors_24h.policy}</div>سياسة
                </div>
                <div>
                  <div className="mono text-lg font-bold text-sky-300">{m.kpis.retries_24h}</div>إعادات
                </div>
              </div>
              {m.failing.length > 0 && <div className="mt-2 text-[11px] text-amber-300">⛔ محجوبة/غير متاحة/فاشلة: {m.failing.map((f) => f.module).join("، ")}</div>}
            </Card>
          </div>

          <Card title="🐢 الأبطأ 5 (متوسط الزمن)">
            <div className="grid gap-2 md:grid-cols-5">
              {m.slowest5.map((h) => (
                <div key={h.module} className="rounded-lg border border-slate-800 p-2 text-xs">
                  <div className="mono truncate text-cyan-300">{h.module}</div>
                  <div className="mono text-slate-300">
                    {fmtDuration(h.avgMs)} <span className="text-slate-600">· أقصى {fmtDuration(h.maxMs)}</span>
                  </div>
                </div>
              ))}
              {!m.slowest5.length && <div className="text-xs text-slate-600">لا تشغيلات في آخر 24 ساعة</div>}
            </div>
          </Card>

          <Card title={`🩺 صحة الوحدات — آخر 24 ساعة (${m.modules_24h.length})`}>
            <div className="mb-2 flex gap-1 text-[11px]">
              ترتيب:
              {(
                [
                  ["runs", "التشغيلات"],
                  ["avgMs", "الزمن"],
                  ["errors", "الأخطاء"],
                  ["successRate", "الأقل إنتاجاً"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} onClick={() => setSort(k)} className={`rounded px-2 ${sort === k ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400"}`}>
                  {l}
                </button>
              ))}
              <a href="/api/metrics?format=prom" target="_blank" rel="noreferrer" className="mr-auto text-slate-500 hover:text-cyan-300">
                Prometheus ↗
              </a>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="text-slate-500">
                  <tr className="border-b border-slate-800">
                    <th className="p-1.5">الوحدة</th>
                    <th className="p-1.5">الحالة</th>
                    <th className="p-1.5">تشغيل</th>
                    <th className="p-1.5" title="منتج / فارغ / محجوب / غير متاح / فاشل">مخرجات م/ف/ح/غ/ف</th>
                    <th className="p-1.5">مؤقت/نهائي/سياسة</th>
                    <th className="p-1.5">إعادات</th>
                    <th className="p-1.5">متوسط</th>
                    <th className="p-1.5">أقصى</th>
                    <th className="p-1.5">المسار</th>
                  </tr>
                </thead>
                <tbody>
                  {mods.map((h) => (
                    <tr key={h.module} className="border-b border-slate-800/50">
                      <td className="mono p-1.5 text-cyan-300">{h.module}</td>
                      <td className={`p-1.5 ${HS[h.status]}`}>{HL[h.status]}</td>
                      <td className="mono p-1.5">{h.runs}</td>
                      <td className="mono p-1.5" title={`منتجة ${h.productive} (${h.successRate}%) · فارغة ${h.empty} · محجوبة ${h.blocked} · غير متاحة ${h.unavailable} · فاشلة ${h.failed}`}>
                        <span className="text-emerald-300">{h.productive}</span>/<span className="text-slate-300">{h.empty}</span>/<span className="text-violet-300">{h.blocked}</span>/<span className="text-amber-300">{h.unavailable}</span>/<span className="text-rose-300">{h.failed}</span>
                      </td>
                      <td className="mono p-1.5">
                        <span className="text-amber-300">{h.transient}</span>/<span className="text-rose-300">{h.final}</span>/<span className="text-violet-300">{h.policy}</span>
                      </td>
                      <td className="mono p-1.5">{h.retries}</td>
                      <td className="mono p-1.5">{fmtDuration(h.avgMs)}</td>
                      <td className="mono p-1.5">{fmtDuration(h.maxMs)}</td>
                      <td className="p-1.5">
                        <Sparkline values={h.spark} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!mods.length && <div className="py-6 text-center text-xs text-slate-600">لا تشغيلات في آخر 24 ساعة</div>}
            </div>
          </Card>
        </>
      )}
    </main>
  );
}
