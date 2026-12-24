"use client";
// لوحات صفحة التحقيق الجديدة: P-01/P-03 التقدّم والعمق · P-06 بطاقات الأخطاء · P-09 لقطة الإعدادات · P-11 أداء الوحدات
// P-21 اليتامى · P-23/P-05 السجل المفلتر والأرشيف · P-24 معاينة الإضافة · P-26 الخط الزمني · P-27 KPIs · P-28 PIR
import { useEffect, useMemo, useState } from "react";
import { TYPE_COLORS, TYPE_ICONS, TYPE_LABELS } from "@/lib/detect";
import { api } from "@/lib/client";
import {
  ERROR_DECISION_TREE,
  ERROR_KIND_LABELS,
  ERROR_KIND_STYLES,
  classifyError,
  fingerprint,
  flatDiff,
  fmtClock,
  fmtDuration,
  fmtTs,
  type ErrorKind,
  type ProgressInfo,
} from "@/lib/format";
import type { Kpis, ModuleHealth } from "@/lib/metrics";
import { HELP } from "@/lib/roles";
import type { EntityDTO, InvestigationDTO, LogDTO, ResultSummaryDTO, TimelineEvent } from "@/lib/types";
import { Card, CopyButton, Help, JsonBlock, Modal, Sparkline } from "./ui";

/* ----------------------------- P-03 + P-01 ----------------------------- */

export function ProgressStrip({ p, depth, live, focus }: { p?: ProgressInfo; depth?: { configured: number; reached: number; remaining: number }; live: boolean; focus: string }) {
  if (!p) return null;
  const trend = p.trend === "growing" ? { t: "الطابور ينمو أسرع من الاستهلاك", c: "text-amber-300", i: "📈" } : p.trend === "shrinking" ? { t: "الطابور يتقلّص", c: "text-emerald-300", i: "📉" } : { t: "مستقر", c: "text-slate-400", i: "➖" };
  return (
    <div className="mt-2 rounded-lg border border-slate-800 bg-slate-900/40 px-2.5 py-1.5 text-[10px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-[180px] flex-1 items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
            <div className={`h-full ${live ? "bg-gradient-to-l from-cyan-400 to-violet-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, p.pct)}%` }} />
          </div>
          <b className="mono text-slate-200">{p.pct}%</b>
        </div>
        <span className="text-slate-400" title="منجز / (منجز + متبقٍ + جارٍ)">
          منجز <b className="mono text-slate-200">{p.done}</b> · متبقٍ <b className="mono text-cyan-300">{p.remaining}</b> · جارٍ <b className="mono">{p.running}</b>
        </span>
        {live && <span className="text-slate-400">ETA <b className="mono text-slate-200">{p.etaMs == null ? "يُقدَّر…" : fmtDuration(p.etaMs)}</b></span>}
        {live && (
          <span className={trend.c} title="معدل التوليد مقابل الاستهلاك (كيان/دقيقة، آخر 3 دقائق)">
            {trend.i} توليد {p.genRate}/د مقابل استهلاك {p.consRate}/د — {trend.t}
          </span>
        )}
        {depth && (
          <span className="text-slate-400" title={HELP.maxDepth}>
            العمق الفعلي <b className="mono text-slate-200">{depth.reached}</b>/{depth.configured} · متبقٍ <b className="mono">{depth.remaining}</b>
          </span>
        )}
        <span className="text-slate-500" title={HELP.focus}>تركيز {focus}</span>
      </div>
    </div>
  );
}

/* ----------------------------- P-27 ----------------------------- */

export function KpiPanel({ k }: { k?: Kpis }) {
  if (!k) return null;
  const qc = k.quality.label === "عالية" ? "text-emerald-300" : k.quality.label === "متوسطة" ? "text-amber-300" : "text-rose-300";
  return (
    <Card title={<>🎖 مؤشرات القيادة (KPIs) <Help text="ملخص للقيادة: الزمن الكلي، نسبة نجاح الوحدات، أعلى 3 مصادر، والجودة." /></>}>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <Kpi label="الزمن الكلي" v={fmtDuration(k.totalMs)} />
        <Kpi label="تشغيلات منتجة" v={`${k.moduleSuccessRate}%`} c={k.moduleSuccessRate >= 80 ? "text-emerald-300" : k.moduleSuccessRate >= 50 ? "text-amber-300" : "text-rose-300"} />
        <Kpi label="الجودة" v={k.quality.label} c={qc} sub={`ع${k.quality.high} · م${k.quality.medium} · ض${k.quality.low}`} />
        <Kpi label="نسبة المؤكّد" v={`${k.confirmedRatio}%`} />
        <Kpi label="الأخطاء" v={`${k.errorsByKind.transient + k.errorsByKind.final + k.errorsByKind.policy}`} sub={`مؤقت ${k.errorsByKind.transient} · نهائي ${k.errorsByKind.final} · سياسة ${k.errorsByKind.policy}`} />
      </div>
      <div className="text-[11px] text-slate-400">
        أعلى 3 مصادر نتائج:{" "}
        {k.topSources.length ? k.topSources.map((s) => <span key={s.module} className="mono ml-2 rounded bg-slate-800 px-1.5 text-cyan-300">{s.module} · {s.entities}</span>) : "—"}
      </div>
    </Card>
  );
}

