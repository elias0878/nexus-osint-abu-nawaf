// P-14: وسم التصدير (partial|final + نسبة + ختم + إخطار الحذف) · P-09: بصمة الإعدادات · P-28: مراجعة ما بعد التشغيل (PIR) · تقرير قابل للطباعة
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { edges, entities, investigations, logs, results } from "@/db/schema";
import { classifyError, fingerprint, fmtDuration, fmtIsoUtc, fmtTs } from "@/lib/format";
import { computeCounts, computeKpis, computeModuleHealth } from "@/lib/metrics";
import { RETENTION, type Retention } from "@/lib/roles";
import { TYPE_LABELS } from "@/lib/detect";
import { resolveOptions, type InvOptions } from "@/lib/types";
import { buildSummary, summaryToMarkdown } from "./summary";
import { MODULE_MAP } from "./registry";

export async function loadInvBundle(id: number) {
  const inv = await db.select().from(investigations).where(eq(investigations.id, id)).limit(1);
  if (!inv.length) return null;
  const [ents, eds, res, lg] = await Promise.all([
    db.select().from(entities).where(eq(entities.investigationId, id)).orderBy(asc(entities.id)),
    db.select().from(edges).where(eq(edges.investigationId, id)),
    db.select().from(results).where(eq(results.investigationId, id)).orderBy(asc(results.id)),
    db.select().from(logs).where(eq(logs.investigationId, id)).orderBy(asc(logs.id)),
  ]);
  return { inv: inv[0], ents, eds, res, lg };
}

type Bundle = NonNullable<Awaited<ReturnType<typeof loadInvBundle>>>;

/** P-14: وسم داخل الأرشيف */
export function buildWatermark(b: Bundle) {
  const c = computeCounts(b.ents);
  const total = c.visible || 1;
  const finished = ["done", "stopped", "error"].includes(b.inv.status);
  const pct = Math.round(((c.done + c.leaf + c.skipped + c.error) / total) * 1000) / 10;
  const ret = (b.inv.retention as Retention) ?? "temporary";
  const snap = (b.inv.configSnapshot ?? {}) as { fingerprint?: string; options?: unknown };
  return {
    status: b.inv.status === "done" && c.pending === 0 && c.running === 0 ? "final" : "partial",
    investigation_status: b.inv.status,
    completion_pct: finished && c.pending === 0 ? 100 : pct,
    pending: c.pending,
    running: c.running,
    exported_at_utc: fmtIsoUtc(new Date()),
    exported_at_local: fmtTs(new Date()),
    retention: ret,
    retention_label: RETENTION[ret]?.label ?? ret,
    auto_delete_at: b.inv.expiresAt ? fmtIsoUtc(b.inv.expiresAt) : null,
    auto_delete_notice: b.inv.expiresAt
      ? `⚠ هذا التحقيق سيُحذف تلقائياً من المنصة في ${fmtTs(b.inv.expiresAt)} (${RETENTION[ret]?.label}). هذا الأرشيف هو النسخة الباقية.`
      : ret === "archive"
        ? "أرشيفي دائم — لا حذف تلقائي."
        : "التحقيق ما زال يعمل — لا موعد حذف قبل الاكتمال.",
    config_fingerprint: snap.fingerprint ?? fingerprint(b.inv.options),
    current_config_fingerprint: fingerprint(b.inv.options),
    config_drift: Boolean(snap.fingerprint && snap.fingerprint !== fingerprint(resolveOptions(b.inv.options as Partial<InvOptions>))),
    owner: b.inv.owner,
  };
}

export function watermarkBanner(w: ReturnType<typeof buildWatermark>): string {
  return [
    `> **حالة التصدير: ${w.status === "final" ? "✅ نهائي (final)" : `⚠ غير مكتمل (partial) — ${w.completion_pct}%`}**`,
    `> الختم الزمني: ${w.exported_at_local} · ${w.exported_at_utc}`,
    `> بصمة الإعدادات: \`${w.config_fingerprint}\`${w.config_drift ? " (عُدّلت الإعدادات أثناء التشغيل)" : ""} · المالك: ${w.owner}`,
    `> ${w.auto_delete_notice}`,
    "",
  ].join("\n");
}

