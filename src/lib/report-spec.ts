// مواصفات تخصيص التقرير (مشتركة بين واجهة «توليد التقرير» والخادم)
// كل ما يحتويه التقرير الرسمي قابل للتحديد/الإلغاء، مع إضافات المحلل (عنوان، ملاحظات، أسماء التوقيع…)

export type ReportSectionId =
  | "cover"
  | "toc"
  | "summary"
  | "notes"
  | "scope"
  | "verified"
  | "accounts"
  | "unverified"
  | "bios"
  | "connections"
  | "content"
  | "deep"
  | "search"
  | "media"
  | "archive"
  | "aliases"
  | "web"
  | "quality"
  | "app_entities"
  | "app_results"
  | "app_edges"
  | "timeline_index"
  | "app_log"
  | "sign";

export type ReportCategory = "accounts" | "emails" | "phones" | "names" | "usernames" | "locations" | "web" | "media" | "other";

export interface ReportSpec {
  sections: ReportSectionId[];
  categories: ReportCategory[];
  /** all = الكل · verified = المثبت فقط (≥ حد الإثبات) · min = حد أدنى للثقة */
  confidence: "all" | "verified" | "min";
  minConfidence: number;
  includeIgnored: boolean;
  /** none = بلا صور · small 360px · medium 640px · large 1024px */
  images: "none" | "small" | "medium" | "large";
  /** 0 = الكل */
  maxMedia: number;
  maxItemsPerList: number;
  maxConnRows: number;
  logLines: number;
  paper: "A4" | "Letter" | "A3";
  landscape: boolean;
  title: string;
  classification: string;
  recipient: string;
  analyst: string;
  reviewer: string;
  notes: string;
}

export const REPORT_SECTIONS: { id: ReportSectionId; label: string; group: "main" | "data" | "analysis" | "appendix" }[] = [
  { id: "cover", label: "الغلاف", group: "main" },
  { id: "toc", label: "الفهرس", group: "main" },
  { id: "summary", label: "الملخص التنفيذي", group: "main" },
  { id: "notes", label: "ملاحظات المحلل", group: "main" },
  { id: "scope", label: "النطاق والمنهجية", group: "main" },
  { id: "sign", label: "الاعتماد والتوقيع", group: "main" },
  { id: "verified", label: "البيانات المثبتة", group: "data" },
  { id: "accounts", label: "الحسابات المثبتة", group: "data" },
  { id: "unverified", label: "غير المثبت", group: "data" },
  { id: "bios", label: "السِّيَر (Bio)", group: "data" },
  { id: "connections", label: "المتابِعون/المتابَعون", group: "data" },
  { id: "aliases", label: "الأسماء المستعارة", group: "data" },
  { id: "web", label: "الروابط والنطاقات وIP", group: "data" },
  { id: "content", label: "المحتوى والمنشورات", group: "analysis" },
  { id: "deep", label: "التحليل العميق", group: "analysis" },
  { id: "search", label: "محركات البحث", group: "analysis" },
  { id: "media", label: "معرض الوسائط", group: "analysis" },
  { id: "archive", label: "أرشيف الويب", group: "analysis" },
  { id: "quality", label: "الجودة والمراجعة", group: "analysis" },
  { id: "app_entities", label: "ملحق: كل الكيانات", group: "appendix" },
  { id: "app_results", label: "ملحق: نتائج الوحدات", group: "appendix" },
  { id: "app_edges", label: "ملحق: العلاقات", group: "appendix" },
  { id: "timeline_index", label: "ملحق: السير الزمني المفهرس", group: "appendix" },
  { id: "app_log", label: "ملحق: السجل الزمني", group: "appendix" },
];

export const SECTION_GROUPS: Record<string, string> = { main: "الأساسي", data: "البيانات", analysis: "التحليل والمحتوى", appendix: "الملاحق" };

export const REPORT_CATEGORIES: { id: ReportCategory; label: string }[] = [
  { id: "accounts", label: "الحسابات" },
  { id: "emails", label: "البريد" },
  { id: "phones", label: "الهواتف" },
  { id: "names", label: "الأسماء" },
  { id: "usernames", label: "المعرّفات" },
  { id: "locations", label: "المواقع" },
  { id: "web", label: "روابط/نطاقات/IP" },
  { id: "media", label: "الصور" },
  { id: "other", label: "أخرى" },
];

export function categoryOf(type: string): ReportCategory {
  if (type.endsWith("_account") || type === "account" || type === "youtube_channel") return "accounts";
  if (type === "email") return "emails";
  if (type === "phone") return "phones";
  if (type === "name" || type === "person") return "names";
  if (type === "username") return "usernames";
  if (type === "location" || type === "address" || type === "coordinates") return "locations";
  if (type === "url" || type === "domain" || type === "ip") return "web";
  if (type === "image") return "media";
  return "other";
}

