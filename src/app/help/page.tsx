// P-22: الدليل المضمّن داخل المنتج — Runbooks (من مجلد runbooks/) + RACI + الطبقات وSLA + ملف الوكيل + JML + الحالات + الأخطاء + الاحتفاظ
import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import MiniMarkdown from "@/components/MiniMarkdown";
import RoleBar from "@/components/RoleBar";
import { ERROR_DECISION_TREE } from "@/lib/format";
import { ACTION_LABELS, GATED_TOOLS, HELP, JML, RACI, RETENTION, ROLES, STATUS_HELP, agentProfile, type ActionId } from "@/lib/roles";

export const dynamic = "force-dynamic";

const RUNBOOKS: [string, string][] = [
  ["person_fast", "👤 شخص/حساب بسرعة"],
  ["person_deep", "🕵️ تحقيق عميق عن شخص"],
  ["domain", "🧾 نطاق/شركة"],
  ["deleted_only", "🗄️ هدف محذوف فقط"],
];

const STATUS_AR: Record<string, string> = { queued: "في الانتظار", running: "قيد التشغيل", paused: "موقوف مؤقتاً", stopped: "متوقف نهائياً", done: "مكتمل", error: "خطأ" };
const HELP_AR: Record<string, string> = {
  maxDepth: "العمق الأقصى",
  maxEntities: "حد الكيانات",
  concurrency: "التوازي",
  focus: "مستوى التركيز",
  minRelevance: "أدنى صلة",
  moduleTimeoutSec: "مهلة الوحدة",
  autoRun: "التشغيل الآلي",
  rescuePass: "تمريرة الإنقاذ",
  retention: "الاحتفاظ",
  suggested: "اقتراحات المنصة",
  pir: "PIR",
  configSnapshot: "لقطة الإعدادات",
  errors: "تصنيف الأخطاء",
};

function readRunbook(id: string): string {
  try {
    return fs.readFileSync(path.join(process.cwd(), "runbooks", `${id}.md`), "utf8");
  } catch {
    return `# ${id}\n\nملف الوصفة غير موجود في runbooks/${id}.md`;
  }
}