/** P-28: مراجعة ما بعد التشغيل */
export function buildPir(b: Bundle) {
  const c = computeCounts(b.ents);
  const health = computeModuleHealth(b.res);
  const kpis = computeKpis(b.inv, b.ents, b.res, resolveOptions(b.inv.options as Partial<InvOptions>).verifiedThreshold);
  const errs = b.res.filter((r) => !r.ok);
  const byCode = new Map<string, { code: string; human: string; kind: string; count: number; modules: Set<string> }>();
  for (const r of errs) {
    const cl = classifyError(r.error);
    const k = cl.code;
    if (!byCode.has(k)) byCode.set(k, { code: k, human: cl.human, kind: r.errorKind ?? cl.kind, count: 0, modules: new Set() });
    const x = byCode.get(k)!;
    x.count++;
    x.modules.add(r.module);
  }
  const repeated = Array.from(byCode.values())
    .filter((x) => x.count >= 2)
    .sort((a, b) => b.count - a.count)
    .map((x) => ({ ...x, modules: Array.from(x.modules) }));
  const worked = health.filter((h) => h.status === "productive").map((h) => ({ module: h.module, name: MODULE_MAP.get(h.module)?.name ?? h.module, runs: h.runs, successRate: h.successRate, productive: h.productive }));
  const failed = health
    .filter((h) => ["failed", "blocked", "unavailable"].includes(h.status))
    .map((h) => ({ module: h.module, name: MODULE_MAP.get(h.module)?.name ?? h.module, runs: h.runs, errors: h.errors, successRate: h.successRate, status: h.status, blocked: h.blocked, unavailable: h.unavailable, failed: h.failed }));
  const slowest = [...health].sort((a, b) => b.avgMs - a.avgMs).slice(0, 5).map((h) => ({ module: h.module, avgMs: h.avgMs, maxMs: h.maxMs }));
  const stats = (b.inv.stats ?? {}) as Record<string, number>;
  const excluded = {
    below_threshold: stats._dropped ?? 0,
    platform_suggestions: stats._suggestions ?? 0,
    ignored_by_analyst: c.ignored,
    depth_limit: c.leaf,
    policy_errors: kpis.errorsByKind.policy,
    orphans: c.orphans,
  };
  const lessons: string[] = [];
  if (kpis.errorsByKind.transient > 5) lessons.push(`تكررت الأخطاء المؤقتة (${kpis.errorsByKind.transient}) — خفّض التوازي أو زد مهلة الوحدة.`);
  if (kpis.errorsByKind.final > 5) lessons.push(`أخطاء نهائية متعددة (${kpis.errorsByKind.final}) — راجع الوحدات الفاشلة واستبعدها في القالب القادم.`);
  if (excluded.platform_suggestions) lessons.push(`استُبعد ${excluded.platform_suggestions} اقتراح منصة تلقائياً (P-19) — تأكد أنها ليست صلات حقيقية.`);
  if (c.leaf > 20) lessons.push(`${c.leaf} عنصراً توقّف عند سقف العمق — زد العمق إن كان التوسع مطلوباً، أو شغّلها يدوياً بالاختيار.`);
  if (kpis.quality.label === "ضعيفة") lessons.push("جودة النتائج ضعيفة — جرّب «صارم» أو أضف معرّفات مؤكّدة يدوياً لتغذية البصمة المرجعية.");
  if (kpis.confirmedRatio < 15 && c.identity > 10) lessons.push(`نسبة المؤكّد منخفضة (${kpis.confirmedRatio}%) — النتائج أغلبها تطابق أسماء.`);
  if (!lessons.length) lessons.push("لا ملاحظات حرجة — التشغيل ضمن المعايير.");
  const timeline = (b.inv.timeline ?? []) as { at: string; event: string; detail?: string }[];
  return {
    investigation: { id: b.inv.id, seed: b.inv.seed, type: b.inv.seedType, status: b.inv.status, owner: b.inv.owner },
    kpis,
    totals: c,
    worked,
    failed,
    repeated_errors: repeated,
    excluded,
    slowest,
    timeline,
    lessons,
    generated_at: fmtIsoUtc(new Date()),
  };
}

export function pirToMarkdown(p: ReturnType<typeof buildPir>): string {
  const L: string[] = [];
  L.push(`# مراجعة ما بعد التشغيل (PIR) — تحقيق #${p.investigation.id}`, "", `- الهدف: \`${p.investigation.seed}\` (${TYPE_LABELS[p.investigation.type] ?? p.investigation.type}) · الحالة: ${p.investigation.status} · المالك: ${p.investigation.owner}`, `- وُلّدت: ${p.generated_at}`, "");
  L.push("## مؤشرات القيادة (KPIs)", "", `| المؤشر | القيمة |`, `|---|---|`, `| الزمن الكلي | ${fmtDuration(p.kpis.totalMs)} |`, `| نسبة التشغيلات المنتجة | ${p.kpis.moduleSuccessRate}% |`, `| الجودة | ${p.kpis.quality.label} (عالية ${p.kpis.quality.high} · متوسطة ${p.kpis.quality.medium} · ضعيفة ${p.kpis.quality.low}) |`, `| نسبة المؤكّد | ${p.kpis.confirmedRatio}% |`, `| أعلى 3 مصادر | ${p.kpis.topSources.map((s) => `${s.module} (${s.entities})`).join(" · ") || "—"} |`, "");
  L.push("## ما كان منتجاً", "", ...(p.worked.length ? p.worked.map((w) => `- ✅ ${w.name} — ${w.productive}/${w.runs} منتج · ${w.successRate}%`) : ["- —"]), "");
  L.push("## مصادر غير متاحة/محجوبة/فاشلة", "", ...(p.failed.length ? p.failed.map((w) => `- ⛔ ${w.name} — ${w.status} · محجوب ${w.blocked} · غير متاح ${w.unavailable} · فاشل ${w.failed}`) : ["- —"]), "");
  L.push("## ما تكرر", "", ...(p.repeated_errors.length ? p.repeated_errors.map((r) => `- ↻ [${r.code}] ${r.human} ×${r.count} (${r.kind}) — ${r.modules.join("، ")}`) : ["- —"]), "");
  L.push("## ما استُبعد", "", `- دون عتبة الصلة: ${p.excluded.below_threshold}`, `- اقتراحات منصة: ${p.excluded.platform_suggestions}`, `- أهملها المحلل: ${p.excluded.ignored_by_analyst}`, `- سقف العمق: ${p.excluded.depth_limit}`, `- أخطاء سياسة: ${p.excluded.policy_errors}`, `- عقد يتيمة: ${p.excluded.orphans}`, "");
  L.push("## الأبطأ", "", ...p.slowest.map((s) => `- ${s.module}: متوسط ${fmtDuration(s.avgMs)} · أقصى ${fmtDuration(s.maxMs)}`), "");
  L.push("## الخط الزمني", "", ...p.timeline.map((t) => `- ${fmtTs(t.at)} — ${t.event}${t.detail ? `: ${t.detail}` : ""}`), "");
  L.push("## الدروس المستفادة", "", ...p.lessons.map((l) => `- ${l}`), "");
  return L.join("\n");
}

