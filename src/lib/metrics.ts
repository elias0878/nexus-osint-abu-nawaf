// P-17: مصدر أرقام واحد (single source of truth) — دوال نقية تُستخدم في الخادم (الخلاصة/التصدير/المقاييس) والواجهة (التبويبات)
// P-11: صحة الوحدات · P-27: مؤشرات القيادة · P-03: التقدّم وETA

import { DEFAULT_VERIFIED_THRESHOLD, isVerifiedEntity } from "./types";
import type { ModuleOutcome } from "./engine/types";

export interface CountableEntity {
  id: number;
  type: string;
  status: string;
  ignored: boolean;
  depth: number;
  confidence: number;
  data: Record<string, unknown>;
}

export const isConnectionEnt = (e: { data: Record<string, unknown> }) => e.data?.origin === "friend";
export const isMediaEnt = (e: CountableEntity) => e.type === "image" && !e.ignored && !isConnectionEnt(e);
export const isOrphanEnt = (e: CountableEntity) => Boolean(e.data?.orphan) && !e.ignored;

export interface InvCounts {
  total: number;
  visible: number;
  identity: number;
  connections: number;
  media: number;
  ignored: number;
  pending: number;
  running: number;
  done: number;
  leaf: number;
  skipped: number;
  error: number;
  orphans: number;
  confirmed: number;
  suggestions: number;
  byType: Record<string, number>;
  maxDepthReached: number;
  /** P-18: أعداد صريحة للتصنيفات */
  collect: { contacts: number; media: number; archive: number; search: number; infra: number; friends: number; engage: number };
}

export function computeCounts(ents: CountableEntity[]): InvCounts {
  const c: InvCounts = {
    total: ents.length,
    visible: 0,
    identity: 0,
    connections: 0,
    media: 0,
    ignored: 0,
    pending: 0,
    running: 0,
    done: 0,
    leaf: 0,
    skipped: 0,
    error: 0,
    orphans: 0,
    confirmed: 0,
    suggestions: 0,
    byType: {},
    maxDepthReached: 0,
    collect: { contacts: 0, media: 0, archive: 0, search: 0, infra: 0, friends: 0, engage: 0 },
  };
  for (const e of ents) {
    if (e.ignored) {
      c.ignored++;
      continue;
    }
    c.visible++;
    if (isConnectionEnt(e)) c.connections++;
    else c.identity++;
    if (isMediaEnt(e)) c.media++;
    if (isOrphanEnt(e)) c.orphans++;
    if (e.data?.corroborated === true) c.confirmed++;
    if (e.data?.suggested_by_platform) c.suggestions++;
    c.byType[e.type] = (c.byType[e.type] ?? 0) + 1;
    if (e.status in c) (c as unknown as Record<string, number>)[e.status]++;
    if (e.depth > c.maxDepthReached && !isConnectionEnt(e) && e.status !== "leaf") c.maxDepthReached = e.depth;
    if (["email", "phone", "name", "location"].includes(e.type)) c.collect.contacts++;
    if (e.type === "image") c.collect.media++;
    const o = String(e.data?.origin ?? "");
    if (o === "archive") c.collect.archive++;
    if (o === "search") c.collect.search++;
    if (o === "infra") c.collect.infra++;
    if (o === "friend") c.collect.friends++;
    if (o === "engage") c.collect.engage++;
  }
  return c;
}

export interface ResultLite {
  module: string;
  ok: number;
  durationMs: number;
  createdAt: string | Date;
  errorKind?: string | null;
  retries?: number;
  entityId: number;
  error?: string | null;
  /** محفوظ في JSON النتيجة؛ وجوده يمنع اعتبار skip/empty نجاحاً منتجاً. */
  outcome?: ModuleOutcome | string | null;
  data?: unknown;
}

export type ModuleHealthStatus = "productive" | "empty" | "blocked" | "unavailable" | "failed" | "degraded" | "idle";

export interface ModuleHealth {
  module: string;
  runs: number;
  /** اكتمال النقل التقني (يبقى للمواءمة التاريخية، وليس مقياس إنتاج الدليل). */
  ok: number;
  errors: number;
  /** التشغيلات التي أنتجت دليلاً/تحليلاً صالحاً. */
  productive: number;
  empty: number;
  blocked: number;
  unavailable: number;
  failed: number;
  transient: number;
  final: number;
  policy: number;
  retries: number;
  avgMs: number;
  maxMs: number;
  /** نسبة التشغيلات المنتجة، لا مجرد HTTP/ok. */
  successRate: number;
  lastAt: string | null;
  /** sparkline: آخر 20 زمن تشغيل بالمللي ثانية */
  spark: number[];
  status: ModuleHealthStatus;
}

const OUTCOMES = new Set<ModuleOutcome>(["productive", "empty", "blocked", "unavailable", "failed"]);

/** يقرأ الحالة الجديدة، ويحوّل السجلات التاريخية بحذر كي لا تصبح «فارغة/متخطاة» نجاحاً منتجاً. */
export function resultOutcome(r: ResultLite): ModuleOutcome {
  if (typeof r.outcome === "string" && OUTCOMES.has(r.outcome as ModuleOutcome)) return r.outcome as ModuleOutcome;
  const d = r.data && typeof r.data === "object" && !Array.isArray(r.data) ? (r.data as Record<string, unknown>) : {};
  if (typeof d.outcome === "string" && OUTCOMES.has(d.outcome as ModuleOutcome)) return d.outcome as ModuleOutcome;
  if (!r.ok) return r.errorKind === "policy" ? "blocked" : "failed";
  if (d.unavailable === true || typeof d.skipped === "string") return "unavailable";
  if (d.blocked === true) return "blocked";
  if (d.empty === true) return "empty";
  return "productive";
}

