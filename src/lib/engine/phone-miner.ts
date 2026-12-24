/**
 * محرّك أرقام الهواتف (2026-12-23): كل صيغ الكتابة — واتساب · دولي · دولي بلا «+» · محلي · محلي بلا صفر — مع استدلال البلد من
 * النص المحيط ثم من تلميحات الهدف، بدل نسبة الرقم لأول دولة صالحة في القائمة. بلا اعتماد على بقية المحرك (يستخدمه util والمنجم).
 */
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";

const CUE_PHONE =
  /(واتس|وتس|واتساب|whats?\s?app|\bwa\b|جوال|موبايل|موبيل|محمول|هاتف|تلفون|تليفون|تيلفون|رقم|اتصال|اتصل|للتواصل|تواصل|للطلب|للحجز|للاستفسار|call|phone|mobile|\btel\b|\bcell\b|contact|\bsms\b|signal|imo|ايمو|viber|فايبر|📞|☎|📱|📲|✆|🤙|(?:^|[\s|])[جتم]\s*[:/])/i;
const NOT_PHONE_AFTER = /^\s*(?:ريال|ر\.س|دولار|درهم|دينار|جنيه|ليرة|\$|€|£|usd|sar|aed|yer|egp|%|views|مشاهدة|مشاهده|متابع|follow|like|ألف|الف|مليون|kg|km|cm|mm|gb|mb)/i;
const NOT_PHONE_BEFORE = /(\$|€|£|\bid\b\s*[:#]?|isbn|issn|doi|order|invoice|ticket|رقم الطلب|رقم العضوية|سجل تجاري|السجل التجاري|رقم الترخيص|ترخيص رقم|c\.?r\.?|version|v)\s*[:#]?\s*$/i;

const COUNTRY_WORDS: [CountryCode, RegExp][] = [
  ["YE", /🇾🇪|اليمن|يمني|صنعاء|عدن(?!\p{L})|تعز|حضرموت|المكلا|الحديدة|الحديده|م[أا]رب|ذمار|شبوة|شبوه|سيئون|yemen|sana'?a|\baden\b|taiz/iu],
  ["SA", /🇸🇦|السعودي|الرياض|جدة|جده(?!\p{L})|مكة|مكه|المدينة المنورة|الدمام|الخبر(?!\p{L})|الطائف|تبوك|القصيم|بريدة|جازان|جيزان|نجران|[أا]بها|\bksa\b|saudi|riyadh|jeddah|dammam|makkah|\bstc\b/iu],
  ["AE", /🇦🇪|الإمارات|الامارات|دبي|[أا]بوظبي|[أا]بو ظبي|الشارقة|عجمان|\buae\b|dubai|abu dhabi|sharjah/iu],
  ["EG", /🇪🇬|مصر(?!\p{L}{2})|القاهرة|القاهره|الاسكندرية|الإسكندرية|الجيزة|المنصورة|طنطا|egypt|cairo|alexandria|\bgiza\b/iu],
  ["IQ", /🇮🇶|العراق|عراقي|بغداد|البصرة|الموصل|[أا]ربيل|كربلاء|النجف|iraq|baghdad|basra|erbil/iu],
  ["JO", /🇯🇴|الأردن|الاردن|عم[ّ]?ان الاردن|[إا]ربد|الزرقاء|jordan|\bamman\b/iu],
  ["KW", /🇰🇼|الكويت|kuwait/iu],
  ["QA", /🇶🇦|قطر(?!\p{L})|الدوحة|qatar|\bdoha\b/iu],
  ["BH", /🇧🇭|البحرين|المنامة|bahrain|manama/iu],
  ["OM", /🇴🇲|سلطنة عمان|سلطنة عُمان|مسقط|صلالة|\boman\b|muscat|salalah/iu],
  ["LB", /🇱🇧|لبنان|بيروت|طرابلس لبنان|lebanon|beirut/iu],
  ["SY", /🇸🇾|سوريا|سورية|دمشق|حلب|حمص|اللاذقية|syria|damascus|aleppo/iu],
  ["PS", /🇵🇸|فلسطين|غزة|رام الله|القدس|نابلس|الخليل|palestine|\bgaza\b|ramallah/iu],
  ["SD", /🇸🇩|السودان|الخرطوم|sudan|khartoum/iu],
  ["LY", /🇱🇾|ليبيا|طرابلس|بنغازي|libya|tripoli|benghazi/iu],
  ["TN", /🇹🇳|تونس|صفاقس|سوسة|tunisia|\btunis\b/iu],
  ["DZ", /🇩🇿|الجزائر|وهران|قسنطينة|algeria|\boran\b/iu],
  ["MA", /🇲🇦|المغرب|الدار البيضاء|الرباط|مراكش|طنجة|فاس(?!\p{L})|morocco|casablanca|rabat|marrakech/iu],
  ["TR", /🇹🇷|تركيا|اسطنبول|إسطنبول|[أا]نقرة|turkey|türkiye|istanbul|ankara/iu],
  ["US", /🇺🇸|\busa\b|united states|new york|california|texas/iu],
  ["GB", /🇬🇧|بريطانيا|لندن|united kingdom|\blondon\b/iu],
  ["DE", /🇩🇪|[أا]لمانيا|برلين|germany|berlin/iu],
];
export const COUNTRY_AR: Partial<Record<CountryCode, string>> = { YE: "اليمن", SA: "السعودية", AE: "الإمارات", EG: "مصر", IQ: "العراق", JO: "الأردن", KW: "الكويت", QA: "قطر", BH: "البحرين", OM: "عُمان", LB: "لبنان", SY: "سوريا", PS: "فلسطين", SD: "السودان", LY: "ليبيا", TN: "تونس", DZ: "الجزائر", MA: "المغرب", TR: "تركيا", US: "الولايات المتحدة", GB: "بريطانيا", DE: "ألمانيا" };
const LOCAL_CC: CountryCode[] = ["YE", "SA", "EG", "AE", "IQ", "JO", "SY", "LB", "KW", "QA", "OM", "BH", "PS", "SD", "LY", "MA", "DZ", "TN", "TR"];
/** بادئات دولية تُكتب كثيراً بلا «+» في المنشورات العربية */
const BARE_INTL = /^(?:967|966|971|964|962|963|961|965|968|973|974|970|249|218|216|213|212|20|90)\d{8,10}$/;

export function countryHints(text: string): CountryCode[] {
  return COUNTRY_WORDS.filter(([, re]) => re.test(text)).map(([c]) => c);
}

const badDigits = (d: string) => /^(\d)\1{5,}/.test(d) || /(\d)\1{7,}/.test(d) || /1234567|0123456|9876543|7654321/.test(d);
const isMobile = (t?: string) => t === "MOBILE" || t === "FIXED_LINE_OR_MOBILE";

export interface PhoneHit {
  e164: string;
  index: number;
  length: number;
  country?: string;
  how: "whatsapp_link" | "intl" | "intl_no_plus" | "local" | "local_no_zero";
  guessed?: boolean;
  cue: boolean;
  alternatives?: string[];
}

/** استخراج الهواتف بكل صيغها؛ البلد يُستدل من النص ثم من تلميحات الهدف — ولا يُنسب لأول دولة صالحة عشوائياً */
export function minePhones(t: string, extra: CountryCode[] = []): PhoneHit[] {
  const out: PhoneHit[] = [];
  const seen = new Set<string>();
  const push = (p: PhoneHit) => {
    if (seen.has(p.e164)) return;
    seen.add(p.e164);
    out.push(p);
  };
  for (const m of t.matchAll(/(?:wa\.me\/|whatsapp\.com\/send\/?\?[^"'<>\s]*?phone=|whatsapp:\/\/send\?phone=)(?:%2B|\+)?([1-9]\d{7,14})/gi)) {
    const pn = parsePhoneNumberFromString(`+${m[1]}`);
    if (pn?.isValid()) push({ e164: pn.number, index: m.index, length: m[0].length, country: pn.country, how: "whatsapp_link", cue: true });
  }
  const masked = t.replace(/https?:\/\/\S+/g, (x) => " ".repeat(x.length));
  const hints = [...new Set([...countryHints(t), ...extra])];
  const tryOne = (rawIn: string, index: number, length: number) => {
    const plus = /^\s*\(?\+/.test(rawIn);
    let d = rawIn.replace(/\D/g, "");
    if (d.length < 7) return;
    const before = masked.slice(Math.max(0, index - 48), index);
    const after = masked.slice(index + length, index + length + 28);
    if (NOT_PHONE_AFTER.test(after) || NOT_PHONE_BEFORE.test(before)) return;
    if (/^(?:19|20)\d{2}[-/. ](?:0?[1-9]|1[0-2])[-/. ]\d{1,2}/.test(rawIn.trim()) || /^\d{1,2}[-/. ]\d{1,2}[-/. ](?:19|20)\d{2}$/.test(rawIn.trim())) return;
    const cue = CUE_PHONE.test(before) || CUE_PHONE.test(after);
    if (plus || d.startsWith("00")) {
      d = plus ? d.replace(/^00/, "") : d.slice(2);
      if (d.length < 8 || d.length > 15 || badDigits(d)) return;
      const pn = parsePhoneNumberFromString(`+${d}`);
      if (pn?.isValid()) push({ e164: pn.number, index, length, country: pn.country, how: "intl", cue });
      return;
    }
    if (d.length > 13 || badDigits(d)) return;
    if (BARE_INTL.test(d)) {
      const pn = parsePhoneNumberFromString(`+${d}`);
      if (pn?.isValid() && (isMobile(pn.getType()) || cue)) return push({ e164: pn.number, index, length, country: pn.country, how: "intl_no_plus", cue });
    }
    const local0 = d.startsWith("0");
    // بلا صفر: 9 أرقام تبدأ بـ7 (اليمن) أو 5 (السعودية/الإمارات)، 10 تبدأ بـ7 (العراق)، 8 (الخليج) — يلزم سياق اتصال أو بلد
    const short = !local0 && ((d.length === 9 && /^[57]/.test(d)) || (d.length === 10 && /^7[3-9]/.test(d)) || (d.length === 8 && /^[3-79]/.test(d)));
    if (!local0 && !short) return;
    if (local0 && (d.length < 8 || d.length > 12)) return;
    if (short && !cue && !(d.length === 9 && hints.length)) return;
    if (short && d.length === 8 && !(cue && hints.some((c) => ["KW", "QA", "OM", "BH", "LB", "TN"].includes(c)))) return;
    const valid = (cc: CountryCode) => {
      const pn = parsePhoneNumberFromString(d, cc);
      return pn?.isValid() && pn.country === cc ? pn : null;
    };
    const order = [...hints.filter((c) => LOCAL_CC.includes(c) || ["US", "GB", "DE"].includes(c)), ...LOCAL_CC.filter((c) => !hints.includes(c))];
    const hinted = hints.map((c) => ({ c, pn: valid(c) })).filter((x) => x.pn);
    const mob = order.map((c) => ({ c, pn: valid(c) })).filter((x) => x.pn && isMobile(x.pn.getType()));
    const pick = hinted.find((x) => isMobile(x.pn!.getType())) ?? (hinted.length && cue ? hinted[0] : undefined) ?? mob[0] ?? (cue ? order.map((c) => ({ c, pn: valid(c) })).find((x) => x.pn) : undefined);
    if (!pick?.pn) return;
    const guessed = !hints.includes(pick.c);
    push({
      e164: pick.pn.number,
      index,
      length,
      country: pick.c,
      how: local0 ? "local" : "local_no_zero",
      guessed: guessed && mob.length > 1,
      cue,
      alternatives: guessed && mob.length > 1 ? mob.slice(1, 4).map((x) => x.pn!.number) : undefined,
    });
  };
  for (const m of masked.matchAll(/(?<![\w@#.,:/=\-]|\d )(\(?\+?\d[\d\s().\-]{5,24}\d)(?!\d|[A-Za-z_]|[.,:/]\d)/g)) {
    const raw = m[1];
    const digits = raw.replace(/\D/g, "").length;
    if (digits > 15 || (digits > 13 && !/^\(?\+|^00/.test(raw))) {
      // رقمان ملتصقان بشرطة/مسافة: «777111222-733444555»
      for (const c of raw.matchAll(/\+?\d{7,13}/g)) tryOne(c[0], m.index + c.index, c[0].length);
    } else tryOne(raw, m.index, raw.length);
  }
  return out;
}

