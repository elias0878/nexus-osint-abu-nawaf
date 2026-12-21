// P-10: الأدوار الإجرائية — RACI + طبقات T1–T4 + SLA + decision_authority (نمط SamiGPT agent_profiles.json)
// P-15: سياسة الاحتفاظ · P-22: المساعدة المضمّنة · P-25: تعريفات الحالات

export type RoleId = "operator" | "senior" | "supervisor" | "leadership" | "admin";

export type ActionId =
  | "create_investigation"
  | "edit_settings"
  | "pause_resume"
  | "retry_transient_errors"
  | "retry_final_errors"
  | "add_elements"
  | "export"
  | "final_stop"
  | "delete_branches"
  | "purge_orphan"
  | "bulk_cleanup"
  | "retention_change"
  | "edit_api_keys"
  | "share_access"
  | "pir_review"
  | "approve"
  | "edit_entity"
  | "rerun"
  | "manage_users"
  | "view_audit";

export const ACTION_LABELS: Record<ActionId, string> = {
  create_investigation: "إنشاء تحقيق وتشغيله",
  edit_settings: "تعديل الإعدادات الدقيقة",
  pause_resume: "إيقاف مؤقت / استئناف",
  retry_transient_errors: "إعادة الأخطاء المؤقتة",
  retry_final_errors: "إعادة الأخطاء النهائية",
  add_elements: "إضافة عناصر",
  export: "تصدير ZIP/MD",
  final_stop: "إيقاف نهائي",
  delete_branches: "حذف فروع",
  purge_orphan: "إزالة يتيمة نهائية",
  bulk_cleanup: "تنظيف شامل (حذف+تقليم)",
  retention_change: "تغيير سياسة الاحتفاظ",
  edit_api_keys: "تعديل مفاتيح API",
  share_access: "مشاركة/منح صلاحية",
  pir_review: "مراجعة ما بعد الاكتمال (PIR)",
  approve: "اعتماد طلبات الموافقة",
  edit_entity: "تعديل بطاقة كيان",
  rerun: "إعادة تشغيل كاملة",
  manage_users: "إدارة المستخدمين والصلاحيات (إنشاء/تعديل/تعطيل/حذف الحسابات)",
  view_audit: "عرض سجل الدخول والتدقيق",
};

export interface RoleDef {
  id: RoleId;
  tier: "T1" | "T2" | "T3" | "T4" | "T5";
  name: string;
  scope: string;
  sla: string;
  capabilities: ActionId[];
  decision_authority: Partial<Record<ActionId, boolean>>;
  max_concurrent_investigations: number;
}

/** 4.2 طبقات الأدوار وSLA (كما وردت في التدقيق) */
export const ROLES: RoleDef[] = [
  {
    id: "operator",
    tier: "T1",
    name: "T1 — مُشغّل",
    scope: "تشغيل/متابعة/تصدير",
    sla: "استجابة النتائج: ظاهرة ≤ دقيقتين",
    capabilities: ["create_investigation", "pause_resume", "retry_transient_errors", "add_elements", "export"],
    decision_authority: {
      pause_resume: true,
      retry_transient_errors: true,
      delete_branches: false,
      final_stop: false,
      bulk_cleanup: false,
      edit_api_keys: false,
    },
    max_concurrent_investigations: 3,
  },
  {
    id: "senior",
    tier: "T2",
    name: "T2 — محقق أول",
    scope: "جودة وتوسيع",
    sla: "مراجعة خطأ: ≤ 15 دقيقة",
    capabilities: [
      "create_investigation", "pause_resume", "retry_transient_errors", "add_elements", "export",
      "edit_settings", "delete_branches", "retry_final_errors", "edit_entity", "rerun", "pir_review",
    ],
    decision_authority: {
      pause_resume: true,
      retry_transient_errors: true,
      retry_final_errors: true,
      delete_branches: true,
      edit_settings: true,
      final_stop: false,
      bulk_cleanup: false,
      edit_api_keys: false,
    },
    max_concurrent_investigations: 6,
  },
  {
    id: "supervisor",
    tier: "T3",
    name: "T3 — مشرف/مالك",
    scope: "حدود حادة",
    sla: "موافقة: ≤ ساعة",
    capabilities: [
      "create_investigation", "pause_resume", "retry_transient_errors", "add_elements", "export",
      "edit_settings", "delete_branches", "retry_final_errors", "edit_entity", "rerun", "pir_review",
      "final_stop", "bulk_cleanup", "purge_orphan", "retention_change", "edit_api_keys", "approve", "share_access",
    ],
    decision_authority: {
      pause_resume: true,
      retry_transient_errors: true,
      retry_final_errors: true,
      delete_branches: true,
      final_stop: true,
      bulk_cleanup: true,
      purge_orphan: true,
      retention_change: true,
      edit_api_keys: true,
      approve: true,
    },
    max_concurrent_investigations: 12,
  },
  {
    id: "leadership",
    tier: "T4",
    name: "مراجعة/قيادة",
    scope: "PIR ومؤشرات",
    sla: "مراجعة دورية: أسبوعية",
    capabilities: ["pir_review", "approve", "export"],
    decision_authority: { approve: true, pir_review: true },
    max_concurrent_investigations: 0,
  },
  {
    id: "admin",
    tier: "T5",
    name: "T5 — مدير النظام",
    scope: "كل الصلاحيات + إدارة المستخدمين",
    sla: "حوكمة الحسابات: فورية",
    capabilities: [
      "create_investigation", "pause_resume", "retry_transient_errors", "add_elements", "export",
      "edit_settings", "delete_branches", "retry_final_errors", "edit_entity", "rerun", "pir_review",
      "final_stop", "bulk_cleanup", "purge_orphan", "retention_change", "edit_api_keys", "approve", "share_access",
      "manage_users", "view_audit",
    ],
    decision_authority: {
      pause_resume: true,
      retry_transient_errors: true,
      retry_final_errors: true,
      delete_branches: true,
      final_stop: true,
      bulk_cleanup: true,
      purge_orphan: true,
      retention_change: true,
      edit_api_keys: true,
      approve: true,
      manage_users: true,
    },
    max_concurrent_investigations: 20,
  },
];