function Kpi({ label, v, c = "text-slate-100", sub }: { label: string; v: string; c?: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-2 text-center">
      <div className={`mono text-base font-black ${c}`}>{v}</div>
      <div className="text-[10px] text-slate-500">{label}</div>
      {sub && <div className="text-[9px] text-slate-600">{sub}</div>}
    </div>
  );
}

/* ----------------------------- P-11 + P-06 ----------------------------- */

const HEALTH_STATUS_STYLE: Record<string, string> = {
  productive: "text-emerald-300 ring-emerald-600/30",
  empty: "text-slate-300 ring-slate-600/30",
  blocked: "text-violet-300 ring-violet-600/30",
  unavailable: "text-amber-300 ring-amber-600/30",
  failed: "text-rose-300 ring-rose-600/30",
  degraded: "text-amber-300 ring-amber-600/30",
  idle: "text-slate-500 ring-slate-700/30",
};
const HEALTH_STATUS_LABEL: Record<string, string> = {
  productive: "منتجة",
  empty: "فارغة",
  blocked: "محجوبة",
  unavailable: "غير متاحة",
  failed: "فاشلة",
  degraded: "متراجعة",
  idle: "خاملة",
};

export function HealthPanel({
  modules,
  results,
  entities,
  onRetry,
  onRerunModule,
}: {
  modules: ModuleHealth[];
  results: ResultSummaryDTO[];
  entities: Map<number, EntityDTO>;
  onRetry: (kind: "transient" | "all") => void;
  onRerunModule: (module: string, entityIds: number[]) => void;
}) {
  const [kindF, setKindF] = useState<"all" | ErrorKind>("all");
  const [modF, setModF] = useState("all");
  const errs = results.filter((r) => !r.ok);
  const errsF = errs.filter((r) => (kindF === "all" || (r.error ? classifyError(r.error).kind : r.errorKind) === kindF) && (modF === "all" || r.module === modF));
  const slowest = [...modules].sort((a, b) => b.avgMs - a.avgMs).slice(0, 5);
  const counts = { transient: 0, final: 0, policy: 0 } as Record<ErrorKind, number>;
  for (const r of errs) counts[r.error ? classifyError(r.error).kind : ((r.errorKind as ErrorKind) ?? "final")]++;
  return (
    <div className="space-y-3">
      <Card title={<>🩺 أداء الوحدات <Help text="جدول صحة كل وحدة: الحالة، متوسط الزمن، النجاح والأخطاء، خط الأزمنة، وإعادة تشغيل وحدة مفردة على الكيانات التي فشلت فيها." /></>}>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span className="text-slate-400">الأبطأ 5:</span>
          {slowest.map((m) => (
            <span key={m.module} className="mono rounded bg-slate-800 px-1.5 text-amber-300">{m.module} {fmtDuration(m.avgMs)}</span>
          ))}
          <span className="mr-auto text-slate-500">نشطة: {modules.filter((m) => m.status !== "idle").length} · تحتاج انتباهاً: {modules.filter((m) => ["blocked", "unavailable", "failed", "degraded"].includes(m.status)).length}</span>
        </div>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[720px] text-[11px]">
            <thead className="text-slate-500">
              <tr>
                <th className="p-1 text-right">الوحدة</th>
                <th className="p-1">الحالة</th>
                <th className="p-1">تشغيل</th>
                <th className="p-1" title="منتج / فارغ / محجوب / غير متاح / فاشل">مخرجات م/ف/ح/غ/ف</th>
                <th className="p-1">أخطاء (م/ن/س)</th>
                <th className="p-1">إعادات</th>
                <th className="p-1">متوسط</th>
                <th className="p-1">أقصى</th>
                <th className="p-1">الأزمنة</th>
                <th className="p-1" />
              </tr>
            </thead>
            <tbody>
              {modules.map((m) => {
                const failedIds = Array.from(new Set(errs.filter((r) => r.module === m.module).map((r) => r.entityId)));
                return (
                  <tr key={m.module} className="border-t border-slate-900">
                    <td className="mono p-1 text-slate-200">{m.module}</td>
                    <td className="p-1 text-center">
                      <span className={`rounded px-1.5 text-[10px] ring-1 ${HEALTH_STATUS_STYLE[m.status] ?? HEALTH_STATUS_STYLE.idle}`}>
                        {HEALTH_STATUS_LABEL[m.status] ?? m.status}
                      </span>
                    </td>
                    <td className="mono p-1 text-center">{m.runs}</td>
                    <td className="mono p-1 text-center" title={`منتجة ${m.productive} (${m.successRate}%) · فارغة ${m.empty} · محجوبة ${m.blocked} · غير متاحة ${m.unavailable} · فاشلة ${m.failed}`}>
                      <span className="text-emerald-300">{m.productive}</span>/<span className="text-slate-300">{m.empty}</span>/<span className="text-violet-300">{m.blocked}</span>/<span className="text-amber-300">{m.unavailable}</span>/<span className="text-rose-300">{m.failed}</span>
                    </td>
                    <td className="mono p-1 text-center">
                      {m.errors ? (
                        <>
                          <span className="text-amber-300">{m.transient}</span>/<span className="text-rose-300">{m.final}</span>/<span className="text-violet-300">{m.policy}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="mono p-1 text-center">{m.retries || "—"}</td>
                    <td className="mono p-1 text-center">{fmtDuration(m.avgMs)}</td>
                    <td className="mono p-1 text-center">{fmtDuration(m.maxMs)}</td>
                    <td className="p-1 text-center">
                      <Sparkline values={m.spark} />
                    </td>
                    <td className="p-1 text-center">
                      {failedIds.length > 0 && (
                        <button onClick={() => onRerunModule(m.module, failedIds)} className="rounded border border-slate-700 px-1.5 text-[10px] hover:border-cyan-500" title="إعادة تشغيل هذه الوحدة على الكيانات التي فشلت فيها">
                          ↻ {failedIds.length}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!modules.length && (
                <tr>
                  <td colSpan={10} className="p-4 text-center text-slate-600">لا تشغيلات بعد</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={<>🧯 بطاقات الأخطاء الموحّدة ({errs.length}) <Help text={HELP.errors} /></>}>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {(["transient", "final", "policy"] as ErrorKind[]).map((k) => (
            <button key={k} onClick={() => setKindF(kindF === k ? "all" : k)} className={`rounded px-2 py-0.5 ring-1 ${ERROR_KIND_STYLES[k]} ${kindF === k ? "font-bold" : "opacity-70"}`}>
              {ERROR_KIND_LABELS[k]} {counts[k]}
            </button>
          ))}
          <select value={modF} onChange={(e) => setModF(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5">
            <option value="all">كل الوحدات</option>
            {Array.from(new Set(errs.map((r) => r.module))).map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <button onClick={() => onRetry("transient")} disabled={!counts.transient} className="mr-auto rounded-lg border border-amber-600/60 bg-amber-500/10 px-2 py-1 text-amber-300 disabled:opacity-30">
            ↻ إعادة المؤقتات فقط ({counts.transient})
          </button>
          <button onClick={() => onRetry("all")} disabled={!counts.final} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-300 disabled:opacity-30" title="يتطلب صلاحية T2 (إعادة الأخطاء النهائية)">
            ↻ إعادة النهائية (T2)
          </button>
        </div>
        <details className="rounded-lg border border-slate-800 bg-slate-950/40 p-2 text-[11px]">
          <summary className="cursor-pointer text-slate-300">🌳 شجرة القرار (قرار ثنائي لكل عقدة)</summary>
          <ol className="mt-1 list-decimal space-y-1 pr-4 text-slate-400">
            {ERROR_DECISION_TREE.map((n) => (
              <li key={n.q}>
                <b className="text-slate-200">{n.q}</b> — نعم: <span className="text-emerald-300">{n.yes}</span> · لا: <span className="text-amber-300">{n.no}</span>
              </li>
            ))}
          </ol>
        </details>
        <div className="scroll-thin max-h-[50vh] space-y-1 overflow-auto">
          {errsF.slice(0, 200).map((r) => {
            const c = classifyError(r.error);
            // التصنيف الحالي هو المرجع (يطابق الكود المعروض)؛ المخزَّن احتياط للأخطاء بلا نص
            const kind: ErrorKind = r.error ? c.kind : ((r.errorKind as ErrorKind) ?? c.kind);
            const e = entities.get(r.entityId);
            return (
              <div key={r.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-1.5 ring-1 ${ERROR_KIND_STYLES[kind]}`}>{ERROR_KIND_LABELS[kind]}</span>
                  <b className="mono text-rose-300">{c.code}</b>
                  <span className="text-slate-500">الوحدة:</span>
                  <b className="mono text-slate-200">{r.module}</b>
                  <span className="text-slate-500">الهدف:</span>
                  <span className="mono max-w-[260px] truncate text-slate-300" dir="ltr">{e ? `${TYPE_ICONS[e.type]} ${e.value}` : `#${r.entityId}`}</span>
                  {r.retries ? <span className="text-amber-300">↻×{r.retries}</span> : null}
                  <span className="mono mr-auto text-slate-600">{fmtTs(r.createdAt)}</span>
                </div>
                <div className="mt-0.5 text-slate-300">{c.human}</div>
                <div className="text-[10px] text-slate-500">القرار: {c.decision} · المسؤول: {kind === "transient" ? "النظام (إعادة تلقائية ×3) ثم T1" : kind === "policy" ? "لا أحد — استبعاد مُعلن" : c.code === "BUG" || c.code === "UNKNOWN" ? "T2 محقق أول (تصعيد)" : "T1 مُشغّل (إقرار)"}</div>
                {r.error && <div className="mono mt-0.5 truncate text-[10px] text-slate-600" dir="ltr" title={r.error}>{r.error}</div>}
              </div>
            );
          })}
          {!errsF.length && <div className="p-4 text-center text-[11px] text-slate-600">لا أخطاء مطابقة</div>}
        </div>
      </Card>
    </div>
  );
}

/* ----------------------------- P-09 ----------------------------- */

export function ConfigSnapshotPanel({ inv }: { inv: InvestigationDTO }) {
  const snap = (inv.configSnapshot ?? {}) as { options?: Record<string, unknown>; fingerprint?: string; modules?: string[]; createdBy?: string; at?: string; seeds?: { type: string; value: string }[] };
  const current = inv.options as Record<string, unknown>;
  const drift = snap.options ? flatDiff(snap.options, current).filter((d) => d.path !== "forcedType") : [];
  return (
    <div className="space-y-3">
      <Card title={<>🔒 الإعدادات المُستخدمة (للقراءة فقط) <Help text={HELP.configSnapshot} /></>}>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span>البصمة: <b className="mono text-cyan-300">{snap.fingerprint ?? fingerprint(current)}</b></span>
          <span>أُنشئت: {fmtTs(snap.at ?? inv.createdAt, { tz: true })}</span>
          <span>بواسطة: {snap.createdBy ?? inv.owner}</span>
          <span>الوحدات المفعّلة: {snap.modules?.length ?? "—"}</span>
          <CopyButton text={JSON.stringify(snap, null, 2)} label="نسخ اللقطة" />
        </div>
        {!snap.options && <div className="text-[11px] text-amber-300">تحقيق قديم بلا لقطة مثبّتة — تُعرض الإعدادات الحالية.</div>}
        {drift.length > 0 && (
          <div className="rounded-lg border border-amber-700/40 bg-amber-500/5 p-2 text-[11px] text-amber-300">
            ⚠ عُدّلت الإعدادات أثناء التحقيق ({drift.length}):{" "}
            {drift.slice(0, 12).map((d) => (
              <span key={d.path} className="mono ml-2">{d.path}: {JSON.stringify(d.from)}→{JSON.stringify(d.to)}</span>
            ))}
          </div>
        )}
        <JsonBlock data={snap.options ?? current} max={480} />
        {snap.modules && (
          <div className="flex flex-wrap gap-1">
            {snap.modules.map((m) => (
              <span key={m} className="mono rounded bg-slate-800 px-1.5 text-[10px] text-slate-300">{m}</span>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ----------------------------- P-26 ----------------------------- */

const EVENT_LABELS: Record<string, [string, string]> = {
  created: ["🆕", "أُنشئ"],
  started: ["🚀", "بدأ"],
  paused: ["⏸", "أُوقف مؤقتاً"],
  resumed: ["▶", "استُؤنف"],
  stopped: ["⏹", "أُوقف نهائياً"],
  done: ["✅", "اكتمل"],
  error: ["⚠", "خطأ مشغّل"],
  rerun: ["🔁", "أُعيد"],
  options: ["⚙", "عُدّلت الإعدادات"],
  retention: ["💾", "الاحتفاظ"],
  branch: ["🌿", "تشعب/محورة"],
  branch_skip: ["⏭", "تشعب مؤجل"],
  mod_ok: ["🧩", "تنفيذ وحدة"],
  mod_err: ["💥", "فشل وحدة"],
  branch_deleted: ["🗑", "حُذف فرع"],
  orphans_purged: ["🧽", "أُزيلت يتيمة"],
  orphans_kept: ["📌", "أُبقيت يتيمة"],
  dangling_swept: ["🧹", "كُنس التعليق"],
  approval: ["✔", "اعتماد"],
  approval_rejected: ["✖", "رفض طلب"],
  pir: ["📝", "مراجعة PIR"],
  note: ["🗒", "ملاحظة"],
  promote: ["⬆", "ترقية صلات لكيانات"],
  owner: ["👤", "تغيير المالك"],
};

export function TimelinePanel({ events }: { events: TimelineEvent[] }) {
  if (!events.length) return <div className="p-8 text-center text-sm text-slate-500">لا أحداث بعد</div>;
  // سير زمني مفهرس: ترتيب تصاعدي بالزمن + تجميع حسب اليوم
  const sorted = [...events].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const t0 = new Date(sorted[0].at).getTime();
  const byDay = new Map<string, { ev: TimelineEvent; i: number }[]>();
  sorted.forEach((e, i) => {
    const d = new Date(e.at);
    const day = Number.isNaN(d.getTime()) ? "—" : d.toISOString().slice(0, 10);
    (byDay.get(day) ?? byDay.set(day, []).get(day)!).push({ ev: e, i });
  });
  return (
    <Card title={<>🕰 السير الزمني المفهرس ({sorted.length} حدثاً · {byDay.size} يوماً)</>} hint="مرتّب تصاعدياً بالزمن ومفهرس بالأيام — من أول حدث إلى آخرها.">
      <div className="mb-2 flex flex-wrap gap-1">
        {Array.from(byDay.entries()).map(([day, list]) => (
          <span key={day} className="mono rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300" dir="ltr">
            {day} · {list.length}
          </span>
        ))}
      </div>
      {Array.from(byDay.entries()).map(([day, list]) => (
        <div key={day} className="mb-3">
          <div className="mb-1 flex items-center gap-2 text-[11px]">
            <b className="mono rounded bg-cyan-500/15 px-2 py-0.5 text-cyan-200" dir="ltr">📅 {day}</b>
            <span className="text-slate-500">{list.length} حدثاً</span>
          </div>
          <ol className="relative space-y-1.5 border-r border-slate-700 pr-4">
            {list.map(({ ev: e, i }) => {
              const mm = /^(mod_ok|mod_err):(.+)$/.exec(e.event);
              const [ic, lbl] = mm ? [mm[1] === "mod_ok" ? "🧩" : "💥", `${mm[1] === "mod_ok" ? "وحدة" : "فشل"}: ${mm[2]}`] : EVENT_LABELS[e.event] ?? ["•", e.event];
              return (
                <li key={i} className="relative text-[12px]">
                  <span className="absolute -right-[22px] top-0.5 grid h-4 w-4 place-items-center rounded-full bg-slate-900 text-[10px] ring-1 ring-slate-700">{ic}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-slate-200">{lbl}</b>
                    {e.detail && <span className="text-slate-400">{e.detail}</span>}
                    <span className="mono mr-auto text-[10px] text-slate-600" dir="ltr">{fmtTs(e.at)} · +{fmtDuration(new Date(e.at).getTime() - t0)}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </Card>
  );
}

/* ----------------------------- P-21 ----------------------------- */

export function OrphansPanel({ orphans, onPurge, onKeep, onSelect, onSweep }: { orphans: EntityDTO[]; onPurge: (ids?: number[]) => void; onKeep: (ids: number[]) => void; onSelect: (id: number) => void; onSweep?: () => void }) {
  if (!orphans.length && !onSweep) return null;
  return (
    <Card title={<>🧩 عقد يتيمة ({orphans.length}) — بقايا حذف فرع</>} hint="لكل عقدة: من أنشأها ومتى، وأي حذف جعلها يتيمة. الإزالة النهائية بوابة موافقة.">
      {onSweep && (
        <div className="mb-2 flex items-center gap-2">
          <button onClick={onSweep} className="rounded-lg border border-cyan-700/60 px-2 py-1 text-[11px] text-cyan-200 hover:bg-cyan-500/10" title="يفحص قاعدة البيانات: يحذف أي نتيجة/حافة معلّقة (تشير لكيان محذوف) وأي كيان غير مرتبط بحافة، فلا يبقى شيء معلّق إطلاقاً">🧹 كنس التعليق الآن — تنظيف شامل</button>
          <span className="text-[10px] text-slate-500">يحذف النتائج والحواف المعلّقة والكيانات غير المرتبطة دفعة واحدة.</span>
        </div>
      )}
      <div className="scroll-thin max-h-64 space-y-1 overflow-auto">
        {orphans.slice(0, 100).map((e) => {
          const o = (e.data.orphan ?? {}) as { at?: string; by?: string; cause?: string; removed_parents?: number[] };
          return (
            <div key={e.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 p-1.5 text-[11px]">
              <span style={{ color: TYPE_COLORS[e.type] }}>{TYPE_ICONS[e.type]}</span>
              <button onClick={() => onSelect(e.id)} className="mono max-w-[240px] truncate text-cyan-300 hover:underline" dir="ltr">{e.value}</button>
              <span className="text-slate-500">أنشأتها <b className="mono text-slate-300">{e.sourceModule}</b> في {fmtTs(e.createdAt, { seconds: false })}</span>
              <span className="text-amber-300/90">⟵ {o.cause ?? "سبب غير معروف"}</span>
              <span className="text-slate-500">بواسطة {o.by ?? "—"} · {o.at ? fmtTs(o.at, { seconds: false }) : ""}</span>
              {o.removed_parents?.length ? <span className="text-slate-600">آباء محذوفون: #{o.removed_parents.join(", #")}</span> : null}
              <span className="mr-auto flex gap-1">
                <button onClick={() => onKeep([e.id])} className="rounded border border-slate-700 px-1.5 hover:border-emerald-500">📌 إبقاء</button>
                <button onClick={() => onPurge([e.id])} className="rounded border border-slate-700 px-1.5 hover:border-rose-500">🧽 إزالة</button>
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex gap-2">
        <button onClick={() => onPurge()} className="rounded-lg border border-rose-700/60 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10">🧽 إزالة نهائية للكل (بوابة موافقة)</button>
        <button onClick={() => onKeep(orphans.map((o) => o.id))} className="rounded-lg border border-slate-700 px-2 py-1 text-[11px]">📌 إبقاء الكل</button>
      </div>
    </Card>
  );
}

/* ----------------------------- P-23 + P-05 ----------------------------- */

export function LogsPanel({ invId, liveLogs, total, retention, entities }: { invId: number; liveLogs: LogDTO[]; total: number; retention: string; entities: EntityDTO[] }) {
  const [mode, setMode] = useState<"live" | "archive">("live");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [unit, setUnit] = useState("");
  const [level, setLevel] = useState("");
  const [target, setTarget] = useState("");
  const [q, setQ] = useState("");
  const [arch, setArch] = useState<{ logs: LogDTO[]; total: number; units: string[] } | null>(null);
  const qs = useMemo(() => {
    const u = new URLSearchParams();
    if (since) u.set("since", new Date(since).toISOString());
    if (until) u.set("until", new Date(until).toISOString());
    if (unit) u.set("unit", unit);
    if (level) u.set("level", level);
    if (q || target) u.set("q", q || target);
    return u.toString();
  }, [since, until, unit, level, q, target]);
  useEffect(() => {
    if (mode !== "archive") return;
    const t = setTimeout(() => {
      api<{ logs: LogDTO[]; total: number; units: string[] }>(`/api/investigations/${invId}/logs?${qs}`).then((r) => r.ok && setArch(r.data));
    }, 250);
    return () => clearTimeout(t);
  }, [mode, qs, invId]);
  const units = useMemo(() => Array.from(new Set([...(arch?.units ?? []), ...liveLogs.map((l) => l.unit).filter(Boolean) as string[]])).sort(), [arch, liveLogs]);
  const src = mode === "live" ? liveLogs : arch?.logs ?? [];
  const sinceT = since ? new Date(since).getTime() : 0;
  const untilT = until ? new Date(until).getTime() : Infinity;
  const rows = src.filter(
    (l) =>
      (!unit || l.unit === unit || l.message.includes(unit)) &&
      (!level || l.level === level) &&
      (!target || l.message.includes(target)) &&
      (!q || l.message.toLowerCase().includes(q.toLowerCase())) &&
      new Date(l.createdAt).getTime() >= sinceT &&
      new Date(l.createdAt).getTime() <= untilT,
  );
  const text = rows.map((l) => `${fmtTs(l.createdAt)} [${l.level}]${l.unit ? ` {${l.unit}}` : ""} ${l.message}`).join("\n");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/30 p-2 text-[11px]">
        <div className="flex overflow-hidden rounded-lg border border-slate-700">
          <button onClick={() => setMode("live")} className={`px-2 py-1 ${mode === "live" ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400"}`}>حيّ (آخر 400)</button>
          <button onClick={() => setMode("archive")} className={`px-2 py-1 ${mode === "archive" ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400"}`}>الأرشيف الكامل ({total})</button>
        </div>
        <label className="flex items-center gap-1">منذ<input type="datetime-local" value={since} onChange={(e) => setSince(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1" /></label>
        <label className="flex items-center gap-1">حتى<input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1" /></label>
        <select value={unit} onChange={(e) => setUnit(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5">
          <option value="">كل الوحدات</option>
          {units.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5">
          <option value="">كل المستويات</option>
          {["info", "success", "warn", "error"].map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="max-w-[160px] rounded border border-slate-700 bg-slate-950 px-1 py-0.5">
          <option value="">كل الأهداف</option>
          {entities.filter((e) => e.status !== "pending" && e.data?.origin !== "friend").slice(0, 300).map((e) => (
            <option key={e.id} value={e.value}>{TYPE_LABELS[e.type]}: {e.value.slice(0, 40)}</option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 نص…" className="w-28 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5" />
        <span className="text-slate-500">{rows.length} سطر</span>
        <CopyButton text={text} label="نسخ المفلتر" />
        <a href={`/api/investigations/${invId}/logs?format=ndjson&${qs}`} className="rounded border border-slate-700 px-1.5 py-0.5 text-cyan-300 hover:border-cyan-500">⬇ NDJSON</a>
        <a href={`/api/investigations/${invId}/logs?format=txt&${qs}`} className="rounded border border-slate-700 px-1.5 py-0.5 text-cyan-300 hover:border-cyan-500">⬇ TXT</a>
        <span className="mr-auto text-[10px] text-slate-500">{retention === "temporary" ? "مؤقت: يُقلَّم ما فوق 400 عند التنظيف — نزّل الأرشيف للاحتفاظ" : "محفوظ/أرشيفي: السجل كامل بلا اقتطاع"}</span>
      </div>
      <div className="scroll-thin mono max-h-[70vh] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-2 text-[11px]" dir="rtl">
        {rows.map((l) => (
          <div key={l.id} className="flex gap-2 border-b border-slate-900/70 py-0.5">
            <span className="shrink-0 text-slate-600" dir="ltr" title={fmtTs(l.createdAt, { tz: true })}>{fmtClock(l.createdAt)}</span>
            {l.unit && <span className="shrink-0 rounded bg-slate-900 px-1 text-[10px] text-slate-500">{l.unit}</span>}
            <span className={l.level === "error" ? "text-rose-400" : l.level === "warn" ? "text-amber-400" : l.level === "success" ? "text-emerald-400" : "text-slate-300"}>{l.message}</span>
          </div>
        ))}
        {!rows.length && <div className="p-6 text-center text-slate-600">لا سجلات مطابقة</div>}
      </div>
    </div>
  );
}

/* ----------------------------- P-24 ----------------------------- */

export interface AddPreviewRow {
  input: string;
  type: string;
  value: string;
  detected: string;
  confidence: number;
  reason: string;
  alternatives: string[];
  conflict: string | null;
  modules: string[];
}

export function AddPreview({ rows, groups, onConfirm, onCancel, onRetype }: { rows: AddPreviewRow[]; groups: Record<string, number>; onConfirm: () => void; onCancel: () => void; onRetype: (input: string, type: string) => void }) {
  const conflicts = rows.filter((r) => r.conflict).length;
  return (
    <Modal onClose={onCancel} wide>
      <h3 className="text-base font-black text-cyan-300">➕ معاينة الفرز قبل الإضافة ({rows.length})</h3>
      <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
        {Object.entries(groups).map(([t, n]) => (
          <span key={t} className="rounded bg-slate-800 px-1.5 text-slate-300">
            <span style={{ color: TYPE_COLORS[t] }}>{TYPE_ICONS[t]}</span> {TYPE_LABELS[t] ?? t}: {n}
          </span>
        ))}
        {conflicts > 0 && <span className="rounded bg-amber-500/15 px-1.5 text-amber-300">⚠ تعارض أنواع: {conflicts}</span>}
      </div>
      <div className="scroll-thin mt-2 max-h-[55vh] overflow-auto">
        <table className="w-full text-[11px]">
          <thead className="text-slate-500">
            <tr>
              <th className="p-1 text-right">المدخل</th>
              <th className="p-1">النوع</th>
              <th className="p-1">ثقة</th>
              <th className="p-1 text-right">الوحدات التي ستعمل</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.input} className={`border-t border-slate-900 ${r.conflict ? "bg-amber-500/5" : ""}`}>
                <td className="mono max-w-[240px] truncate p-1" dir="ltr" title={r.reason}>{r.input}</td>
                <td className="p-1 text-center">
                  <select value={r.type} onChange={(e) => onRetype(r.input, e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1">
                    {[r.type, r.detected, ...r.alternatives].filter((x, i, a) => a.indexOf(x) === i).map((t) => (
                      <option key={t} value={t}>{TYPE_ICONS[t]} {TYPE_LABELS[t] ?? t}</option>
                    ))}
                  </select>
                  {r.conflict && <div className="text-[10px] text-amber-300">{r.conflict}</div>}
                </td>
                <td className="mono p-1 text-center">{r.confidence}%</td>
                <td className="p-1">
                  {r.modules.length ? r.modules.map((m) => <span key={m} className="mono ml-1 inline-block rounded bg-cyan-500/10 px-1 text-[10px] text-cyan-300">{m}</span>) : <span className="text-rose-300">لا وحدات — سيُضاف كعنصر منتهٍ</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button onClick={onCancel} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm">إلغاء</button>
        <button onClick={onConfirm} className="rounded-lg bg-cyan-500 px-3 py-1.5 text-sm font-bold text-slate-950">إضافة {rows.length}</button>
      </div>
    </Modal>
  );
}

/* ----------------------------- P-28 ----------------------------- */

interface PirT {
  kpis: Kpis;
  worked: { module: string; name: string; runs: number; successRate: number }[];
  failed: { module: string; name: string; runs: number; errors: number; successRate: number }[];
  repeated_errors: { code: string; human: string; kind: string; count: number; modules: string[] }[];
  excluded: Record<string, number>;
  slowest: { module: string; avgMs: number; maxMs: number }[];
  lessons: string[];
}

const EXCLUDED_LABELS: Record<string, string> = {
  below_threshold: "دون عتبة الصلة",
  platform_suggestions: "اقتراحات منصة",
  ignored_by_analyst: "أهملها المحلل",
  depth_limit: "سقف العمق",
  policy_errors: "أخطاء سياسة",
  orphans: "عقد يتيمة",
};

export function PirModal({ invId, onClose, onSaved }: { invId: number; onClose: () => void; onSaved: (msg: string) => void }) {
  const [p, setP] = useState<PirT | null>(null);
  const [notes, setNotes] = useState("");
  useEffect(() => {
    api<PirT>(`/api/investigations/${invId}/pir`).then((r) => r.ok && setP(r.data));
  }, [invId]);
  const save = async () => {
    const r = await api(`/api/investigations/${invId}/pir`, { body: { notes: notes || "مراجعة ما بعد التشغيل" } });
    onSaved(r.pendingApproval ? String(r.data.message) : r.ok ? "📝 سُجّلت المراجعة في الخط الزمني" : String(r.data.error));
    if (r.ok) onClose();
  };
  return (
    <Modal onClose={onClose} wide>
      <div className="flex items-center justify-between">
        <h3 className="text-base font-black text-cyan-300">📝 مراجعة ما بعد التشغيل (PIR) <Help text={HELP.pir} /></h3>
        <div className="flex gap-2 text-[11px]">
          <a href={`/api/investigations/${invId}/pir?format=html`} target="_blank" rel="noreferrer" className="rounded border border-slate-700 px-2 py-1 text-cyan-300">📑 عرض التقرير (HTML)</a>
          <a href={`/api/investigations/${invId}/pir?format=md`} className="rounded border border-slate-700 px-2 py-1 text-cyan-300">⬇ PIR.md</a>
        </div>
      </div>
      {!p ? (
        <div className="p-8 text-center text-slate-500">جارٍ التوليد…</div>
      ) : (
        <div className="mt-2 space-y-2 text-[12px]">
          <KpiPanel k={p.kpis} />
          <div className="grid gap-2 md:grid-cols-2">
            <Card title="✅ ما نجح">{p.worked.length ? p.worked.map((w) => <div key={w.module}>• {w.name} <span className="text-slate-500">({w.runs} · {w.successRate}%)</span></div>) : "—"}</Card>
            <Card title="❌ ما فشل">{p.failed.length ? p.failed.map((w) => <div key={w.module}>• {w.name} <span className="text-slate-500">({w.errors}/{w.runs})</span></div>) : "—"}</Card>
            <Card title="↻ ما تكرر">{p.repeated_errors.length ? p.repeated_errors.map((r) => <div key={r.code}>• [{r.code}] {r.human} ×{r.count} <span className="text-slate-500">{r.modules.join("، ")}</span></div>) : "—"}</Card>
            <Card title="🚫 ما استُبعد">{Object.entries(p.excluded).map(([k, v]) => <div key={k}>• {EXCLUDED_LABELS[k] ?? k}: <b className="mono">{v}</b></div>)}</Card>
          </div>
          <Card title="💡 الدروس المستفادة">{p.lessons.map((l) => <div key={l}>• {l}</div>)}</Card>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات المراجِع (تُسجَّل في الخط الزمني)…" className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs" rows={2} />
          <div className="flex justify-end">
            <button onClick={save} className="rounded-lg bg-cyan-500 px-3 py-1.5 text-sm font-bold text-slate-950">✔ اعتماد المراجعة</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ===================== P-18: عرض صادق للبيانات المتداخلة ===================== */
/** عدد العناصر الفعلية (الأوراق غير الفارغة) داخل قيمة متداخلة */
export function leafCount(v: unknown): number {
  if (v == null || v === "") return 0;
  if (Array.isArray(v)) return v.reduce((s: number, x) => s + leafCount(x), 0);
  if (typeof v === "object") return Object.values(v as object).reduce((s: number, x) => s + leafCount(x), 0);
  return 1;
}

function DataNode({ k, v, depth }: { k: string; v: unknown; depth: number }) {
  const isArr = Array.isArray(v);
  const isObj = !isArr && v != null && typeof v === "object";
  if (!isArr && !isObj) {
    const s = String(v ?? "");
    const shown = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s) ? fmtTs(s) : /^https?:\/\//.test(s) ? null : s.length > 200 ? `${s.slice(0, 200)}…` : s;
    return (
      <div className="flex gap-2 py-0.5">
        <span className="w-24 shrink-0 text-slate-500">{k}</span>
        {shown === null ? (
          <a href={s} target="_blank" rel="noreferrer noopener" className="break-all text-cyan-300 hover:underline" dir="ltr">{s}</a>
        ) : (
          <span className="break-all text-slate-300" dir="auto">{shown}</span>
        )}
      </div>
    );
  }
  const entries: [string, unknown][] = isArr ? (v as unknown[]).map((x, i) => [String(i + 1), x]) : Object.entries(v as object);
  const leaves = leafCount(v);
  const label = isArr ? `[${(v as unknown[]).length}]` : `{${entries.length}}`;
  return (
    <details open={depth === 0 && leaves <= 12} className="py-0.5">
      <summary className="cursor-pointer">
        <span className="text-slate-400">{k}</span> <span className="mono text-[10px] text-slate-600">{label}</span>{" "}
        {leaves === 0 ? <span className="text-[10px] text-slate-600">فارغ</span> : <span className="text-[10px] text-emerald-400">{leaves} قيمة</span>}
      </summary>
      <div className="mr-3 border-r border-slate-800 pr-2">
        {entries.slice(0, 60).map(([kk, vv]) => (
          <DataNode key={kk} k={kk} v={vv} depth={depth + 1} />
        ))}
        {entries.length > 60 && <div className="text-[10px] text-slate-600">… و{entries.length - 60} أخرى (انظر JSON)</div>}
      </div>
    </details>
  );
}

/** جميع الحقول — البسيطة والمتداخلة — مع عدّ حقيقي للقيم (لا «فارغ» كاذب) */
export function DataTree({ data, hidden }: { data: Record<string, unknown>; hidden?: Set<string> }) {
  const entries = Object.entries(data).filter(([k, v]) => !hidden?.has(k) && v != null && v !== "");
  if (!entries.length) return null;
  return (
    <div className="space-y-0.5 text-[11px]">
      {entries.map(([k, v]) => (
        <DataNode key={k} k={k} v={v} depth={0} />
      ))}
    </div>
  );
}

/** P-18/P-19: بطاقة الملف — روابط مُعلنة من المالك مقابل اقتراحات المنصة */
export function ProfileLinks({ d }: { d: Record<string, unknown> }) {
  const declared = (d.declared_links as { platform?: string; url?: string; value?: string }[] | undefined) ?? [];
  const sugg = (d.platform_suggestions as { platform?: string; url?: string; value?: string }[] | undefined) ?? [];
  if (!declared.length && !sugg.length) return null;
  const row = (x: { platform?: string; url?: string; value?: string }, i: number) => (
    <a key={i} href={x.url} target="_blank" rel="noreferrer noopener" className="block truncate rounded border border-slate-800 px-2 py-0.5 text-cyan-300 hover:border-cyan-600" dir="ltr">
      {x.platform ? `${x.platform}: ` : ""}{x.value ?? x.url}
    </a>
  );
  return (
    <div className="grid gap-2 text-[11px] md:grid-cols-2">
      <div>
        <div className="mb-1 font-bold text-emerald-300">🔗 روابط أعلنها صاحب الحساب ({declared.length})</div>
        <div className="space-y-0.5">{declared.length ? declared.slice(0, 30).map(row) : <span className="text-slate-600">لا شيء</span>}</div>
      </div>
      <div>
        <div className="mb-1 font-bold text-amber-300" title={HELP.suggested}>💡 اقتراحات المنصة ({sugg.length}) — ليست جهات اتصال</div>
        <div className="space-y-0.5 opacity-70">{sugg.length ? sugg.slice(0, 30).map(row) : <span className="text-slate-600">لا شيء</span>}</div>
      </div>
    </div>
  );
}