/** تقرير HTML قابل للطباعة (P-28) بخط عربي وبلا موارد خارجية */
export async function buildPrintableReport(id: number): Promise<string | null> {
  const b = await loadInvBundle(id);
  if (!b) return null;
  const s = await buildSummary(id);
  const w = buildWatermark(b);
  const pir = buildPir(b);
  const md = `${watermarkBanner(w)}\n${s ? summaryToMarkdown(s) : ""}\n\n---\n\n${pirToMarkdown(pir)}`;
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // تحويل Markdown مبسّط (عناوين/جداول/قوائم/اقتباس/كود)
  const lines = md.split("\n");
  const html: string[] = [];
  let inTable = false;
  let inList = false;
  const inline = (t: string) =>
    esc(t)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2">$1</a>')
      .replace(/_\((.+?)\)_/g, "<i>($1)</i>");
  for (const ln of lines) {
    if (/^\|/.test(ln)) {
      if (/^\|[-| ]+\|$/.test(ln)) continue;
      if (!inTable) {
        html.push("<table>");
        inTable = true;
      }
      html.push(`<tr>${ln.split("|").slice(1, -1).map((c) => `<td>${inline(c.trim())}</td>`).join("")}</tr>`);
      continue;
    } else if (inTable) {
      html.push("</table>");
      inTable = false;
    }
    if (/^\s*- /.test(ln)) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inline(ln.replace(/^\s*- /, ""))}</li>`);
      continue;
    } else if (inList) {
      html.push("</ul>");
      inList = false;
    }
    if (/^# /.test(ln)) html.push(`<h1>${inline(ln.slice(2))}</h1>`);
    else if (/^## /.test(ln)) html.push(`<h2>${inline(ln.slice(3))}</h2>`);
    else if (/^> /.test(ln)) html.push(`<div class="wm">${inline(ln.slice(2))}</div>`);
    else if (/^---$/.test(ln)) html.push('<hr class="pb">');
    else if (ln.trim()) html.push(`<p>${inline(ln)}</p>`);
  }
  if (inTable) html.push("</table>");
  if (inList) html.push("</ul>");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>NEXUS #${id} — ${esc(b.inv.seed)}</title>
<style>
body{font-family:"Noto Naskh Arabic","Segoe UI",Tahoma,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#111;line-height:1.7}
h1{font-size:22px;border-bottom:3px solid #0891b2;padding-bottom:6px}h2{font-size:17px;margin-top:22px;color:#0e7490}
table{border-collapse:collapse;width:100%;font-size:12px;margin:8px 0}td{border:1px solid #ccc;padding:4px 6px}tr:first-child td{background:#f1f5f9;font-weight:bold}
code{background:#f1f5f9;padding:0 4px;border-radius:3px;direction:ltr;unicode-bidi:embed}
.wm{background:${w.status === "final" ? "#ecfdf5" : "#fffbeb"};border-inline-start:4px solid ${w.status === "final" ? "#059669" : "#d97706"};padding:4px 10px;font-size:13px}
.stamp{position:fixed;top:40%;left:10%;font-size:90px;color:rgba(217,119,6,.08);transform:rotate(-25deg);pointer-events:none;font-weight:900}
.toolbar{position:sticky;top:0;background:#fff;padding:6px 0;border-bottom:1px solid #eee;margin-bottom:10px}
@media print{.toolbar{display:none}.pb{page-break-after:always;border:0}a{color:#111;text-decoration:none}}
</style></head><body>${w.status === "partial" ? '<div class="stamp">غير مكتمل</div>' : ""}<div class="toolbar"><button onclick="print()">🖨 طباعة / حفظ PDF</button></div>${html.join("\n")}</body></html>`;
}
