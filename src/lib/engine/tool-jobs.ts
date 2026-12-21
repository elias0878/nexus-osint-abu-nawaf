// إدارة الأدوات الداخلية: تثبيت / إعادة تثبيت / اختبار / تحقّق — تُنفَّذ داخل الطلب نفسه (متوافق serverless:
// المهام الخلفية تُقتل فور إرجاع الرد على Vercel، لذا ننتظر الإنهاء ونعيد النتيجة النهائية).
// الحالة تُحفظ في قاعدة البيانات (settings) فتبقى بين النسخ، والبيئة تُستأنف عند أول استخدام.
import { detectTools, EXTERNAL_TOOLS } from "./external";
import { installMany, installRuntimeTool, loadState, probeTool, RUNTIME_TOOLS, runtimeToolOf, testRuntimeTool } from "./runtime-tools";

export type JobKind = "install" | "reinstall" | "test" | "verify";
export type JobState = "running" | "ok" | "fail";
export interface ToolJob {
  id: string;
  bin: string;
  name: string;
  kind: JobKind;
  state: JobState;
  message: string;
  output: string;
  startedAt: number;
  endedAt?: number;
}

/** سجل قصير للعرض فقط — النتائج النهائية تُعاد في رد الطلب */
const JOBS = new Map<string, ToolJob>();
const MAX_JOBS = 40;

function prune() {
  const cut = Date.now() - 30 * 60_000;
  for (const [id, j] of JOBS) if (j.endedAt && j.endedAt < cut) JOBS.delete(id);
  while (JOBS.size > MAX_JOBS) JOBS.delete(JOBS.keys().next().value as string);
}

export function newJob(bin: string, kind: JobKind, by: string): ToolJob {
  const rt = runtimeToolOf(bin);
  const ext = EXTERNAL_TOOLS.find((t) => t.bin === bin);
  if (!rt && !ext) throw new Error("أداة غير معروفة");
  prune();
  const job: ToolJob = {
    id: `${bin}-${Date.now().toString(36)}`,
    bin,
    name: rt?.name ?? ext?.name ?? bin,
    kind,
    state: "running",
    message: `بدأ ${kind} — بواسطة ${by}`,
    output: "",
    startedAt: Date.now(),
  };
  JOBS.set(job.id, job);
  return job;
}

/**
 * ينفّذ الإجراء وينتظر إنهاءه (سقف زمني داخلي) — يعيد المهمة بحالتها النهائية.
 * التثبيت الأول يحتاج تنزيل Python المحمول (≈34MB) ثم pip؛ الاستدعاء على Vercel مسموح حتى 300ث.
 */
