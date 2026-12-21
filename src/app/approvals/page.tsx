"use client";
// P-04/P-10: طابور الموافقات للأدوات المُبوَّبة (gated tools) — الاعتماد للمشرف T3/القيادة
import Link from "next/link";
import { useEffect, useState } from "react";
import RoleBar from "@/components/RoleBar";
import { Card, askConfirm } from "@/components/ui";
import { api, useCan, useRole } from "@/lib/client";
import { fmtCountdown, fmtTs } from "@/lib/format";
import { ACTION_LABELS, GATED_TOOLS, ROLES, type ActionId } from "@/lib/roles";
import type { ApprovalDTO } from "@/lib/types";

const ST: Record<string, { t: string; c: string }> = {
  pending: { t: "⏳ معلّق", c: "text-amber-300 ring-amber-600/50" },
  approved: { t: "✅ مُعتمد ونُفّذ", c: "text-emerald-300 ring-emerald-600/50" },
  rejected: { t: "✕ مرفوض", c: "text-rose-300 ring-rose-600/50" },
  failed: { t: "⚠ فشل التنفيذ", c: "text-rose-300 ring-rose-600/50" },
};
const SLA_MS = 3600_000; // T3: موافقة ≤ ساعة

export default function ApprovalsPage() {
  const [role, user] = useRole();
  const [rows, setRows] = useState<ApprovalDTO[]>([]);
  const [filter, setFilter] = useState("pending");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const canApprove = useCan("approve");

  const load = async () => {
    const r = await api<ApprovalDTO[]>(`/api/approvals${filter === "all" ? "" : `?status=${filter}`}`);
    if (r.ok && Array.isArray(r.data)) setRows(r.data);
  };
  useEffect(() => {
    const t0 = setTimeout(load, 0);
    const t = setInterval(() => {
      void load();
      setNow(Date.now());
    }, 6000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const decide = async (a: ApprovalDTO, decision: "approve" | "reject") => {
    let reason = "";
    const label = `«${ACTION_LABELS[a.action as ActionId] ?? a.action}»${a.investigationId ? ` على #${a.investigationId}` : ""}`;
    if (decision === "reject") {
      if (!(await askConfirm(`رفض طلب ${label}؟ يُسجَّل الرفض في الخط الزمني.`, { title: "رفض الطلب", danger: true, confirmLabel: "✕ رفض" }))) return;
      reason = "رُفض من شاشة الموافقات";
    } else if (!(await askConfirm(`اعتماد وتنفيذ ${label}؟ يُنفَّذ فوراً.`, { title: "اعتماد الطلب", confirmLabel: "✓ اعتماد وتنفيذ" }))) return;
    setBusy(a.id);
    const r = await api<{ result?: unknown; error?: string }>("/api/approvals", { body: { id: a.id, decision, reason } });
    setBusy(null);
    setMsg(r.ok ? `${decision === "approve" ? "✅ اعتُمد ونُفّذ" : "✕ رُفض"} الطلب #${a.id}` : `⚠ ${r.data.error ?? "فشل"}`);
    void load();
  };

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/" className="text-lg font-black text-cyan-300">
          ◈ NEXUS
        </Link>
        <h1 className="text-base font-bold text-slate-200">✅ طابور الموافقات</h1>
        <div className="mr-auto">
          <RoleBar />
        </div>
      </header>

      <Card title="ما هذا؟" hint="نمط SamiGPT gated tools">
        <p className="text-xs leading-relaxed text-slate-400">
          الإجراءات الحدّية ({GATED_TOOLS.map((g) => ACTION_LABELS[g]).join(" · ")}) لا تُنفَّذ مباشرة لمن لا يملك صلاحية القرار؛ تُرسَل إلى هذا الطابور ويعتمدها
          المشرف (T3) أو القيادة خلال SLA ساعة. كل قرار يُسجَّل في الخط الزمني للتحقيق باسم المنفّذ.
        </p>
        <div className="mt-2 text-xs">
          دورك: <b className="text-violet-300">{ROLES.find((r) => r.id === role)?.name}</b> {user && <>· {user}</>} ·{" "}
          {canApprove ? <span className="text-emerald-300">تملك صلاحية الاعتماد</span> : <span className="text-amber-300">لا تملك صلاحية الاعتماد — للعرض فقط</span>}
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-1 text-xs">
        {[
          ["pending", "معلّقة"],
          ["approved", "مُعتمدة"],
          ["rejected", "مرفوضة"],
          ["failed", "فشلت"],
          ["all", "الكل"],
        ].map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`rounded-lg px-3 py-1.5 ring-1 ${filter === k ? "bg-cyan-500/20 text-cyan-300 ring-cyan-600/50" : "text-slate-400 ring-slate-800"}`}>
            {l}
          </button>
        ))}
        {msg && <span className="mr-3 text-slate-300">{msg}</span>}
      </div>

      {!rows.length ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-500">لا طلبات</div>
      ) : (
        <div className="space-y-2">
          {rows.map((a) => {
            const st = ST[a.status] ?? { t: a.status, c: "text-slate-400 ring-slate-700" };
            const age = now - new Date(a.createdAt).getTime();
            const overdue = a.status === "pending" && age > SLA_MS;
            return (
              <div key={a.id} className={`rounded-xl border bg-slate-900/40 p-3 text-xs ${overdue ? "border-rose-700/60" : "border-slate-800"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono text-slate-600">#{a.id}</span>
                  <b className="text-slate-100">{ACTION_LABELS[a.action as ActionId] ?? a.action}</b>
                  <span className={`rounded px-1.5 py-0.5 ring-1 ${st.c}`}>{st.t}</span>
                  {a.investigationId && (
                    <Link href={`/inv/${a.investigationId}`} className="mono text-cyan-300 hover:underline" dir="ltr">
                      #{a.investigationId} {a.seed}
                    </Link>
                  )}
                  <span className="text-slate-500">
                    طلبه <b className="text-slate-300">{a.requestedBy}</b> · {fmtTs(a.createdAt, { seconds: false })}
                  </span>
                  {a.status === "pending" && (
                    <span className={overdue ? "font-bold text-rose-300" : "text-slate-500"}>
                      {overdue ? "⛔ تجاوز SLA الساعة" : `SLA: ${fmtCountdown(new Date(new Date(a.createdAt).getTime() + SLA_MS), now)}`}
                    </span>
                  )}
                </div>
                {a.reason && <div className="mt-1 text-slate-400">السبب: {a.reason}</div>}
                {a.payload && Object.keys(a.payload).length > 0 && (
                  <div className="mono mt-1 truncate text-[10px] text-slate-600" dir="ltr">
                    {JSON.stringify(a.payload).slice(0, 300)}
                  </div>
                )}
                {a.status !== "pending" && (
                  <div className="mt-1 text-slate-500">
                    قرار {a.resolvedBy ?? "—"} · {fmtTs(a.resolvedAt)} {a.result && <>· {a.result}</>}
                  </div>
                )}
                {a.status === "pending" && canApprove && (
                  <div className="mt-2 flex gap-2">
                    <button disabled={busy === a.id} onClick={() => decide(a, "approve")} className="rounded-lg bg-emerald-500 px-3 py-1 font-bold text-slate-950 disabled:opacity-40">
                      ✅ اعتماد وتنفيذ
                    </button>
                    <button disabled={busy === a.id} onClick={() => decide(a, "reject")} className="rounded-lg border border-rose-700 px-3 py-1 text-rose-300 disabled:opacity-40">
                      ✕ رفض
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