export const ROLE_MAP = new Map(ROLES.map((r) => [r.id, r]));

/** الأدوات المحمية ببوابة موافقة (gated_tools) */
export const GATED_TOOLS: ActionId[] = ["final_stop", "bulk_cleanup", "delete_branches", "purge_orphan", "retention_change"];

/** هل يملك الدور تنفيذ الإجراء مباشرة؟ */
export function can(role: RoleId | string | null | undefined, action: ActionId): boolean {
  const r = ROLE_MAP.get((role as RoleId) ?? "operator") ?? ROLE_MAP.get("operator")!;
  return r.capabilities.includes(action);
}

/** هل يحتاج الإجراء موافقة لهذا الدور؟ (ضمن البوابات ولا يملك صلاحية القرار) */
export function needsApproval(role: RoleId | string | null | undefined, action: ActionId): boolean {
  if (!GATED_TOOLS.includes(action)) return false;
  const r = ROLE_MAP.get((role as RoleId) ?? "operator") ?? ROLE_MAP.get("operator")!;
  return r.decision_authority[action] !== true;
}

/** 4.1 مصفوفة RACI (11 إجراء) */
export const RACI: { action: string; operator: string; reviewer: string; system: string; note: string }[] = [
  { action: "إنشاء تحقيق وتشغيله", operator: "R/A", reviewer: "I", system: "I", note: "" },
  { action: "تعديل الإعدادات الدقيقة", operator: "R", reviewer: "C", system: "I", note: "" },
  { action: "إيقاف مؤقت / استئناف", operator: "R", reviewer: "I", system: "I", note: "" },
  { action: "إعادة الأخطاء", operator: "R", reviewer: "I", system: "R (تلقائي للمؤقت)", note: "حد أتمتة" },
  { action: "إيقاف نهائي", operator: "R", reviewer: "A", system: "I", note: "بوابة موافقة" },
  { action: "حذف فروع / إزالة يتيمة", operator: "R", reviewer: "A", system: "I", note: "بوابة موافقة" },
  { action: "تنظيف شامل (حذف+تقليم)", operator: "R", reviewer: "A", system: "R", note: "بوابة موافقة" },
  { action: "تصدير ZIP/MD", operator: "R/A", reviewer: "I", system: "I", note: "وسم الحالة" },
  { action: "مشاركة/منح صلاحية", operator: "R", reviewer: "A", system: "I", note: "مستقبل" },
  { action: "تعديل مفاتيح API", operator: "R", reviewer: "A", system: "I", note: "" },
  { action: "مراجعة ما بعد الاكتمال", operator: "R", reviewer: "A", system: "C", note: "PIR إلزامية" },
];

