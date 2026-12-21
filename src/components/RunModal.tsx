"use client";

import { useEffect, useMemo, useState } from "react";
import type { EntityDTO, ModuleInfo } from "@/lib/types";
import { Modal } from "./ui";

export default function RunModal({ invId, entities, onDone, onClose }: { invId: number; entities: EntityDTO[]; onDone: (msg: string) => void; onClose: () => void }) {
  const [mods, setMods] = useState<ModuleInfo[]>([]);
  const [pick, setPick] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/modules").then((r) => r.json()).then((d) => setMods(d.modules ?? [])).catch(() => setErr("تعذّر تحميل قائمة الوحدات"));
  }, []);

  const types = useMemo(() => new Set(entities.map((e) => e.type)), [entities]);
  const applicable = useMemo(() => mods.filter((m) => m.accepts.some((t) => types.has(t))), [mods, types]);
  const groups = useMemo(() => {
    const m = new Map<string, ModuleInfo[]>();
    for (const x of applicable) m.set(x.category, [...(m.get(x.category) ?? []), x]);
    return [...m.entries()];
  }, [applicable]);

  const run = async (modules: string[]) => {
    if (!modules.length) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch(`/api/investigations/${invId}/entities`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "run", ids: entities.map((e) => e.id), modules }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
      onDone(`تم تشغيل ${d.ran ?? 0} مهمة على ${entities.length} عنصر — كيانات جديدة: ${d.found ?? 0}`);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} wide>
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-cyan-300">⚙ تشغيل مهمة يدوية</div>
          <div className="mt-1 text-[11px] text-slate-400">
            العناصر المحددة: <b className="text-cyan-300">{entities.length}</b> — {entities.slice(0, 4).map((e) => e.value).join("، ")}
            {entities.length > 4 ? "…" : ""}
          </div>
          <div className="text-[10px] text-slate-500">التشغيل اليدوي يتجاوز عتبة الصلة وتقييد التركيز (أنت من اخترت).</div>
        </div>
        <button onClick={onClose} className="rounded border border-slate-700 px-2 py-1 text-xs hover:border-rose-400">✕</button>
      </div>
      {err && <div className="mb-2 rounded border border-rose-700/50 bg-rose-500/10 px-2 py-1 text-xs text-rose-300">{err}</div>}
      {!applicable.length && !err && <div className="py-6 text-center text-sm text-slate-500">لا توجد وحدات تناسب أنواع العناصر المحددة.</div>}
      <div className="space-y-3">
        {groups.map(([cat, list]) => (
          <div key={cat}>
            <div className="mb-1 text-[11px] font-bold uppercase text-slate-500">{cat}</div>
            <div className="grid gap-1.5 md:grid-cols-2">
              {list.map((m) => {
                const on = pick.includes(m.id);
                return (
                  <div key={m.id} className={`flex items-start gap-2 rounded-lg border p-2 text-xs ${on ? "border-cyan-500 bg-cyan-500/10" : "border-slate-800 bg-slate-900/40"}`}>
                    <input type="checkbox" checked={on} onChange={() => setPick((p) => (on ? p.filter((x) => x !== m.id) : [...p, m.id]))} className="mt-1 accent-cyan-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-200">{m.name}</div>
                      <div className="mt-0.5 line-clamp-2 text-[10px] text-slate-500">{m.description}</div>
                    </div>
                    <button disabled={busy} onClick={() => run([m.id])} className="shrink-0 rounded bg-cyan-500/20 px-2 py-1 text-[10px] text-cyan-300 hover:bg-cyan-500/30 disabled:opacity-40">▶ تشغيل</button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button disabled={busy || !pick.length} onClick={() => run(pick)} className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40">
          {busy ? "جارٍ التنفيذ… (قد يستغرق دقائق)" : `▶ تشغيل المحدد (${pick.length})`}
        </button>
        <button disabled={busy || !applicable.length} onClick={() => run(applicable.map((m) => m.id))} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-cyan-500 disabled:opacity-40">الكل</button>
      </div>
    </Modal>
  );
}
