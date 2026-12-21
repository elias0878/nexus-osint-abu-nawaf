"use client";

import { useMemo, useState } from "react";
import { TYPE_COLORS, TYPE_ICONS } from "@/lib/detect";
import type { AliasRow, ArchiveProfileRow, ConnectionAccountRow, ConnectionItem, ConnectionsSummary } from "@/lib/intel-types";
import { ConnectionsTable, type ConnAction } from "./ConnectionsTable";
import { fmtNum } from "./ui";
import { fmtTs } from "@/lib/format";

function Avatar({ src, size = 28 }: { src?: string | null; size?: number }) {
  if (!src || !/^https?:\/\//i.test(src)) {
    return <span className="inline-block shrink-0 rounded-full bg-slate-800" style={{ width: size, height: size }} />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className="shrink-0 rounded-full bg-slate-800 object-cover"
      style={{ width: size, height: size }}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.display = "none";
      }}
    />
  );
}

function Pill({ children, tone }: { children: React.ReactNode; tone: "emerald" | "amber" | "violet" | "slate" }) {
  const cls =
    tone === "emerald"
      ? "bg-emerald-500/10 text-emerald-300 ring-emerald-600/30"
      : tone === "amber"
        ? "bg-amber-500/10 text-amber-300 ring-amber-600/30"
        : tone === "violet"
          ? "bg-violet-500/10 text-violet-300 ring-violet-600/30"
          : "bg-slate-500/10 text-slate-300 ring-slate-600/30";
  return <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ring-1 ${cls}`}>{children}</span>;
}

function AccountsTable({ rows }: { rows: ConnectionAccountRow[] }) {
  if (!rows.length) return <div className="text-xs text-slate-500">لا حسابات بقوائم متابعين بعد.</div>;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[560px] table-auto border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-slate-800 text-slate-500">
            <th className="p-1.5 text-right">المنصة</th>
            <th className="p-1.5 text-right">المعرّف</th>
            <th className="p-1.5">متابعون (مُجمَّعون / الكلي)</th>
            <th className="p-1.5">يتابع (مُجمَّعون / الكلي)</th>
            <th className="p-1.5">الثقة</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-900">
              <td className="p-1.5">{r.platform}</td>
              <td className="mono p-1.5" dir="ltr">
                {r.url ? (
                  <a href={r.url} target="_blank" rel="noreferrer noopener" className="text-cyan-300 hover:underline">
                    {r.handle}
                  </a>
                ) : (
                  r.handle
                )}
              </td>
              <td className="mono p-1.5 text-center">
                <span className="text-cyan-300">{fmtNum(r.followersListed)}</span> / {fmtNum(r.followersTotal)}
              </td>
              <td className="mono p-1.5 text-center">
                <span className="text-cyan-300">{fmtNum(r.followingListed)}</span> / {fmtNum(r.followingTotal)}
              </td>
              <td className="p-1.5 text-center">{r.corroborated ? <Pill tone="emerald">✓ مؤكّد</Pill> : <Pill tone="amber">غير مؤكّد</Pill>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ConnectionsPanel({ data, onAction }: { data: ConnectionsSummary; onAction: (a: ConnAction, rows: ConnectionItem[]) => Promise<void> | void }) {
  const all: ConnectionItem[] = useMemo(() => [...data.followers, ...data.following, ...(data.others ?? [])], [data.followers, data.following, data.others]);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ["متابِعون مسرودون", data.totals.followers],
          ["متابَعون مسرودون", data.totals.following + (data.totals.others ?? 0)],
          ["صلات مشتركة", data.totals.mutual],
          ["حسابات بشبكة", data.accounts.length],
        ].map(([l, v]) => (
          <div key={String(l)} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-center">
            <div className="mono text-lg font-bold text-cyan-300">{fmtNum(Number(v))}</div>
            <div className="text-[11px] text-slate-500">{String(l)}</div>
          </div>
        ))}
      </div>
      <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-2 text-[11px] text-slate-400">
        👥 المتابِعون والمتابَعون <b>جداول</b> داخل معلومات كل حساب — <b>لا تُضاف للخريطة</b>. اضغط أي حساب في الخريطة أو الجداول لرؤية قائمته، أو استخدم الجدول الموحّد أدناه. يمكن ترقية أي صف لكيان، أو تشغيل وحدات عليه، أو إضافته كهدف، أو فتح تحقيق جديد له.
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
        <div className="mb-2 text-xs font-bold text-slate-300">📊 تغطية الشبكة لكل حساب (المسرود / المعلن)</div>
        <AccountsTable rows={data.accounts} />
      </div>

      {data.mutual.length > 0 && (
        <div className="text-[11px] text-slate-500">⛓ الصلات المشتركة ({data.mutual.length}): حسابات تظهر في قوائم أكثر من حساب للهدف — مؤشر ترابط شبكي وليس دليل هوية قاطعاً.</div>
      )}
      <ConnectionsTable rows={all} onAction={onAction} title="📋 الجدول الموحّد لكل المتابِعين والمتابَعين" emptyHint="لم تُجمع قوائم متابعين/متابَعين بعد (المنصات المدعومة علناً: GitHub · Bluesky · Mastodon · Steam · GitLab · Keybase). إنستغرام وتيك توك وسناب لا تتيح القوائم بلا تسجيل دخول — تظهر الأعداد فقط." />
    </div>
  );
}

export function ArchivePanel({ rows }: { rows: ArchiveProfileRow[] }) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-bold text-cyan-300">🗄 ذاكرة الملفات الشخصية في الأرشيف ({rows.length})</div>
      {rows.map((r) => {
        const max = Math.max(1, ...r.followerTrend.map((t) => t.followers));
        return (
          <div key={r.entityId} className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/40 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <b className="mono text-slate-200" dir="ltr">
                {r.platform}:{r.handle}
              </b>
              {r.corroborated ? <Pill tone="emerald">✓ مؤكّد</Pill> : <Pill tone="amber">غير مؤكّد</Pill>}
              <span className="text-slate-500">
                {r.snapshots} لقطة · {r.sampled} مُحلَّلة
              </span>
              <span className="text-slate-500">
                {fmtTs(r.first, { time: false })} → {fmtTs(r.last, { time: false })}
              </span>
              {r.url && (
                <a href={r.url} target="_blank" rel="noreferrer noopener" className="mr-auto text-cyan-300 hover:underline">
                  فتح الملف ↗
                </a>
              )}
            </div>

            {r.followerTrend.length > 1 && (
              <div>
                <div className="mb-1 text-[10px] text-slate-500">📈 المتابعون عبر الزمن (من اللقطات الأرشيفية)</div>
                <div className="flex h-16 items-end gap-1 rounded bg-slate-950/60 p-1">
                  {r.followerTrend.map((t, i) => (
                    <div
                      key={i}
                      title={`${fmtTs(t.at, { time: false })}: ${fmtNum(t.followers)}`}
                      className="flex-1 rounded-t bg-cyan-500/40"
                      style={{ height: `${Math.max(6, Math.round((t.followers / max) * 56))}px` }}
                    />
                  ))}
                </div>
                <div className="mt-0.5 flex justify-between text-[10px] text-slate-600">
                  <span>{fmtNum(r.followerTrend[0].followers)}</span>
                  <span>{fmtNum(r.followerTrend[r.followerTrend.length - 1].followers)}</span>
                </div>
              </div>
            )}

            {r.names.length > 0 && (
              <div>
                <div className="text-[10px] text-slate-500">🪪 الأسماء عبر الزمن</div>
                <div className="flex flex-wrap gap-1">
                  {r.names.map((n) => (
                    <span key={n} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
                      {n}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {r.handles.length > 0 && (
              <div>
                <div className="text-[10px] text-slate-500">🏷 معرّفات سابقة/بديلة</div>
                <div className="flex flex-wrap gap-1">
                  {r.handles.map((h) => (
                    <span key={h} className="mono rounded bg-violet-500/10 px-1.5 py-0.5 text-violet-300" dir="ltr">
                      {h}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {r.avatarClusters.length > 0 && (
              <div>
                <div className="text-[10px] text-slate-500">
                  🖼 صور الملف المتميّزة بصرياً ({r.avatarClusters.length}) — كل صورة تمثّل بصمة dHash مختلفة
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.avatarClusters.map((c) => (
                    <div key={c.dhash} className="w-20 text-center">
                      <Avatar src={c.url} size={64} />
                      <div className="mt-0.5 text-[9px] text-slate-500">
                        {c.count} لقطة · {fmtTs(c.first, { time: false })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {r.bios.length > 0 && (
              <div>
                <div className="text-[10px] text-slate-500">📝 تطوّر السيرة الذاتية</div>
                <div className="space-y-1">
                  {r.bios.slice(0, 4).map((b, i) => (
                    <div key={i} className="rounded bg-slate-950/60 p-1.5 text-slate-400">
                      {b}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {r.timeline.length > 0 && (
              <details>
                <summary className="cursor-pointer text-[11px] text-slate-400">الخط الزمني للقطات ({r.timeline.length})</summary>
                <div className="mt-1 max-h-64 space-y-0.5 overflow-auto scroll-thin">
                  {r.timeline.map((t, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2 border-b border-slate-900 py-0.5 text-[11px]">
                      <span className="mono w-20 shrink-0 text-slate-500">{fmtTs(t.at, { time: false })}</span>
                      <span className="truncate text-slate-200">{t.name || "—"}</span>
                      {t.handle && (
                        <span className="mono text-violet-300" dir="ltr">
                          @{t.handle}
                        </span>
                      )}
                      {t.followers != null && <span className="mono text-cyan-300">{fmtNum(t.followers)} متابع</span>}
                      <a href={t.archive} target="_blank" rel="noreferrer noopener" className="mr-auto text-[10px] text-slate-500 hover:text-cyan-300">
                        اللقطة ↗
                      </a>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function AliasesPanel({ rows }: { rows: AliasRow[] }) {
  const [kind, setKind] = useState<"all" | AliasRow["kind"]>("all");
  const shown = rows.filter((r) => kind === "all" || r.kind === kind);
  const labels: Record<AliasRow["kind"], string> = {
    username: "معرّف",
    platform: "منصّة",
    historic: "سابق (أرشيف)",
    variant: "مشتق من الاسم",
  };
  return (
    <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-xs text-slate-200">🏷 الأسماء المستعارة والمعرّفات ({rows.length})</b>
        <select value={kind} onChange={(e) => setKind(e.target.value as "all" | AliasRow["kind"])} className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px]">
          <option value="all">الكل</option>
          {(Object.keys(labels) as AliasRow["kind"][]).map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
        <span className="mr-auto flex gap-2 text-[10px] text-slate-500">
          <Pill tone="emerald">✓ مؤكّد</Pill>
          <Pill tone="amber">غير مؤكّد</Pill>
        </span>
      </div>
      {shown.length === 0 && <div className="text-xs text-slate-500">لا معرّفات بهذا التصنيف.</div>}
      <div className="flex flex-wrap gap-1.5">
        {shown.slice(0, 200).map((a) => (
          <span
            key={`${a.kind}:${a.value}`}
            title={`${labels[a.kind]}${a.platform ? ` · ${a.platform}` : ""} · المصدر: ${a.source}`}
            className={`mono inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ring-1 ${
              a.kind === "historic"
                ? "bg-violet-500/10 text-violet-300 ring-violet-600/30"
                : a.corroborated
                  ? "bg-emerald-500/10 text-emerald-300 ring-emerald-600/30"
                  : "bg-amber-500/10 text-amber-300 ring-amber-600/30"
            }`}
            dir="ltr"
          >
            {a.value}
            {a.platform && <span className="text-[9px] opacity-60">{a.platform}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
