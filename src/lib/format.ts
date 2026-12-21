// أدوات عرض موحّدة مشتركة بين الواجهة والمحرّك (بلا تبعيات خادم).
// P-16: موحّد زمني واحد · P-20: فكّ HTML Entities · P-06: تصنيف الأخطاء · P-03: التقدّم وETA

/* ============================ P-16: التاريخ الموحّد ============================ */

const pad = (n: number) => String(n).padStart(2, "0");

/** إزاحة المنطقة الزمنية الصريحة: UTC+03:00 */
export function tzLabel(d = new Date()): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  return `UTC${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

function toDate(v: string | number | Date | null | undefined): Date | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    const d = new Date(v < 1e12 ? v * 1000 : v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = String(v).trim();
  // «2021-11-04 19:57:29» بلا منطقة: نعامله كـ UTC (صيغ المنصات)
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s) ? `${s.replace(" ", "T")}Z` : s;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * الصيغة الموحّدة الوحيدة في كل الواجهة والتصدير: `YYYY-MM-DD HH:mm:ss` بالتوقيت المحلي.
 * opts.tz يضيف التوقيت الصريح، opts.time=false للتاريخ فقط، opts.seconds=false لإخفاء الثواني.
 */
export function fmtTs(
  v: string | number | Date | null | undefined,
  opts: { time?: boolean; seconds?: boolean; tz?: boolean } = {},
): string {
  const d = toDate(v);
  if (!d) return v ? String(v).slice(0, 19) : "—";
  const { time = true, seconds = true, tz = false } = opts;
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (!time) return date;
  const t = `${pad(d.getHours())}:${pad(d.getMinutes())}${seconds ? `:${pad(d.getSeconds())}` : ""}`;
  return `${date} ${t}${tz ? ` ${tzLabel(d)}` : ""}`;
}

/** الوقت فقط بالصيغة الموحّدة HH:mm:ss (لسطور السجل) */
export function fmtClock(v: string | number | Date | null | undefined): string {
  const d = toDate(v);
  if (!d) return "—";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** ISO UTC صريح للتصدير */
export function fmtIsoUtc(v: string | number | Date | null | undefined): string {
  const d = toDate(v);
  return d ? d.toISOString() : "";
}

/** مدة مقروءة: 1س 04د 12ث */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}ث`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}د ${pad(s % 60)}ث`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}س ${pad(m % 60)}د`;
  return `${Math.floor(h / 24)}ي ${h % 24}س`;
}

/** عدّاد تنازلي حتى تاريخ (P-15): «بعد 23س 10د» أو «انتهى» */
export function fmtCountdown(v: string | Date | null | undefined, now = Date.now()): string {
  const d = toDate(v ?? null);
  if (!d) return "∞";
  const diff = d.getTime() - now;
  if (diff <= 0) return "انتهى";
  return `بعد ${fmtDuration(diff)}`;
}

/* ============================ P-20: فكّ HTML Entities ============================ */

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", bull: "•", hellip: "…",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  copy: "©", reg: "®", trade: "™", deg: "°", times: "×", divide: "÷", euro: "€", pound: "£", yen: "¥",
  cent: "¢", sect: "§", para: "¶", rarr: "→", larr: "←", uarr: "↑", darr: "↓", harr: "↔", hearts: "♥",
  star: "☆", check: "✓", zwj: "\u200d", zwnj: "\u200c", lrm: "\u200e", rlm: "\u200f", shy: "",
  iexcl: "¡", iquest: "¿", eacute: "é", egrave: "è", aacute: "á", agrave: "à", oacute: "ó", uacute: "ú",
  ntilde: "ñ", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", szlig: "ß",
};

/** يفكّ كل الكيانات المسمّاة والرقمية (&#39; &#x27; &middot;) — يُطبَّق قبل التخزين وقبل العرض */
export function decodeEntities(s: string): string;
export function decodeEntities(s: string | null | undefined): string | null | undefined;
export function decodeEntities(s: string | null | undefined): string | null | undefined {
  if (s == null || typeof s !== "string" || !s.includes("&")) return s;
  let out = s;
  // تمريرتان لمعالجة الترميز المزدوج «&amp;middot;»
  for (let i = 0; i < 2 && out.includes("&"); i++) {
    out = out.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]{1,8});/gi, (m, g: string) => {
      if (g[0] === "#") {
        const code = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m;
        try {
          return String.fromCodePoint(code);
        } catch {
          return m;
        }
      }
      const v = NAMED[g.toLowerCase()];
      return v ?? m;
    });
  }
  return out;
}

