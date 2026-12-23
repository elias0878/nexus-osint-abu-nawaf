"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/ui";
import {
  DEFAULT_REPORT_PRESET,
  DEFAULT_REPORT_SPEC,
  REPORT_CATEGORIES,
  REPORT_PRESETS,
  REPORT_SECTIONS,
  SECTION_GROUPS,
  sanitizeReportSpec,
  type ReportCategory,
  type ReportSectionId,
  type ReportSpec,
} from "@/lib/report-spec";

const LS_KEY = "nexus.reportSpec.v1";

type Done = { url: string; filename: string; size: number; pages: number; sections: number; images: { used: number; embedded: number; missing: number }; ms: { total: number } };
type SavedFile = { id: number; filename: string; size: number; pages: number; createdAt: string; createdBy: string; url: string };

/**
 * «توليد تقرير PDF»: واجهة تخصيص مختصرة (قوالب جاهزة + أقسام + أنواع البيانات + خيارات + إضافات المحلل)،
 * ثم التوليد داخل الخادم وتنزيل ملف PDF جاهز مباشرة.
 */
export default function ReportBuilder({ invId, counts, onClose }: { invId: number; counts?: Partial<Record<ReportCategory, number>>; onClose: () => void }) {
  // آخر تخصيص محفوظ (عدا العنوان والملاحظات — خاصة بكل تقرير)
  const [saved] = useState<ReportSpec | null>(() => {
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem(LS_KEY) : null;
      return raw ? { ...sanitizeReportSpec(JSON.parse(raw)), notes: "", title: "" } : null;
    } catch {
      return null;
    }
  });
  const [spec, setSpec] = useState<ReportSpec>(saved ?? DEFAULT_REPORT_SPEC);
  const [preset, setPreset] = useState<string>(saved ? "" : DEFAULT_REPORT_PRESET);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  // ملفات PDF المحفوظة على الخادم لهذا التحقيق — تبقى جاهزة للتحميل في أي وقت بعد التوليد
  const [files, setFiles] = useState<SavedFile[]>([]);
  const [listMsg, setListMsg] = useState("");
  const loadFiles = async () => {
    try {
      const r = await fetch(`/api/investigations/${invId}/report`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(j.files)) setFiles(j.files);
      else setListMsg(j?.error || `HTTP ${r.status}`);
    } catch (e) {
      setListMsg(e instanceof Error ? e.message : "تعذّر تحميل القائمة");
    }
  };
  useEffect(() => {
    const t = setTimeout(() => void loadFiles(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [elapsed, setElapsed] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  const set = <K extends keyof ReportSpec>(k: K, v: ReportSpec[K]) => {
    setSpec((s) => ({ ...s, [k]: v }));
    setPreset("");
  };
  const toggleSec = (id: ReportSectionId) => set("sections", spec.sections.includes(id) ? spec.sections.filter((x) => x !== id) : [...spec.sections, id]);
  const toggleCat = (id: ReportCategory) => set("categories", spec.categories.includes(id) ? spec.categories.filter((x) => x !== id) : [...spec.categories, id]);
  const groups = useMemo(() => Object.keys(SECTION_GROUPS).map((g) => ({ g, items: REPORT_SECTIONS.filter((s) => s.group === g) })), []);

  async function generate() {
    setBusy(true);
    setErr("");
    setDone(null);
    setElapsed(0);
    const t0 = Date.now();
    timer.current = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(spec));
      const r = await fetch(`/api/investigations/${invId}/report`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(spec) });
      const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
      if (!r.ok || !j.ok) throw new Error(j.error || j.message || `HTTP ${r.status}`);
      setDone(j as Done);
      void loadFiles();
      // تنزيل الملف الجاهز مباشرة
      const a = document.createElement("a");
      a.href = j.url;
      a.download = j.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (timer.current) clearInterval(timer.current);
      setBusy(false);
    }
  }

  const chip = (on: boolean) => `rounded-md border px-2 py-1 text-[11px] transition ${on ? "border-cyan-500 bg-cyan-500/15 text-cyan-200" : "border-slate-700 text-slate-400 hover:border-slate-500"}`;
  const inp = "w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-cyan-500";

  return (
    <Modal wide onClose={busy ? () => {} : onClose}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-cyan-300">📄 توليد تقرير PDF</h3>
        <button onClick={onClose} disabled={busy} className="text-slate-500 hover:text-slate-200 disabled:opacity-30">
          ✕
        </button>
      </div>

      {/* القوالب */}
      <div className="mb-3 flex flex-wrap gap-1.5">
        {REPORT_PRESETS.map((p) => (
          <button
            key={p.id}
            title={p.hint}
            onClick={() => {
              setSpec((s) => p.apply(s));
              setPreset(p.id);
            }}
            className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold ${preset === p.id ? "border-cyan-400 bg-cyan-500/20 text-cyan-200" : "border-slate-700 text-slate-300 hover:border-cyan-600"}`}
          >
            {p.label}
          </button>
        ))}
        <span className="self-center text-[10px] text-slate-500">{preset ? REPORT_PRESETS.find((p) => p.id === preset)?.hint : "تخصيص يدوي"}</span>
      </div>

      {/* الأقسام */}
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        {groups.map(({ g, items }) => {
          const all = items.every((s) => spec.sections.includes(s.id));
          return (
            <div key={g} className="rounded-lg border border-slate-800 p-2">
              <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-500">
                <span className="font-bold text-slate-300">{SECTION_GROUPS[g]}</span>
                <button
                  className="hover:text-cyan-300"
                  onClick={() => set("sections", all ? spec.sections.filter((x) => !items.some((s) => s.id === x)) : [...new Set([...spec.sections, ...items.map((s) => s.id)])])}
                >
                  {all ? "إلغاء الكل" : "تحديد الكل"}
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {items.map((s) => (
                  <button key={s.id} onClick={() => toggleSec(s.id)} className={chip(spec.sections.includes(s.id))}>
                    {spec.sections.includes(s.id) ? "✓ " : ""}
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* أنواع البيانات */}
      <div className="mb-3 rounded-lg border border-slate-800 p-2">
        <div className="mb-1.5 text-[10px] font-bold text-slate-300">البيانات المضمّنة</div>
        <div className="flex flex-wrap gap-1">
          {REPORT_CATEGORIES.map((c) => (
            <button key={c.id} onClick={() => toggleCat(c.id)} className={chip(spec.categories.includes(c.id))}>
              {spec.categories.includes(c.id) ? "✓ " : ""}
              {c.label}
              {counts?.[c.id] != null ? <span className="mr-1 text-slate-500">{counts[c.id]}</span> : null}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
          <label className="flex items-center gap-1">
            الثقة:
            <select value={spec.confidence} onChange={(e) => set("confidence", e.target.value as ReportSpec["confidence"])} className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
              <option value="all">الكل</option>
              <option value="verified">المثبت فقط</option>
              <option value="min">حد أدنى…</option>
            </select>
          </label>
          {spec.confidence === "min" && (
            <label className="flex items-center gap-1">
              ≥
              <input type="number" min={0} max={100} value={spec.minConfidence} onChange={(e) => set("minConfidence", Number(e.target.value))} className="w-14 rounded border border-slate-700 bg-slate-900 px-1 py-0.5" />%
            </label>
          )}
          <label className="flex items-center gap-1">
            الصور:
            <select value={spec.images} onChange={(e) => set("images", e.target.value as ReportSpec["images"])} className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
              <option value="none">بدون</option>
              <option value="small">صغيرة</option>
              <option value="medium">متوسطة</option>
              <option value="large">كبيرة</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={spec.includeIgnored} onChange={(e) => set("includeIgnored", e.target.checked)} /> العناصر المُهملة
          </label>
        </div>
      </div>

      {/* إضافات المحلل */}
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <input className={inp} placeholder="عنوان التقرير (اختياري)" value={spec.title} onChange={(e) => set("title", e.target.value)} />
        <input className={inp} placeholder="مقدَّم إلى (اختياري)" value={spec.recipient} onChange={(e) => set("recipient", e.target.value)} />
        <textarea className={`${inp} sm:col-span-2`} rows={2} placeholder="ملاحظات وتوصيات المحلل — تُضاف قسماً بعد الملخص (اختياري)" value={spec.notes} onChange={(e) => set("notes", e.target.value)} />
      </div>

      {/* خيارات متقدمة */}
      <button onClick={() => setMore((v) => !v)} className="mb-2 text-[11px] text-slate-400 hover:text-cyan-300">
        {more ? "▾" : "▸"} خيارات متقدمة
      </button>
      {more && (
        <div className="mb-3 grid gap-2 rounded-lg border border-slate-800 p-2 text-[11px] text-slate-300 sm:grid-cols-3">
          <label className="flex flex-col gap-0.5">
            الورق
            <select value={spec.paper} onChange={(e) => set("paper", e.target.value as ReportSpec["paper"])} className={inp}>
              <option>A4</option>
              <option>Letter</option>
              <option>A3</option>
            </select>
          </label>
          <label className="flex flex-col gap-0.5">
            الاتجاه
            <select value={spec.landscape ? "l" : "p"} onChange={(e) => set("landscape", e.target.value === "l")} className={inp}>
              <option value="p">عمودي</option>
              <option value="l">أفقي</option>
            </select>
          </label>
          <label className="flex flex-col gap-0.5">
            التصنيف
            <input className={inp} value={spec.classification} onChange={(e) => set("classification", e.target.value)} />
          </label>
          <label className="flex flex-col gap-0.5">
            أقصى عناصر لكل قائمة محتوى (0 = الكل)
            <input type="number" min={0} className={inp} value={spec.maxItemsPerList} onChange={(e) => set("maxItemsPerList", Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-0.5">
            أقصى صور في المعرض (0 = الكل)
            <input type="number" min={0} className={inp} value={spec.maxMedia} onChange={(e) => set("maxMedia", Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-0.5">
            صفوف المتابعين لكل حساب
            <input type="number" min={0} className={inp} value={spec.maxConnRows} onChange={(e) => set("maxConnRows", Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-0.5">
            أسطر السجل
            <input type="number" min={0} className={inp} value={spec.logLines} onChange={(e) => set("logLines", Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-0.5">
            اسم المحلل
            <input className={inp} value={spec.analyst} onChange={(e) => set("analyst", e.target.value)} />
          </label>
          <label className="flex flex-col gap-0.5">
            اسم المراجع
            <input className={inp} value={spec.reviewer} onChange={(e) => set("reviewer", e.target.value)} />
          </label>
        </div>
      )}

      {err && <div className="mb-2 rounded-md border border-rose-700/50 bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-300">⚠ {err}</div>}
      {done && (
        <div className="mb-2 rounded-md border border-emerald-700/50 bg-emerald-500/10 px-2 py-1.5 text-[11px] text-emerald-300">
          ✓ جاهز: {done.pages} صفحة · {done.sections} قسماً · {done.images.embedded}/{done.images.used} صورة · {(done.size / 1048576).toFixed(1)}MB · {Math.round(done.ms.total / 1000)}ث —{" "}
          <a href={done.url} download={done.filename} className="font-bold underline">
            تنزيل مرة أخرى
          </a>
        </div>
      )}

      {files.length > 0 && (
        <div className="mb-3 rounded-lg border border-slate-800 p-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-slate-300">
            <span>🗂 التقارير المحفوظة على الخادم — جاهزة للتحميل في أي وقت ({files.length})</span>
            <button onClick={() => void loadFiles()} className="text-slate-400 hover:text-cyan-300" title="تحديث القائمة">↻ تحديث</button>
          </div>
          <div className="max-h-36 space-y-1 overflow-auto">
            {files.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-2 rounded border border-slate-800/70 bg-slate-950/40 px-2 py-1 text-[10px]">
                <span className="mono text-slate-300" dir="ltr">{f.filename}</span>
                <span className="text-slate-500">{f.pages} صفحة · {(f.size / 1048576).toFixed(1)}MB</span>
                <span className="text-slate-600">{new Date(f.createdAt).toLocaleString("ar", { dateStyle: "short", timeStyle: "short" })}</span>
                <span className="mr-auto flex gap-1">
                  <a href={f.url} download={f.filename} className="rounded bg-cyan-500/15 px-2 py-0.5 font-bold text-cyan-200 hover:bg-cyan-500/25">⬇ تحميل</a>
                  <a href={f.url + "&inline=1"} target="_blank" rel="noreferrer" className="rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:border-cyan-500">👁 عرض</a>
                </span>
              </div>
            ))}
          </div>
          <div className="mt-1 text-[9px] text-slate-500">يبقى الملف محفوظاً على الخادم بعد التوليد — حمّله متى شئت.</div>
        </div>
      )}
      {listMsg && <div className="mb-2 text-[10px] text-slate-500">قائمة التقارير المحفوظة: {listMsg}</div>}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-slate-500">
          {spec.sections.length} قسماً · {spec.categories.length}/{REPORT_CATEGORIES.length} أنواع بيانات
        </span>
        <button
          onClick={generate}
          disabled={busy || !spec.sections.length}
          className="rounded-lg bg-cyan-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:cursor-wait disabled:opacity-60"
        >
          {busy ? `⏳ جارٍ التوليد في الخادم… ${elapsed}ث` : "📄 توليد التقرير وتنزيل PDF"}
        </button>
      </div>
    </Modal>
  );
}