function healthStatus(c: Pick<ModuleHealth, "runs" | "productive" | "empty" | "blocked" | "unavailable" | "failed">): ModuleHealthStatus {
  if (!c.runs) return "idle";
  const nonProductive = c.empty + c.blocked + c.unavailable + c.failed;
  if (c.productive) return nonProductive > c.productive ? "degraded" : "productive";
  if (c.failed >= Math.max(c.blocked, c.unavailable, c.empty)) return "failed";
  if (c.blocked >= Math.max(c.unavailable, c.empty)) return "blocked";
  if (c.unavailable >= c.empty) return "unavailable";
  return "empty";
}

export function computeModuleHealth(res: ResultLite[]): ModuleHealth[] {
  const m = new Map<string, ResultLite[]>();
  for (const r of res) {
    if (!m.has(r.module)) m.set(r.module, []);
    m.get(r.module)!.push(r);
  }
  const out: ModuleHealth[] = [];
  for (const [module, rows] of m) {
    rows.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const outcomes = rows.map(resultOutcome);
    const count = (o: ModuleOutcome) => outcomes.filter((x) => x === o).length;
    const productive = count("productive");
    const empty = count("empty");
    const blocked = count("blocked");
    const unavailable = count("unavailable");
    const failed = count("failed");
    const ok = rows.filter((r) => r.ok).length;
    const errors = rows.length - ok;
    const sr = rows.length ? Math.round((productive / rows.length) * 100) : 0;
    const base = { runs: rows.length, productive, empty, blocked, unavailable, failed };
    out.push({
      module,
      ...base,
      ok,
      errors,
      transient: rows.filter((r) => !r.ok && r.errorKind === "transient").length,
      final: rows.filter((r) => !r.ok && (r.errorKind === "final" || !r.errorKind)).length,
      policy: rows.filter((r) => !r.ok && r.errorKind === "policy").length,
      retries: rows.reduce((s, r) => s + (r.retries ?? 0), 0),
      avgMs: Math.round(rows.reduce((s, r) => s + r.durationMs, 0) / Math.max(1, rows.length)),
      maxMs: Math.max(0, ...rows.map((r) => r.durationMs)),
      successRate: sr,
      lastAt: rows.length ? new Date(rows[rows.length - 1].createdAt).toISOString() : null,
      spark: rows.slice(-20).map((r) => r.durationMs),
      status: healthStatus(base),
    });
  }
  return out.sort((a, b) => b.runs - a.runs);
}

export interface Kpis {
  totalMs: number | null;
  moduleSuccessRate: number;
  topSources: { module: string; entities: number }[];
  quality: { high: number; medium: number; low: number; label: "عالية" | "متوسطة" | "ضعيفة" };
  errorsByKind: { transient: number; final: number; policy: number };
  confirmedRatio: number;
}

export function computeKpis(
  inv: { createdAt: string | Date; finishedAt: string | Date | null; timeline?: { at: string; event: string }[] },
  ents: (CountableEntity & { sourceModule: string })[],
  res: ResultLite[],
  verifiedThreshold = DEFAULT_VERIFIED_THRESHOLD,
): Kpis {
  const live = ents.filter((e) => !e.ignored && !isConnectionEnt(e) && e.depth > 0);
  const startEv = inv.timeline?.find((t) => t.event === "started")?.at;
  const start = new Date(startEv ?? inv.createdAt).getTime();
  const end = inv.finishedAt ? new Date(inv.finishedAt).getTime() : Date.now();
  const src = new Map<string, number>();
  for (const e of live) src.set(e.sourceModule, (src.get(e.sourceModule) ?? 0) + 1);
  const high = live.filter((e) => e.confidence >= 70).length;
  const medium = live.filter((e) => e.confidence >= 50 && e.confidence < 70).length;
  const low = live.length - high - medium;
  const hr = live.length ? high / live.length : 0;
  const productiveRuns = res.filter((r) => resultOutcome(r) === "productive").length;
  return {
    totalMs: end - start,
    moduleSuccessRate: res.length ? Math.round((productiveRuns / res.length) * 100) : 0,
    topSources: Array.from(src.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([module, entities]) => ({ module, entities })),
    quality: { high, medium, low, label: hr >= 0.5 ? "عالية" : hr >= 0.25 ? "متوسطة" : "ضعيفة" },
    errorsByKind: {
      transient: res.filter((r) => !r.ok && r.errorKind === "transient").length,
      final: res.filter((r) => !r.ok && (r.errorKind === "final" || !r.errorKind)).length,
      policy: res.filter((r) => !r.ok && r.errorKind === "policy").length,
    },
    confirmedRatio: live.length ? Math.round((live.filter((e) => isVerifiedEntity(e, verifiedThreshold)).length / live.length) * 100) : 0,
  };
}

/** معدلات التوليد والاستهلاك في آخر N دقائق (P-03) */
export function rates(
  ents: { createdAt: string | Date; depth: number }[],
  res: { createdAt: string | Date; entityId: number }[],
  windowMin = 3,
  now = Date.now(),
): { genPerMin: number; consPerMin: number; avgEntityMs: number | null } {
  const since = now - windowMin * 60_000;
  const gen = ents.filter((e) => e.depth > 0 && new Date(e.createdAt).getTime() >= since).length / windowMin;
  const recent = res.filter((r) => new Date(r.createdAt).getTime() >= since);
  const consumed = new Set(recent.map((r) => r.entityId)).size / windowMin;
  const avgEntityMs = consumed > 0 ? 60_000 / consumed : null;
  return { genPerMin: gen, consPerMin: consumed, avgEntityMs };
}