/** 4.3 ملف الوكيل الإجرائي — بنية SamiGPT agent_profiles.json كما هي */
export function agentProfile(role: RoleId) {
  const r = ROLE_MAP.get(role) ?? ROLES[0];
  return {
    agent: `nexus_investigation_${r.id}`,
    tier: r.tier,
    capabilities: r.capabilities,
    decision_authority: r.decision_authority,
    gated_tools: GATED_TOOLS,
    max_concurrent_investigations: r.max_concurrent_investigations,
    runbooks: ["runbooks/person_fast", "runbooks/person_deep", "runbooks/domain", "runbooks/deleted_only"],
    routing_rules: { new_target: "auto_type_detect", error_retry: "transient_classifier" },
  };
}

/** 4.4 دورة حياة الهوية الإجرائية (JML) */
export const JML: { phase: string; steps: string }[] = [
  { phase: "الانضمام", steps: "إنشاء دور + إسناد أول تحقيقات + تعهّد قواعد الاحتفاظ" },
  { phase: "الانتقال", steps: "نقل ملكية التحقيقات عند تغيير الدور + إعادة تعهّد ربع سنوية" },
  { phase: "المغادرة", steps: "سحب الصلاحيات + تحويل تحقيقاته إلى «أرشيفي» + تسليم المفاتيح المُخصّصة" },
  { phase: "التعهّد الدوري", steps: "مراجعة ربع سنوية لمن يملك final_stop و bulk_cleanup" },
];

/* ============================ P-15: سياسة الاحتفاظ ============================ */

export type Retention = "temporary" | "saved" | "archive";

export const RETENTION: Record<Retention, { label: string; icon: string; hours: number | null; desc: string; style: string }> = {
  temporary: { label: "مؤقت", icon: "⏳", hours: 24, desc: "يُحذف تلقائياً بعد 24 ساعة من الاكتمال", style: "text-slate-300 bg-slate-500/10 ring-slate-500/30" },
  saved: { label: "محفوظ", icon: "💾", hours: 30 * 24, desc: "يبقى 30 يوماً قابلة للتمديد — لا يُقلَّم سجله", style: "text-cyan-300 bg-cyan-500/10 ring-cyan-500/30" },
  archive: { label: "أرشيفي", icon: "🗄", hours: null, desc: "دائم — يتطلب موافقة T3 — سجل كامل لا يُقلَّم", style: "text-violet-300 bg-violet-500/10 ring-violet-500/30" },
};

export function retentionExpiry(r: Retention, from: Date = new Date()): Date | null {
  const h = RETENTION[r]?.hours;
  return h == null ? null : new Date(from.getTime() + h * 3600_000);
}

/* ============================ P-25: تعريفات الحالات ============================ */

export const STATUS_HELP: Record<string, { def: string; when: string; resume: string }> = {
  queued: { def: "أُنشئ وينتظر دوره في المشغّل", when: "تلقائي بعد الإنشاء/إعادة التشغيل", resume: "يبدأ تلقائياً" },
  running: { def: "العمّال يعالجون الطابور الآن", when: "أثناء التشغيل", resume: "—" },
  paused: { def: "مُجمَّد مؤقتاً مع الاحتفاظ بالطابور والعمّال في الذاكرة", when: "عند الحاجة لمراجعة النتائج دون فقد الطابور — قابل للاستئناف فوراً", resume: "▶ استئناف: نعم، من نفس النقطة" },
  stopped: { def: "إيقاف نهائي: أُلغيت كل الطلبات الجارية وحُرّر العمّال", when: "عند انتهاء الحاجة أو خروج التحقيق عن النطاق — بوابة موافقة", resume: "▶ استئناف: نعم لكن يُعاد بناء المشغّل والكيانات المعلّقة فقط" },
  done: { def: "اكتمل الطابور وشُغّلت وحدات التحليل النهائية", when: "تلقائي", resume: "إضافة عناصر أو تشغيل يدوي يعيد فتحه" },
  error: { def: "فشل المشغّل نفسه (لا وحدة واحدة)", when: "تلقائي عند خطأ عام", resume: "▶ استئناف أو 🔁 إعادة كاملة" },
};

/* ============================ P-22: المساعدة المضمّنة ============================ */

