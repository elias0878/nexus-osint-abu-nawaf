"use client";

// جدول المتابِعين والمتابَعين: بحث + فرز + ترقيم صفحات + تحديد متعدد + إجراءات لكل صف.
// الصلات لا تُرسم في الخريطة؛ تظهر هنا داخل معلومات الحساب، ويمكن ترقية أي صف لكيان أو تشغيل وحدات عليه.
import { useMemo, useState } from "react";
import { TYPE_COLORS, TYPE_ICONS, TYPE_LABELS } from "@/lib/detect";
import type { ConnectionItem } from "@/lib/intel-types";

export type ConnAction = "promote" | "run" | "seed" | "newinv" | "select";

const KIND_LABEL: Record<ConnectionItem["kind"], string> = { follower: "متابِع", following: "يتابعه", connection: "صلة" };
const KIND_TONE: Record<ConnectionItem["kind"], string> = {
  follower: "bg-cyan-500/10 text-cyan-300 ring-cyan-600/30",
  following: "bg-violet-500/10 text-violet-300 ring-violet-600/30",
  connection: "bg-slate-500/10 text-slate-300 ring-slate-600/30",
};

type SortKey = "value" | "name" | "platform" | "kind" | "mutual";
type Side = "all" | "follower" | "following" | "connection" | "mutual";