/** فكّ متعمّق لكل السلاسل داخل كائن (للبيانات قبل التخزين) */
export function decodeDeep<T>(v: T, depth = 0): T {
  if (depth > 6 || v == null) return v;
  if (typeof v === "string") return decodeEntities(v) as unknown as T;
  if (Array.isArray(v)) return v.map((x) => decodeDeep(x, depth + 1)) as unknown as T;
  if (typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = decodeDeep(x, depth + 1);
    return o as T;
  }
  return v;
}

/* ============================ P-06: تصنيف الأخطاء ============================ */

export type ErrorKind = "transient" | "final" | "policy";

export interface ClassifiedError {
  kind: ErrorKind;
  code: string;
  /** رسالة مفهومة بدل الخطأ البرمجي الخام */
  human: string;
  /** القرار حسب شجرة القرار */
  decision: string;
  retryable: boolean;
}

export const ERROR_KIND_LABELS: Record<ErrorKind, string> = {
  transient: "مؤقت",
  final: "نهائي",
  policy: "سياسة",
};

export const ERROR_KIND_STYLES: Record<ErrorKind, string> = {
  transient: "text-amber-300 bg-amber-500/10 ring-amber-500/30",
  final: "text-rose-300 bg-rose-500/10 ring-rose-500/30",
  policy: "text-violet-300 bg-violet-500/10 ring-violet-500/30",
};

/** شجرة القرار المعروضة (قرار ثنائي لكل عقدة) */
export const ERROR_DECISION_TREE: { q: string; yes: string; no: string }[] = [
  { q: "هل السبب سياسة استبعاد/نطاق/حصة أو محتوى محظور؟", yes: "سياسة ← استبعاد مُعلن، لا إعادة", no: "تابع" },
  { q: "هل الخطأ شبكي/مهلة/حدّ طلبات/5xx/CAPTCHA؟", yes: "مؤقت ← إعادة تلقائية حتى 3 مرات بتراجع أُسّي", no: "تابع" },
  { q: "هل المورد غير موجود (404/حساب محذوف/مدخل غير صالح)؟", yes: "نهائي ← إقرار وتوثيق، لا إعادة", no: "نهائي (برمجي) ← تصعيد للمحقق الأول T2" },
];

const RULES: { re: RegExp; kind: ErrorKind; code: string; human: string }[] = [
  // حدّ الطلبات أولاً: GitHub وغيره يعيدون 403 عند تجاوز الحد — هذا مؤقت لا «صلاحية»
  { re: /(429|rate.?limit|too many requests|حد{1}ّ?\s*(ال)?طلبات|secondary rate|abuse detection)/i, kind: "transient", code: "RATE_LIMIT", human: "تجاوز حدّ الطلبات مؤقتاً" },
  // خدمة مشغولة/مزدحمة مؤقتاً (Wayback وغيره) — مؤقت يُعاد
  { re: /(مشغول مؤقتاً|busy|overloaded|try again later|temporarily unavailable)/i, kind: "transient", code: "UPSTREAM_BUSY", human: "الخدمة البعيدة مشغولة مؤقتاً" },
  // المنصة تحجب الزوار الآليين/خوادم السحابة (LinkedIn 999 · Facebook 400 · Reddit Blocked) — قيد منصة لا خلل
  { re: /(HTTP 999|\b999\b|HTTP 400|حجب|محجوب|غير متاح علناً|login required|authwall|يتطلب تسجيل الدخول|Blocked)/i, kind: "policy", code: "PLATFORM_BLOCK", human: "المنصة تحجب الوصول الآلي" },
  // سياسة
  { re: /(محظور|blocked|excluded|مستبعد|policy|نطاق التحقيق|quota|حصة|scope|SSRF|داخلي)/i, kind: "policy", code: "POLICY", human: "مُستبعد وفق سياسة النطاق/الحماية" },
  { re: /(401|403|forbidden|unauthori[sz]ed|مفتاح.*(غير|مطلوب)|api key|token required)/i, kind: "policy", code: "AUTH", human: "يتطلب مفتاحاً/صلاحية غير متوفرة" },
  // مؤقت
  { re: /(timeout|timed out|مهلة|ETIMEDOUT|ESOCKETTIMEDOUT|aborted|AbortError)/i, kind: "transient", code: "TIMEOUT", human: "انتهت مهلة الاستجابة" },
  { re: /(captcha|challenge|cloudflare|bot check|cf-chl)/i, kind: "transient", code: "CAPTCHA", human: "صفحة تحقق بشري (CAPTCHA) — كُشفت" },
  { re: /(ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|socket hang up|network|fetch failed|dns lookup failed|ENOTFOUND)/i, kind: "transient", code: "NETWORK", human: "تعذّر الاتصال الشبكي/DNS" },
  { re: /(\b5\d\d\b|bad gateway|service unavailable|gateway timeout)/i, kind: "transient", code: "UPSTREAM_5XX", human: "خطأ مؤقت في الخادم البعيد" },
  // نهائي
  { re: /(404|not found|غير موجود|لا يوجد|does not exist|suspended|محذوف|deleted)/i, kind: "final", code: "NOT_FOUND", human: "المورد غير موجود" },
  { re: /(غير صالح|invalid|malformed|unsupported|غير مدعوم)/i, kind: "final", code: "INVALID_INPUT", human: "مدخل غير صالح لهذه الوحدة" },
  { re: /(not iterable|undefined|null|TypeError|ReferenceError|SyntaxError|Cannot read|is not a function|Unexpected token)/i, kind: "final", code: "BUG", human: "خطأ برمجي داخلي في الوحدة (مُصعَّد)" },
  { re: /أُوقف يدوياً/, kind: "policy", code: "STOPPED", human: "أوقفه المحقق يدوياً" },
];