export const HELP: Record<string, string> = {
  maxDepth: "العمق = عدد القفزات من الهدف (الهدف = 0). الكيانات عند عمق > الحد تُعلَّم «حد العمق» ولا تُعالَج تلقائياً — ويُسجَّل ⊘.",
  maxEntities: "سقف إجمالي الكيانات (عدا الصلات/المتابَعين) لحماية التحقيق من الانفجار.",
  concurrency: "عدد العمّال المتوازين. أعلى = أسرع لكن احتمال حدّ الطلبات (429) أكبر.",
  focus: "مستوى التركيز يحدد عتبة الصلة ومصادر القبول: صارم ≥62 · متوازن ≥48 · واسع ≥28. يُمرَّر لكل وحدة ويُسجَّل في كل سطر بدء.",
  minRelevance: "أدنى درجة صلة لقبول مرشّح كهدف (0-100).",
  verifiedThreshold: "حد الإثبات (0-100): أي عنصر تبلغ ثقته هذه النسبة فأعلى يُدرج «بيانات مثبتة» في الخلاصة والتقرير، وما دونه يُعرض في قسم «غير مثبت». قابل للتعديل لكل تحقيق من الخلاصة.",
  moduleTimeoutSec: "مهلة الوحدة الواحدة. انتهاؤها = خطأ «مؤقت» يُعاد تلقائياً حتى 3 مرات.",
  autoRun: "التشغيل الآلي يعالج الطابور ذاتياً. اليدوي: أنت تختار الكيانات والوحدات.",
  rescuePass: "إن لم يُكتشف شيء حي: فحص الأرشيف والبحث الموسّع تلقائياً.",
  retention: "مؤقت 24س · محفوظ 30 يوماً قابلة للتمديد · أرشيفي دائم بموافقة.",
  suggested: "حسابات اقترحتها المنصة (People also follow / مقترحات) — ليست جهات اتصال للهدف وتُفلتر افتراضياً.",
  pir: "مراجعة ما بعد التشغيل: ما نجح/فشل/تكرر/استُبعد + دروس — إلزامية قبل الأرشفة.",
  configSnapshot: "لقطة الإعدادات المثبّتة لحظة الإنشاء — للقراءة فقط وتضمن إعادة الإنتاج.",
  errors: "مؤقت = إعادة تلقائية ×3 · نهائي = إقرار · سياسة = استبعاد مُعلن.",
  // الإعدادات الدقيقة (واجهة «الإعدادات الدقيقة»: مساعدة لكل حقل)
  searchPages: "عدد صفحات نتائج البحث لكل استعلام (1-5). أكثر = تغطية أوسع وزمن أطول وضجيج أكبر.",
  maxImages: "سقف الصور المجمَّعة للتحليل البصري/EXIF. 0 = تعطيل جمع الوسائط.",
  pivotHandles: "إذا ظهر معرّف على منصة يُفحص نفس المعرّف على باقي المنصات (WhatsMyName + الواجهات الموثّقة).",
  expandMentions: "تحويل إشارات @ في المنشورات والبايو إلى كيانات قابلة للتوسّع — قد يرفع الضجيج.",
  maxMentions: "أقصى عدد إشارات تُحوَّل إلى كيانات من كل مصدر.",
  searchLinksAsEntities: "إضافة روابط نتائج البحث ككيانات «رابط» (وليس فقط كدليل) — يوسّع الخريطة.",
  verifyResults: "يتجاهل نتائج البحث التي لا يذكر نصها الهدف فعلياً (يقلّل الإيجابيات الكاذبة).",
  deepArchive: "فحص لقطات Wayback/CDX الأقدم للصفحات المحذوفة — أبطأ لكنه يكشف المحتوى المزال.",
  useLocalEngines: "محركات البحث المحلية + جسر أدوات CLI (maigret/holehe/…) + محركات MCP. على الاستضافة السحابية تُتخطّى الأدوات غير المثبّتة تلقائياً.",
  includeMediaInZip: "تضمين ملفات الصور نفسها في تصدير ZIP (وليس روابطها فقط) — حجم أكبر.",
  quotas: "سقف لكل نوع كيان؛ ما يتجاوزه يُسقط مع سبب مُعلن «حصة النوع» ويُعدّ في «المُسقط».",
  filters: "كلمات/نطاقات تُسقط أي مرشّح يحتويها · المحظورة لا تُقبل أبداً · المسموحة فقط تقصر القبول عليها.",
  collect: "بنود الجمع: إيقاف بند يُلغي الوحدات المخصّصة له ويُطبَّق كفلتر على مخرجات البقية.",
  modules: "الوحدات الموقوفة لا تعمل على أي كيان؛ تُسجَّل في لقطة الإعدادات للإنتاج المتكرر.",
};