function Avatar({ src }: { src?: string | null }) {
  if (!src || !/^https?:\/\//i.test(src)) return <span className="inline-block h-7 w-7 shrink-0 rounded-full bg-slate-800" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className="h-7 w-7 shrink-0 rounded-full bg-slate-800 object-cover"
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
      }}
    />
  );
}

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export function ConnectionsTable({
  rows,
  onAction,
  title,
  emptyHint,
  defaultPageSize = 25,
}: {
  rows: ConnectionItem[];
  onAction: (action: ConnAction, rows: ConnectionItem[]) => Promise<void> | void;
  title?: React.ReactNode;
  emptyHint?: string;
  defaultPageSize?: number;
}) {
  const [side, setSide] = useState<Side>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "mutual", dir: -1 });
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string>("");
  const [copied, setCopied] = useState<string>("");

  // عدد الحسابات المؤكّدة التي يظهر فيها نفس الحساب (بغضّ النظر عن الاتجاه)
  const mutualCount = useMemo(() => {
    const m = new Map<string, Set<number>>();
    for (const r of rows) {
      const k = `${r.type}:${r.value.toLowerCase()}`;
      const s = m.get(k) ?? new Set<number>();
      for (const p of r.parents) s.add(p.id);
      m.set(k, s);
    }
    return (r: ConnectionItem) => m.get(`${r.type}:${r.value.toLowerCase()}`)?.size ?? r.parents.length;
  }, [rows]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      follower: rows.filter((r) => r.kind === "follower").length,
      following: rows.filter((r) => r.kind === "following").length,
      connection: rows.filter((r) => r.kind === "connection").length,
      mutual: rows.filter((r) => mutualCount(r) >= 2).length,
    }),
    [rows, mutualCount],
  );

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const base = rows.filter(
      (r) =>
        (side === "all" || (side === "mutual" ? mutualCount(r) >= 2 : r.kind === side)) &&
        (!ql || r.value.toLowerCase().includes(ql) || r.name.toLowerCase().includes(ql) || r.source.toLowerCase().includes(ql)),
    );
    const val = (r: ConnectionItem): string | number =>
      sort.k === "mutual" ? mutualCount(r) : sort.k === "name" ? r.name.toLowerCase() : sort.k === "platform" ? r.source.toLowerCase() : sort.k === "kind" ? r.kind : r.value.toLowerCase();
    return [...base].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return c * sort.dir || a.value.localeCompare(b.value);
    });
  }, [rows, side, q, sort, mutualCount]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const pageRows = filtered.slice(cur * pageSize, cur * pageSize + pageSize);
  const selectedRows = rows.filter((r) => sel.has(r.key));

  const run = async (a: ConnAction, rs: ConnectionItem[], tag: string) => {
    if (!rs.length) return;
    setBusy(tag);
    try {
      await onAction(a, rs);
    } finally {
      setBusy("");
    }
  };
  const copy = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tag);
      setTimeout(() => setCopied(""), 1200);
    } catch {
      /* ignore */
    }
  };
  const exportCsv = (rs: ConnectionItem[]) => {
    const head = ["username", "name", "platform", "relation", "type", "mutual", "accounts", "url"];
    const body = rs.map((r) => [r.value, r.name, r.source, KIND_LABEL[r.kind], r.type, mutualCount(r), r.parents.map((p) => `${p.platform}:${p.handle}`).join(" | "), r.url ?? ""].map(csvCell).join(","));
    const blob = new Blob([`\ufeff${head.join(",")}\n${body.join("\n")}`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `connections-${Date.now()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const th = (k: SortKey, label: string) => (
    <th className="cursor-pointer select-none p-1.5 text-right hover:text-cyan-300" onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : k === "mutual" ? -1 : 1 }))}>
      {label} {sort.k === k ? (sort.dir === 1 ? "▲" : "▼") : ""}
    </th>
  );
  const toggle = (k: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => sel.has(r.key));

  const btn = "rounded border border-slate-700 px-1.5 py-0.5 text-[10px] hover:border-cyan-500 disabled:opacity-40";

  return (
    <div className="space-y-2">
      {title && <div className="text-xs font-bold text-slate-300">{title}</div>}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <div className="flex overflow-hidden rounded-lg border border-slate-700">
          {(
            [
              ["all", `الكل (${counts.all})`],
              ["follower", `👥 متابِعون (${counts.follower})`],
              ["following", `➡ يتابعهم (${counts.following})`],
              ...(counts.connection ? ([["connection", `🔗 صلات (${counts.connection})`]] as const) : []),
              ["mutual", `⛓ مشتركة (${counts.mutual})`],
            ] as [Side, string][]
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => {
                setSide(k);
                setPage(0);
              }}
              className={`px-2.5 py-1 ${side === k ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400 hover:bg-slate-900"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          placeholder="🔎 بحث باسم المستخدم أو الاسم أو المنصة…"
          className="w-60 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1"
        />
        <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} className="rounded border border-slate-700 bg-slate-950 px-1 py-1">
          {[10, 25, 50, 100, 250].map((n) => (
            <option key={n} value={n}>
              {n} / صفحة
            </option>
          ))}
        </select>
        <button onClick={() => exportCsv(filtered)} className={btn} disabled={!filtered.length}>
          ⬇ CSV ({filtered.length})
        </button>
        <span className="mr-auto text-slate-500">{filtered.length} نتيجة</span>
      </div>

      {sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-cyan-800/50 bg-cyan-950/20 px-2 py-1.5 text-[11px]">
          <b className="text-cyan-300">{sel.size} محدد:</b>
          <button className={btn} disabled={!!busy} onClick={() => run("promote", selectedRows, "bulk-promote")}>⬆ ترقية لكيانات</button>
          <button className={btn} disabled={!!busy} onClick={() => run("run", selectedRows, "bulk-run")}>▶ تشغيل وحدات</button>
          <button className={btn} disabled={!!busy} onClick={() => run("seed", selectedRows, "bulk-seed")}>🌱 إضافة كأهداف</button>
          <button className={btn} onClick={() => copy(selectedRows.map((r) => r.value).join("\n"), "bulk")}>{copied === "bulk" ? "✓ نُسخ" : "⧉ نسخ المعرّفات"}</button>
          <button className={btn} onClick={() => exportCsv(selectedRows)}>⬇ CSV</button>
          <button className={btn} onClick={() => setSel(new Set())}>✕ إلغاء التحديد</button>
          {busy && <span className="text-slate-400">جارٍ التنفيذ…</span>}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-800 py-6 text-center text-[11px] text-slate-500">{emptyHint ?? "لا قوائم متابعين/متابَعين لهذا الحساب بعد."}</div>
      ) : (
        <div className="scroll-thin overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full min-w-[760px] table-auto border-collapse text-[11px]">
            <thead className="bg-slate-900/70 text-slate-500">
              <tr>
                <th className="w-6 p-1.5">
                  <input
                    type="checkbox"
                    checked={allOnPage}
                    onChange={() =>
                      setSel((s) => {
                        const n = new Set(s);
                        for (const r of pageRows) {
                          if (allOnPage) n.delete(r.key);
                          else n.add(r.key);
                        }
                        return n;
                      })
                    }
                    className="accent-cyan-400"
                  />
                </th>
                <th className="w-8 p-1.5" />
                {th("value", "اسم المستخدم")}
                {th("name", "اسم الحساب")}
                {th("platform", "المنصة")}
                {th("kind", "العلاقة")}
                {th("mutual", "مشترك")}
                <th className="p-1.5 text-right">الحالة</th>
                <th className="p-1.5 text-right">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => {
                const mc = mutualCount(r);
                return (
                  <tr key={r.key} className={`border-t border-slate-900 hover:bg-slate-900/50 ${sel.has(r.key) ? "bg-cyan-500/5" : ""}`}>
                    <td className="p-1.5 text-center">
                      <input type="checkbox" checked={sel.has(r.key)} onChange={() => toggle(r.key)} className="accent-cyan-400" />
                    </td>
                    <td className="p-1.5">
                      <Avatar src={r.avatar} />
                    </td>
                    <td className="mono max-w-[220px] truncate p-1.5" dir="ltr" title={r.value}>
                      <span style={{ color: TYPE_COLORS[r.type] }}>{TYPE_ICONS[r.type]}</span>{" "}
                      {r.url ? (
                        <a href={r.url} target="_blank" rel="noreferrer noopener" className="text-cyan-300 hover:underline">
                          {r.value}
                        </a>
                      ) : (
                        r.value
                      )}
                    </td>
                    <td className="max-w-[200px] truncate p-1.5 text-slate-300" title={r.name}>
                      {r.name || <span className="text-slate-600">—</span>}
                    </td>
                    <td className="p-1.5 text-slate-400" title={TYPE_LABELS[r.type] ?? r.type}>
                      {r.source}
                    </td>
                    <td className="p-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] ring-1 ${KIND_TONE[r.kind]}`}>{KIND_LABEL[r.kind]}</span>
                    </td>
                    <td className="p-1.5 text-center" title={r.parents.map((p) => `${p.platform}:${p.handle}`).join("\n")}>
                      {mc >= 2 ? <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-300">{mc}×</span> : <span className="text-slate-600">1</span>}
                    </td>
                    <td className="p-1.5 text-[10px]">
                      {r.promoted ? <span className="text-emerald-300">● كيان في الخريطة</span> : r.entityId ? <span className="text-amber-300">● كيان صلة (مخفي)</span> : <span className="text-slate-500">○ صف جدول</span>}
                    </td>
                    <td className="p-1.5">
                      <div className="flex flex-wrap gap-1">
                        {r.url && (
                          <a href={r.url} target="_blank" rel="noreferrer noopener" className={btn} title="فتح الحساب على المنصة">
                            ↗
                          </a>
                        )}
                        <button className={btn} title="نسخ اسم المستخدم" onClick={() => copy(r.value, r.key)}>
                          {copied === r.key ? "✓" : "⧉"}
                        </button>
                        {r.promoted && r.entityId ? (
                          <button className={btn} title="تحديد الكيان وعرض تفاصيله" onClick={() => run("select", [r], r.key + "s")}>
                            🎯
                          </button>
                        ) : (
                          <button className={btn} disabled={!!busy} title="ترقية لكيان (يظهر في الخريطة ويمكن تشغيل الوحدات عليه)" onClick={() => run("promote", [r], r.key + "p")}>
                            {busy === r.key + "p" ? "…" : "⬆ ترقية"}
                          </button>
                        )}
                        <button className={btn} disabled={!!busy} title="تشغيل وحدات على هذا الحساب" onClick={() => run("run", [r], r.key + "r")}>
                          {busy === r.key + "r" ? "…" : "▶ وحدات"}
                        </button>
                        <button className={btn} disabled={!!busy} title="إضافة كهدف (بذرة) في هذا التحقيق — يُعالَج كاملاً" onClick={() => run("seed", [r], r.key + "b")}>
                          🌱
                        </button>
                        <button className={btn} disabled={!!busy} title="فتح تحقيق جديد مستقل لهذا الحساب" onClick={() => run("newinv", [r], r.key + "n")}>
                          ＋تحقيق
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-1 text-[11px]">
          <button className={btn} disabled={cur === 0} onClick={() => setPage(0)}>⏮</button>
          <button className={btn} disabled={cur === 0} onClick={() => setPage(cur - 1)}>‹ السابق</button>
          <span className="px-2 text-slate-400">
            صفحة {cur + 1} / {pages}
          </span>
          <button className={btn} disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>التالي ›</button>
          <button className={btn} disabled={cur >= pages - 1} onClick={() => setPage(pages - 1)}>⏭</button>
        </div>
      )}
    </div>
  );
}