export function classifyError(raw: string | null | undefined): ClassifiedError {
  const s = String(raw ?? "");
  // «أُوقف يدوياً» قبل قاعدة aborted
  const order = s.includes("أُوقف يدوياً") ? [RULES[RULES.length - 1], ...RULES] : RULES;
  for (const r of order) {
    if (r.re.test(s)) {
      return {
        kind: r.kind,
        code: r.code,
        human: r.human,
        retryable: r.kind === "transient",
        decision:
          r.kind === "transient" ? "إعادة تلقائية ×3 (تراجع أُسّي) ثم إقرار" : r.kind === "policy" ? "استبعاد مُعلن — لا إجراء" : r.code === "BUG" ? "إقرار + تصعيد T2" : "إقرار نهائي",
      };
    }
  }
  return { kind: "final", code: "UNKNOWN", human: "خطأ غير مصنّف", retryable: false, decision: "إقرار + مراجعة T2" };
}

/* ============================ P-03: التقدّم وETA ============================ */

export interface ProgressInfo {
  done: number;
  remaining: number;
  running: number;
  pct: number;
  /** ms */
  etaMs: number | null;
  /** كيانات/دقيقة */
  genRate: number;
  consRate: number;
  /** growing = الطابور ينمو أسرع من الاستهلاك */
  trend: "growing" | "shrinking" | "stable";
}

export function computeProgress(p: {
  done: number;
  remaining: number;
  running: number;
  avgEntityMs: number | null;
  concurrency: number;
  genPerMin: number;
  consPerMin: number;
}): ProgressInfo {
  const total = p.done + p.remaining + p.running;
  const pct = total ? Math.round((p.done / total) * 1000) / 10 : 0;
  let eta: number | null = null;
  if (p.remaining + p.running > 0) {
    if (p.consPerMin > 0) {
      const net = p.consPerMin - Math.max(0, p.genPerMin - p.consPerMin) * 0.5;
      eta = ((p.remaining + p.running) / Math.max(net, p.consPerMin * 0.25)) * 60000;
    } else if (p.avgEntityMs) {
      eta = ((p.remaining + p.running) * p.avgEntityMs) / Math.max(1, p.concurrency);
    }
  } else eta = 0;
  const diff = p.genPerMin - p.consPerMin;
  return {
    done: p.done,
    remaining: p.remaining,
    running: p.running,
    pct,
    etaMs: eta,
    genRate: Math.round(p.genPerMin * 10) / 10,
    consRate: Math.round(p.consPerMin * 10) / 10,
    trend: Math.abs(diff) < 0.5 ? "stable" : diff > 0 ? "growing" : "shrinking",
  };
}

/* ============================ مساعدات عامة ============================ */

/** بصمة نصية قصيرة ثابتة (FNV-1a 32-bit) — لبصمة الإعدادات (P-09) */
export function fingerprint(obj: unknown): string {
  const s = stableStringify(obj);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(",")}}`;
}

/** فرق مسطّح بين كائنين (P-08 معاينة أثر القوالب) */
export function flatDiff(a: unknown, b: unknown, prefix = ""): { path: string; from: unknown; to: unknown }[] {
  const out: { path: string; from: unknown; to: unknown }[] = [];
  const isObj = (x: unknown) => x !== null && typeof x === "object" && !Array.isArray(x);
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const k of keys) out.push(...flatDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], prefix ? `${prefix}.${k}` : k));
    return out;
  }
  if (stableStringify(a) !== stableStringify(b)) out.push({ path: prefix, from: a, to: b });
  return out;
}