const Section = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => (
  <section id={id} className="scroll-mt-4 rounded-2xl border border-slate-800 bg-slate-900/30 p-4">
    <h2 className="mb-2 text-base font-bold text-cyan-300">{title}</h2>
    {children}
  </section>
);

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ rb?: string }> }) {
  const rb = (await searchParams).rb ?? "person_fast";
  const active = RUNBOOKS.find(([k]) => k === rb)?.[0] ?? "person_fast";
  const md = readRunbook(active);
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/" className="text-lg font-black text-cyan-300">
          ◈ NEXUS
        </Link>
        <h1 className="text-base font-bold text-slate-200">❓ الدليل المضمّن</h1>
        <div className="mr-auto">
          <RoleBar />
        </div>
      </header>
      <nav className="flex flex-wrap gap-1 text-xs">
        {[
          ["runbooks", "📘 الوصفات"],
          ["statuses", "🚦 الحالات"],
          ["errors", "🧯 الأخطاء"],
          ["retention", "💾 الاحتفاظ"],
          ["fields", "🎛 الحقول"],
          ["raci", "🧭 RACI"],
          ["tiers", "🪜 الطبقات وSLA"],
          ["agent", "🤖 ملف الوكيل"],
          ["jml", "🔄 JML"],
        ].map(([k, l]) => (
          <a key={k} href={`#${k}`} className="rounded-lg px-3 py-1.5 text-slate-300 ring-1 ring-slate-800 hover:text-cyan-300">
            {l}
          </a>
        ))}
      </nav>

      <Section id="runbooks" title="📘 الوصفات الإجرائية (runbooks/ — H1 · Objective · Steps · Verification)">
        <div className="mb-3 flex flex-wrap gap-1 text-xs">
          {RUNBOOKS.map(([k, l]) => (
            <Link key={k} href={`/help?rb=${k}#runbooks`} className={`rounded-lg px-3 py-1.5 ring-1 ${k === active ? "bg-cyan-500/20 text-cyan-300 ring-cyan-600/50" : "text-slate-400 ring-slate-800"}`}>
              {l}
            </Link>
          ))}
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
          <MiniMarkdown src={md} />
        </div>
        <div className="mono mt-1 text-[10px] text-slate-600" dir="ltr">
          runbooks/{active}.md
        </div>
      </Section>

      <Section id="statuses" title="🚦 الحالات الست — متى يُستخدم كلٌّ منها (P-25)">
        <table className="w-full text-right text-xs">
          <thead className="text-slate-500">
            <tr className="border-b border-slate-800">
              <th className="p-1.5">الحالة</th>
              <th className="p-1.5">التعريف</th>
              <th className="p-1.5">متى</th>
              <th className="p-1.5">الاستئناف</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(STATUS_HELP).map(([k, v]) => (
              <tr key={k} className="border-b border-slate-800/60 align-top">
                <td className="p-1.5 font-bold text-slate-200">{STATUS_AR[k] ?? k}</td>
                <td className="p-1.5 text-slate-300">{v.def}</td>
                <td className="p-1.5 text-slate-400">{v.when}</td>
                <td className="p-1.5 text-slate-400">{v.resume}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-400">
          <b className="text-slate-200">⏸ موقوف مؤقتاً مقابل ⏹ متوقف نهائياً:</b> الإيقاف المؤقت يجمّد العمّال مع الإبقاء على الطابور في الذاكرة ومتاح لـT1. الإيقاف النهائي يلغي الطلبات الجارية ويحرّر العمّال، وهو إجراء حدّي يحتاج
          موافقة T3 لمن لا يملك صلاحية القرار.
        </p>
      </Section>

      <Section id="errors" title="🧯 تصنيف الأخطاء وشجرة القرار (P-06)">
        <div className="grid gap-2 md:grid-cols-3">
          {ERROR_DECISION_TREE.map((n, i) => (
            <div key={i} className="rounded-xl border border-slate-800 p-3 text-xs">
              <div className="font-bold text-slate-200">
                {i + 1}. {n.q}
              </div>
              <div className="mt-1 text-emerald-300">نعم ← {n.yes}</div>
              <div className="text-slate-400">لا ← {n.no}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-400">{HELP.errors} صيغة الخطأ الموحّدة: <code className="mono">[CODE] شرح بشري — الخطأ الخام</code>.</p>
      </Section>

      <Section id="retention" title="💾 سياسة الاحتفاظ (P-15)">
        <div className="grid gap-2 md:grid-cols-3">
          {Object.entries(RETENTION).map(([k, r]) => (
            <div key={k} className={`rounded-xl p-3 text-xs ring-1 ${r.style}`}>
              <div className="text-sm font-bold">
                {r.icon} {r.label}
              </div>
              <div className="mt-1">{r.desc}</div>
              <div className="mono mt-1 text-[10px] opacity-70">{r.hours ? `${r.hours} ساعة` : "دائم"}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="fields" title="🎛 شرح الحقول الدقيقة (P-22)">
        <div className="grid gap-1.5 md:grid-cols-2">
          {Object.entries(HELP).map(([k, v]) => (
            <div key={k} className="rounded-lg border border-slate-800 p-2 text-xs">
              <b className="text-slate-200">{HELP_AR[k] ?? k}</b> <span className="mono text-[10px] text-slate-600">{k}</span>
              <div className="mt-0.5 text-slate-400">{v}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="raci" title="🧭 مصفوفة RACI للإجراءات (4.1)">
        <table className="w-full text-right text-xs">
          <thead className="text-slate-500">
            <tr className="border-b border-slate-800">
              <th className="p-1.5">الإجراء</th>
              <th className="p-1.5">مُشغّل التحقيق</th>
              <th className="p-1.5">مراجع/مشرف</th>
              <th className="p-1.5">نظام آلي</th>
              <th className="p-1.5">ملاحظة</th>
            </tr>
          </thead>
          <tbody>
            {RACI.map((r) => (
              <tr key={r.action} className="border-b border-slate-800/60">
                <td className="p-1.5 text-slate-200">{r.action}</td>
                <td className="mono p-1.5">{r.operator}</td>
                <td className="mono p-1.5">{r.reviewer}</td>
                <td className="mono p-1.5">{r.system}</td>
                <td className={`p-1.5 ${r.note.includes("بوابة") ? "font-bold text-amber-300" : "text-slate-400"}`}>{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-500">R = منفّذ · A = صاحب القرار · C = يُستشار · I = يُبلَّغ. الأدوات المُبوَّبة: {GATED_TOOLS.map((g) => ACTION_LABELS[g]).join(" · ")}.</p>
      </Section>

      <Section id="tiers" title="🪜 طبقات الأدوار وSLA (4.2)">
        <div className="grid gap-2 md:grid-cols-2">
          {ROLES.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-800 p-3 text-xs">
              <div className="flex items-center gap-2">
                <b className="text-sm text-violet-300">{r.name}</b>
                <span className="text-slate-500">{r.scope}</span>
              </div>
              <div className="mt-1 text-slate-400">SLA: {r.sla}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {r.capabilities.map((c) => (
                  <span key={c} className={`rounded px-1.5 py-0.5 text-[10px] ring-1 ${r.decision_authority[c as ActionId] ? "text-emerald-300 ring-emerald-700/50" : "text-slate-400 ring-slate-700"}`}>
                    {ACTION_LABELS[c as ActionId]}
                  </span>
                ))}
              </div>
              <div className="mt-1 text-[10px] text-slate-600">حد التحقيقات المتزامنة: {r.max_concurrent_investigations}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="agent" title="🤖 ملف الوكيل الإجرائي (4.3 — بنية SamiGPT agent_profiles.json)">
        <div className="grid gap-2 md:grid-cols-2">
          {ROLES.map((r) => (
            <div key={r.id}>
              <div className="mb-1 text-xs font-bold text-slate-300">{r.name}</div>
              <pre dir="ltr" className="mono max-h-72 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 text-[10px] text-slate-300">
                {JSON.stringify(agentProfile(r.id), null, 2)}
              </pre>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          النسخة الملفية: <code className="mono">docs/agent_profiles.json</code>
        </p>
      </Section>

      <Section id="jml" title="🔄 دورة حياة الهوية الإجرائية JML (4.4)">
        <div className="grid gap-2 md:grid-cols-4">
          {JML.map((j) => (
            <div key={j.phase} className="rounded-xl border border-slate-800 p-3 text-xs">
              <b className="text-slate-200">{j.phase}</b>
              <div className="mt-1 text-slate-400">{j.steps}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          الإجراء التفصيلي: <code className="mono">docs/JML.md</code> · نقل الملكية من رأس صفحة التحقيق (👤 المالك).
        </p>
      </Section>
    </main>
  );
}
