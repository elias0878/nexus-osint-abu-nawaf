"use client";
// كتالوج الأدوات بلا API (110 أداة · A–O) + حالة الدمج الحيّة لكل أداة + خارطة الثغرات + دفعات التبنّي
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import RoleBar from "@/components/RoleBar";
import { Card } from "@/components/ui";
import type { CatalogTool, Integration } from "@/lib/catalog";

interface Item extends CatalogTool {
  liveModules: string[];
  binInstalled: boolean | null;
}
interface CatalogData {
  items: Item[];
  categories: Record<string, string>;
  labels: Record<Integration, { t: string; c: string }>;
  backlog: { p: string; gap: string; tools: string; done: string }[];
  batches: { batch: number; title: string; items: string }[];
}

export default function CatalogPage() {
  const [d, setD] = useState<CatalogData | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [integ, setInteg] = useState<"all" | Integration>("all");
  const [batch, setBatch] = useState("all");
  useEffect(() => {
    fetch("/api/catalog", { cache: "no-store" })
      .then((r) => r.json())
      .then(setD)
      .catch(() => {});
  }, []);

  const items = useMemo(() => {
    if (!d) return [];
    const qq = q.trim().toLowerCase();
    return d.items.filter(
      (i) =>
        (cat === "all" || i.cat === cat) &&
        (integ === "all" || i.integration.includes(integ)) &&
        (batch === "all" || String(i.batch ?? "") === batch) &&
        (!qq || `${i.n} ${i.name} ${i.desc} ${(i.modules ?? []).join(" ")} ${(i.fixes ?? []).join(" ")}`.toLowerCase().includes(qq)),
    );
  }, [d, q, cat, integ, batch]);

  const stats = useMemo(() => {
    if (!d) return null;
    const by = (k: Integration) => d.items.filter((i) => i.integration.includes(k)).length;
    return {
      total: d.items.length,
      live: d.items.filter((i) => i.liveModules.length > 0).length,
      native: by("native"),
      bridge: by("bridge"),
      mcp: by("mcp"),
      installed: d.items.filter((i) => i.binInstalled).length,
      bridgeable: d.items.filter((i) => i.binInstalled !== null).length,
    };
  }, [d]);

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/" className="text-lg font-black text-cyan-300">
          ◈ NEXUS
        </Link>
        <h1 className="text-base font-bold text-slate-200">🧰 كتالوج الأدوات بلا API</h1>
        <div className="mr-auto">
          <RoleBar />
        </div>
      </header>

      {!d || !stats ? (
        <div className="py-20 text-center text-slate-500">جارٍ التحميل…</div>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["أدوات الكتالوج", stats.total, "text-slate-100"],
              ["مُنفَّذة بوحدات حيّة", stats.live, "text-emerald-300"],
              ["مدمجة أصلياً", stats.native, "text-emerald-300"],
              ["جسر CLI", `${stats.installed}/${stats.bridgeable} مثبّتة`, "text-cyan-300"],
              ["عبر MCP", stats.mcp, "text-violet-300"],
              ["فئات", Object.keys(d.categories).length, "text-slate-100"],
            ].map(([l, v, c]) => (
              <div key={String(l)} className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                <div className="text-[11px] text-slate-500">{l}</div>
                <div className={`mono mt-1 text-xl font-black ${c}`}>{v}</div>
              </div>
            ))}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card title="🗺 خارطة الدمج مع ثغرات NEXUS (Prioritized Backlog)">
              <table className="w-full text-right text-[11px]">
                <thead className="text-slate-500">
                  <tr className="border-b border-slate-800">
                    <th className="p-1">الأولوية</th>
                    <th className="p-1">الثغرة</th>
                    <th className="p-1">الأدوات</th>
                    <th className="p-1">المُنفَّذ</th>
                  </tr>
                </thead>
                <tbody>
                  {d.backlog.map((b) => (
                    <tr key={b.p} className="border-b border-slate-800/60 align-top">
                      <td className="whitespace-nowrap p-1">{b.p}</td>
                      <td className="p-1 text-slate-200">{b.gap}</td>
                      <td className="p-1 text-slate-400">{b.tools}</td>
                      <td className="p-1 text-emerald-300">✓ {b.done}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card title="📦 دفعات التبنّي">
              <div className="space-y-2">
                {d.batches.map((b) => (
                  <button key={b.batch} onClick={() => setBatch(batch === String(b.batch) ? "all" : String(b.batch))} className={`block w-full rounded-lg border p-2 text-right text-xs ${batch === String(b.batch) ? "border-cyan-600 bg-cyan-500/10" : "border-slate-800"}`}>
                    <b className="text-slate-200">{b.title}</b>
                    <div className="mt-0.5 text-slate-400">{b.items}</div>
                  </button>
                ))}
              </div>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 اسم/وصف/وحدة/ثغرة (P-19)…" className="w-64 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5" />
            <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5">
              <option value="all">كل الفئات</option>
              {Object.entries(d.categories).map(([k, v]) => (
                <option key={k} value={k}>
                  {k} · {v}
                </option>
              ))}
            </select>
            <select value={integ} onChange={(e) => setInteg(e.target.value as Integration | "all")} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5">
              <option value="all">كل أنماط الدمج</option>
              {Object.entries(d.labels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.t}
                </option>
              ))}
            </select>
            <span className="text-slate-500">
              {items.length} / {d.items.length}
            </span>
          </div>

          {Object.entries(d.categories)
            .filter(([k]) => items.some((i) => i.cat === k))
            .map(([k, v]) => (
              <Card key={k} title={`${k} · ${v}`}>
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {items
                    .filter((i) => i.cat === k)
                    .map((i) => (
                      <div key={i.n} className="rounded-xl border border-slate-800 bg-slate-950/40 p-2.5 text-xs">
                        <div className="flex items-start gap-2">
                          <span className="mono text-slate-600">#{i.n}</span>
                          <a href={i.url} target="_blank" rel="noreferrer noopener" className="flex-1 font-bold text-slate-100 hover:text-cyan-300">
                            {i.name}
                          </a>
                          {i.batch && <span className="rounded bg-slate-800 px-1 text-[10px] text-slate-400">د{i.batch}</span>}
                        </div>
                        <div className="mt-1 text-[11px] leading-relaxed text-slate-400">{i.desc}</div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {i.integration.map((g) => (
                            <span key={g} className={`rounded px-1.5 py-0.5 text-[10px] ring-1 ${d.labels[g]?.c ?? ""}`}>
                              {d.labels[g]?.t ?? g}
                            </span>
                          ))}
                          {i.binInstalled === true && <span className="rounded px-1.5 py-0.5 text-[10px] text-emerald-300 ring-1 ring-emerald-700/50">● CLI مثبّتة</span>}
                          {i.binInstalled === false && <span className="rounded px-1.5 py-0.5 text-[10px] text-slate-500 ring-1 ring-slate-700">○ CLI غير مثبّتة</span>}
                        </div>
                        {i.liveModules.length > 0 && (
                          <div className="mt-1 text-[10px] text-emerald-300">
                            🧩 {i.liveModules.map((m) => <span key={m} className="mono ml-1">{m}</span>)}
                          </div>
                        )}
                        {i.fixes?.length ? <div className="mt-0.5 text-[10px] text-amber-300/80">يعالج: {i.fixes.join(" · ")}</div> : null}
                        {i.install && (
                          <div className="mono mt-0.5 truncate text-[10px] text-slate-600" dir="ltr" title={i.install}>
                            $ {i.install}
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              </Card>
            ))}
        </>
      )}
    </main>
  );
}