export async function runJob(bin: string, kind: JobKind, by: string, budgetMs = 260_000): Promise<ToolJob> {
  const job = newJob(bin, kind, by);
  const log = (txt: string) => {
    job.output = `${job.output}${txt}\n`.slice(-12000);
  };
  const t0 = Date.now();
  log(`▶ ${kind} ${job.name} (${bin}) — ${new Date().toLocaleString("ar")}`);
  try {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error(`تجاوز السقف الزمني (${Math.round(budgetMs / 1000)}ث) — أعد المحاولة`)), budgetMs);
    });
    const work =
      kind === "install" || kind === "reinstall"
        ? installRuntimeTool(bin, kind, log)
        : testRuntimeTool(bin, kind === "verify", log);
    const r = await Promise.race([work, timeout]).finally(() => clearTimeout(timer));
    job.state = r.ok ? "ok" : "fail";
    job.message = r.message;
    log(`\n${r.ok ? "✓ نجحت" : "✕ فشلت"} — ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    job.state = "fail";
    job.message = e instanceof Error ? e.message : String(e);
    log(`✕ ${job.message}`);
  } finally {
    job.endedAt = Date.now();
    detectTools(true);
  }
  return job;
}

/* =============================== التثبيت المتوازي / دفعات =============================== */

/** تثبيت عدة أدوات بالتوازي (سقف 3) — كل أداة من نوع مختلف أو متوافقة، مع تثبيت مشترك للبيئة */
export async function runBatch(
  bins: string[],
  kind: "install" | "reinstall",
  by: string,
  budgetMs = 270_000,
): Promise<{ ok: boolean; results: { bin: string; ok: boolean; message: string }[] }> {
  // ترتيب ذكي: ثنائيات file أولاً (خفيفة، لا تتنافس على مساحة uv)، ثم github، ثم script، ثم pypi الأثقل
  const kindRank: Record<string, number> = { file: 0, github: 1, script: 2, pypi: 3 };
  const uniq = [...new Set(bins)]
    .filter((b) => runtimeToolOf(b) || EXTERNAL_TOOLS.some((t) => t.bin === b))
    .sort((a, b) => (kindRank[runtimeToolOf(a)?.kind ?? "pypi"] ?? 3) - (kindRank[runtimeToolOf(b)?.kind ?? "pypi"] ?? 3));
  if (!uniq.length) return { ok: false, results: [] };
  // تثبيت جماعي بحلّ واحد (أقل سعة وأسرع) — ثم استئناف فردي لأي أداة لم تُنشأ
  const t0 = Date.now();
  const job = newJob(uniq[0], kind, by);
  JOBS.set(job.id, job);
  const log = (txt: string) => { job.output = `${job.output}${txt}\n`.slice(-12000); };
  job.state = "running";
  let results: { bin: string; ok: boolean; message: string }[] = [];
  try {
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("تجاوز سقف الدفعة — أعد المحاولة")), budgetMs));
    const work = installMany(uniq, kind === "reinstall", log);
    const all = await Promise.race([work, timeout]);
    results = all.map((r) => ({ bin: r.bin, ok: r.ok, message: r.message }));
    // ضمان: أي أداة فاشلة لها محاولة فردية أخيرة (بمساحة ما تبقى)
    for (const r of results.filter((x) => !x.ok)) {
      const left = Math.max(45_000, budgetMs - (Date.now() - t0));
      if (left < 50_000) break;
      const j2 = await runJob(r.bin, kind, by, Math.min(left, 120_000));
      r.ok = j2.state === "ok";
      r.message = j2.message;
    }
    job.state = results.every((r) => r.ok) ? "ok" : "fail";
    job.message = `دفعة ${uniq.length}: ${results.filter((r) => r.ok).length}/${results.length} ناجحة`;
  } catch (e) {
    job.state = "fail";
    job.message = e instanceof Error ? e.message : String(e);
  }
  job.endedAt = Date.now();
  log(`\n${job.state === "ok" ? "✓" : "✕"} ${job.message} — ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  detectTools(true);
  return { ok: results.length > 0 && results.every((r) => r.ok), results };
}

export function listJobs(): ToolJob[] {
  prune();
  return [...JOBS.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 30);
}

export function getJob(id: string): ToolJob | undefined {
  return JOBS.get(id);
}

/** حالة كل أداة: كشف حي + سجل التثبيت في قاعدة البيانات + إمكانية التثبيت الآلي */
export async function toolsStatus() {
  const bins = detectTools(true);
  const state = await loadState();
  return EXTERNAL_TOOLS.map((t) => {
    const rt = runtimeToolOf(t.bin);
    const live = bins[t.bin] ?? null;
    const rec = state[t.bin];
    return {
      bin: t.bin,
      name: t.name,
      catalog: t.catalog,
      accepts: t.accepts,
      install: rt?.reference ?? t.install,
      installed: Boolean(live),
      path: live,
      canInstall: Boolean(rt),
      recorded: rec ? { role: rec.role, at: rec.at, version: rec.version } : null,
      live,
    };
  });
}

export { probeTool, loadState, RUNTIME_TOOLS };