const ALL_SECTIONS = REPORT_SECTIONS.map((s) => s.id);
const ALL_CATS = REPORT_CATEGORIES.map((c) => c.id);

/** كل الأقسام والبيانات والوسائط — يُستخدم للتقرير الرسمي HTML وحفظ وسائط الأدلة */
export const FULL_REPORT_SPEC: ReportSpec = {
  sections: ALL_SECTIONS,
  categories: ALL_CATS,
  confidence: "all",
  minConfidence: 50,
  includeIgnored: true,
  images: "medium",
  maxMedia: 0,
  maxItemsPerList: 0,
  maxConnRows: 2000,
  logLines: 6000,
  paper: "A4",
  landscape: false,
  title: "",
  classification: "سري — للاستخدام الرسمي",
  recipient: "",
  analyst: "",
  reviewer: "",
  notes: "",
};

export const REPORT_PRESETS: { id: string; label: string; hint: string; apply: (s: ReportSpec) => ReportSpec }[] = [
  { id: "full", label: "كامل", hint: "كل الأقسام والبيانات والوسائط", apply: (s) => ({ ...s, sections: ALL_SECTIONS, categories: ALL_CATS, confidence: "all", images: "medium", maxMedia: 0, maxItemsPerList: 0 }) },
  {
    id: "exec",
    label: "تنفيذي مختصر",
    hint: "الملخص + المثبت + الحسابات + أبرز الوسائط",
    apply: (s) => ({ ...s, sections: ["cover", "summary", "notes", "verified", "accounts", "media", "sign"], categories: ALL_CATS, confidence: "verified", images: "small", maxMedia: 24, maxItemsPerList: 10 }),
  },
  {
    id: "verified",
    label: "المثبت فقط",
    hint: "كل الأقسام لكن البيانات المثبتة فقط وبلا ملاحق",
    apply: (s) => ({ ...s, sections: ALL_SECTIONS.filter((x) => !x.startsWith("app_") && x !== "unverified"), categories: ALL_CATS, confidence: "verified", images: "medium", maxMedia: 0, maxItemsPerList: 0 }),
  },
  { id: "noapp", label: "بدون ملاحق", hint: "التقرير الكامل دون الملاحق الخام", apply: (s) => ({ ...s, sections: ALL_SECTIONS.filter((x) => !x.startsWith("app_")), categories: ALL_CATS, confidence: "all", images: "medium", maxMedia: 0, maxItemsPerList: 0 }) },
];

/** قالب PDF الافتراضي: المختصر (الكامل يبقى متاحاً بضغطة من القوالب) */
export const DEFAULT_REPORT_PRESET = "exec";
export const DEFAULT_REPORT_SPEC: ReportSpec = (REPORT_PRESETS.find((p) => p.id === DEFAULT_REPORT_PRESET) ?? REPORT_PRESETS[0]).apply(FULL_REPORT_SPEC);

const clampN = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** تنقية مدخلات الواجهة (أي حقل ناقص ⇒ الافتراضي) */
export function sanitizeReportSpec(x: unknown): ReportSpec {
  const o = (x && typeof x === "object" ? x : {}) as Partial<Record<keyof ReportSpec, unknown>>;
  const d = DEFAULT_REPORT_SPEC;
  const sections = Array.isArray(o.sections) ? (o.sections.filter((s) => ALL_SECTIONS.includes(s as ReportSectionId)) as ReportSectionId[]) : d.sections;
  const categories = Array.isArray(o.categories) ? (o.categories.filter((s) => ALL_CATS.includes(s as ReportCategory)) as ReportCategory[]) : d.categories;
  return {
    sections,
    categories,
    confidence: o.confidence === "all" || o.confidence === "verified" || o.confidence === "min" ? o.confidence : d.confidence,
    minConfidence: clampN(o.minConfidence, 0, 100, d.minConfidence),
    includeIgnored: typeof o.includeIgnored === "boolean" ? o.includeIgnored : d.includeIgnored,
    images: o.images === "none" || o.images === "small" || o.images === "medium" || o.images === "large" ? o.images : d.images,
    maxMedia: clampN(o.maxMedia, 0, 5000, d.maxMedia),
    maxItemsPerList: clampN(o.maxItemsPerList, 0, 100000, d.maxItemsPerList),
    maxConnRows: clampN(o.maxConnRows, 0, 100000, d.maxConnRows),
    logLines: clampN(o.logLines, 0, 100000, d.logLines),
    paper: o.paper === "Letter" || o.paper === "A3" ? o.paper : "A4",
    landscape: o.landscape === true,
    title: str(o.title, 200),
    classification: typeof o.classification === "string" ? o.classification.slice(0, 80) : d.classification,
    recipient: str(o.recipient, 200),
    analyst: str(o.analyst, 120),
    reviewer: str(o.reviewer, 120),
    notes: str(o.notes, 20000),
  };
}

export const IMAGE_WIDTH: Record<ReportSpec["images"], number> = { none: 0, small: 260, medium: 480, large: 900 };
