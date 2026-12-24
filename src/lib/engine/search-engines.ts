// محركات البحث المتقدم + قارئ صفحات النتائج
// ------------------------------------------------------------------------------------------------
// المشكلة السابقة: Bing يتجاهل علامات الاقتباس من عناوين مراكز البيانات (يعيد صفحات Amazon عامة)،
// وDuckDuckGo يعيد 202 (تحدٍّ آلي)، وBrave يحجب بعد ~10 طلبات → البحث «يعمل» لكن لا يلتقط شيئاً.
// الحل:
//  1) محركات تعمل فعلاً من الخوادم ونتائجها حقيقية: Yahoo! Japan (فهرس Google) · Seznam (فهرس مستقل)
//     · Naver · Mwmbl (JSON) · Brave · DuckDuckGo · Bing — مع قاطع دائرة لكل محرك (حجب = توقف 10 دقائق)
//     وإحصاءات حيّة لكل محرك (نتائج/مطابقة/حالة).
//  2) قارئ صفحات: يفتح صفحات النتائج نفسها (مباشرة، ثم عبر قارئ r.jina.ai عند الحجب) ويقرأ:
//     العنوان والوصف والكاتب والتاريخ والصورة، مقاطع السياق حول كل ذكر للهدف، البريد/الهواتف/الحسابات
//     القريبة من الذكر — ويؤكّد وجود الهدف في الصفحة حتى لو لم يظهر في مقتطف المحرك.
import * as cheerio from "cheerio";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { classifyUrl, isXPostUrl } from "@/lib/detect";
import { loadEngineBlocks, persistEngineBlock, recordEngineSuccess, recordEngineUse } from "./module-stats";
import { geoHttp } from "./relay";
import { countryHints } from "./phone-miner";
import { mineText } from "./text-miner";
import { extractEmails, extractPhones, extractUrls, hostOf, http, isGarbageText, LOGIN_WALL_RE, normAr, parsePage, readerFetch, toAsciiDigits } from "./util";

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  engine: string;
}

export type EngineId = "x_realtime" | "yahoo_jp" | "seznam" | "naver" | "mwmbl" | "brave" | "duckduckgo" | "ddg_lite" | "bing" | "serpapi" | "google_cse" | "searxng" | "so360" | "yandex_images";

export const ENGINE_LABELS: Record<EngineId, string> = {
  x_realtime: "X عبر Yahoo Realtime",
  yahoo_jp: "Yahoo! Japan (فهرس Google)",
  seznam: "Seznam (فهرس مستقل)",
  naver: "Naver",
  mwmbl: "Mwmbl",
  brave: "Brave Search",
  duckduckgo: "DuckDuckGo",
  ddg_lite: "DuckDuckGo Lite",
  bing: "Bing",
  serpapi: "Google (SerpAPI)",
  google_cse: "Google CSE",
  searxng: "SearXNG",
  so360: "360 Search",
  yandex_images: "Yandex Images (بحث عكسي بالصورة)",
};

const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HTML_HEADERS = { "user-agent": BROWSER_UA, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-language": "en-US,en;q=0.9,ar;q=0.8" };

/* ------------------------------------------ قاطع الدائرة لكل محرك ------------------------------------------ */
// التحديث 2026-12-20: الحالة تُحفظ الآن في القاعدة (engine:<id> بـ api_status) فتصمد عبر دفعات serverless
// وinstances المتعددة — سابقاً كانت Map في الذاكرة فقط فتضيع مع كل دفعة وتُعاد محاولة المحجوب.

const breaker = new Map<string, { until: number; reason: string }>();
const failureStreak = new Map<EngineId, number>();
export class EngineBlocked extends Error {}

async function guard(id: EngineId) {
  const b = breaker.get(id);
  if (b && Date.now() < b.until) throw new EngineBlocked(`${ENGINE_LABELS[id]} محجوب مؤقتاً (${b.reason})`);
  const persisted = await loadEngineBlocks();
  const d = persisted.get(id);
  if (d && Date.now() < d.until) {
    breaker.set(id, d);
    throw new EngineBlocked(`${ENGINE_LABELS[id]} محجوب مؤقتاً (${d.reason})`);
  }
}
function trip(id: EngineId, reason: string, minutes = 10) {
  breaker.set(id, { until: Date.now() + minutes * 60_000, reason });
  void persistEngineBlock(id, reason);
}
/** أخطاء الشبكة/5xx المتكررة ليست نتائج فارغة؛ نفتَح القاطع بعد مرتين كي لا تتكرر على كل كيان. */
function noteEngineFailure(id: EngineId, message: string) {
  if (!/(timeout|timed out|HTTP 5\d\d|fetch failed|network|ECONN|ENOTFOUND|EAI_AGAIN)/i.test(message)) return;
  const n = (failureStreak.get(id) ?? 0) + 1;
  failureStreak.set(id, n);
  if (n >= 2) trip(id, "أخطاء شبكة/خادم متكررة", 5);
}
export async function isEngineBlocked(id: EngineId): Promise<boolean> {
  try {
    await guard(id);
    return false;
  } catch {
    return true;
  }
}
export function tripEngine(id: EngineId, reason: string, minutes = 10) {
  trip(id, reason, minutes);
}
function checkStatus(id: EngineId, status: number, body = "") {
  if (status === 429 || status === 403 || status === 202 || /captcha|unusual traffic|are you a robot|anomaly/i.test(body.slice(0, 4000))) {
    // حدّ الدقيقة لا يوقف أفضل فهرس عشر دقائق (ولا يُثبَّت في القاعدة لبقية النسخ)
    if (id === "yahoo_jp" && status === 429) breaker.set(id, { until: Date.now() + 45_000, reason: "حد الدقيقة" });
    else trip(id, status === 200 ? "تحدٍّ آلي" : `HTTP ${status}`);
    throw new EngineBlocked(`${ENGINE_LABELS[id]}: HTTP ${status}${status === 200 ? " (تحدٍّ آلي)" : ""}`);
  }
  if (status < 200 || status >= 300) throw new Error(`${ENGINE_LABELS[id]}: HTTP ${status}`);
}
export function engineBreakerState(): Record<string, { blocked_until: string; reason: string }> {
  const o: Record<string, { blocked_until: string; reason: string }> = {};
  for (const [k, v] of breaker) if (Date.now() < v.until) o[k] = { blocked_until: new Date(v.until).toISOString(), reason: v.reason };
  return o;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/* ------------------------------------------ المحركات ------------------------------------------ */

/** Yahoo! Japan أفضل فهرس متاح ويحدّ العنوان عند الدفعات المتزامنة (429): دور واحد بفاصل قصير بين الطلبات */
let yahooNext = 0;
async function yahooTurn(signal: AbortSignal) {
  const wait = yahooNext - Date.now();
  yahooNext = Math.max(Date.now(), yahooNext) + 700;
  if (wait > 0) await new Promise((res) => setTimeout(res, Math.min(wait, 12_000)));
  if (signal.aborted) throw new Error("أُلغي");
}

/** Yahoo! Japan — نتائج فهرس Google دون مفتاح، يحترم علامات الاقتباس، روابط مباشرة */
export async function yahooJpSearch(q: string, pages: number, signal: AbortSignal, term = ""): Promise<SearchHit[]> {
  await guard("yahoo_jp");
  const out: SearchHit[] = [];
  for (let p = 0; p < Math.max(1, Math.min(pages, 3)); p++) {
    await yahooTurn(signal);
    const r = await geoHttp(`https://search.yahoo.co.jp/search?p=${encodeURIComponent(q)}&ei=UTF-8${p ? `&b=${p * 10 + 1}` : ""}`, { timeout: 14000, signal, trusted: true, headers: HTML_HEADERS, maxBytes: 2_500_000 });
    checkStatus("yahoo_jp", r.status, r.text.includes("sw-Card") ? "" : r.text);
    const $ = cheerio.load(r.text);
    let n = 0;
    $(".sw-Card.Algo, .Algo").each((_, el) => {
      const a = $(el).find("a.sw-Card__titleInner, .sw-Card__title a").first();
      const href = a.attr("href") ?? "";
      if (!/^https?:\/\//i.test(href) || /(^|\.)yahoo\.co\.jp$/i.test(hostOf(href))) return;
      const title = clean(a.find("h3").text() || a.text());
      const snippet = clean($(el).find(".sw-Card__summary").first().text());
      if (out.some((x) => x.url === href)) return;
      out.push({ title, url: href, snippet, engine: "yahoo_jp" });
      n++;
    });
    // الصفحة الثانية تستحق الطلب فقط إن كانت الأولى مليئة بذكر الهدف فعلاً (وإلا أسقط Google الاقتباس وبقيتها عشوائي)
    if (n < 5 || (term && out.filter((h) => mentionsTerm(`${h.title} ${h.snippet} ${decodeURIComponentSafe(h.url)}`, term)).length < 5)) break;
  }
  return out;
}

/** Seznam — محرك بفهرس مستقل، يعمل من عناوين مراكز البيانات بثبات */
export async function seznamSearch(q: string, pages: number, signal: AbortSignal): Promise<SearchHit[]> {
  await guard("seznam");
  const out: SearchHit[] = [];
  for (let p = 0; p < Math.max(1, Math.min(pages, 2)); p++) {
    const r = await http(`https://search.seznam.cz/?q=${encodeURIComponent(q)}${p ? `&from=${p * 10}` : ""}`, { timeout: 14000, signal, trusted: true, headers: HTML_HEADERS, maxBytes: 2_000_000 });
    checkStatus("seznam", r.status, r.text);
    const $ = cheerio.load(r.text);
    let n = 0;
    $('a[data-e-a="heading"]').each((_, el) => {
      const a = $(el);
      const href = a.attr("href") ?? "";
      if (!/^https?:\/\//i.test(href) || /seznam\.cz$/i.test(hostOf(href))) return;
      const title = clean(a.text());
      // كتلة النتيجة = أقرب أصل يحمل data-e-b-n ويحتوي العنوان والمقتطف
      let block = a.parent();
      for (let i = 0; i < 6 && block.length; i++) {
        if (block.find('[data-e-b-n]').length && block.text().length > title.length + 30) break;
        block = block.parent();
      }
      const snippet = clean(block.find('[data-e-b-n] span, [data-e-b-n] div').last().text() || block.text().replace(title, "")).slice(0, 400);
      if (out.some((x) => x.url === href)) return;
      out.push({ title, url: href, snippet, engine: "seznam" });
      n++;
    });
    if (n < 5) break;
  }
  return out;
}

/** محلّل SERP عام: يجمع الروابط الخارجية مع نص أصغر كتلة تحويها (لمحركات ذات أصناف CSS مُشفّرة مثل Naver) */
function genericSerp($: cheerio.CheerioAPI, engineHost: RegExp, engine: string): SearchHit[] {
  const out: SearchHit[] = [];
  const seen = new Set<string>();
  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (!/^https?:\/\//i.test(href)) return;
    const h = hostOf(href);
    if (!h || engineHost.test(h)) return;
    let u: URL;
    try {
      u = new URL(href);
    } catch {
      return;
    }
    if (u.pathname === "/" && !u.search) return; // شعار الموقع وحده
    const key = href.replace(/[#].*$/, "");
    if (seen.has(key)) return;
    let block = $(el).parent();
    for (let i = 0; i < 8 && block.length; i++) {
      const len = block.text().length;
      if (len >= 80) break;
      block = block.parent();
    }
    const text = clean(block.text());
    if (text.length < 20 || text.length > 1500) return;
    seen.add(key);
    const anchors = block.find(`a[href="${href.replace(/"/g, '\\"')}"]`).map((_, x) => clean($(x).text())).get();
    const title = anchors.filter((t) => t && !/새 창 열림/.test(t)).sort((a, b) => b.length - a.length)[0]?.replace(/새 창 열림/g, "").trim() || h;
    out.push({ title: title.slice(0, 200), url: href, snippet: text.replace(/새 창 열림/g, "").replace(title, "").trim().slice(0, 400), engine });
  });
  return out;
}

export async function naverSearch(q: string, signal: AbortSignal): Promise<SearchHit[]> {
  await guard("naver");
  // where=web = نتائج الويب وحدها (الصفحة العامة تخلطها بإعلانات ومدونات كورية)
  const r = await http(`https://search.naver.com/search.naver?where=web&query=${encodeURIComponent(q)}`, { timeout: 14000, signal, trusted: true, headers: HTML_HEADERS, maxBytes: 3_000_000 });
  checkStatus("naver", r.status, r.text);
  const $ = cheerio.load(r.text);
  const own = /(^|\.)(naver\.com|naver\.net|pstatic\.net|navercorp\.com|nid\.naver\.com)$/i;
  const by = new Map<string, string[]>();
  $("a[data-heatmap-target]").each((_, el) => {
    const t = $(el).attr("data-heatmap-target") ?? "";
    const href = $(el).attr("href") ?? "";
    if (!/^\.?link$/.test(t) || !/^https?:\/\//i.test(href) || own.test(hostOf(href))) return;
    const text = clean($(el).text().replace(/새 창 열림/g, ""));
    const list = by.get(href) ?? [];
    if (text && !list.includes(text)) list.push(text);
    by.set(href, list);
  });
  const out = [...by.entries()].filter(([, t]) => t.length).map(([url, t]) => ({ title: t[0].slice(0, 200), url, snippet: t.slice(1).join(" — ").slice(0, 500), engine: "naver" }));
  return (out.length ? out : genericSerp($, own, "naver")).slice(0, 40);
}

/** 360 (so.com) — فهرس مستقل جيد للمعرّفات واللاتيني، لا يفيد في العربية */
export async function so360Search(q: string, signal: AbortSignal): Promise<SearchHit[]> {
  await guard("so360");
  const r = await http(`https://www.so.com/s?q=${encodeURIComponent(q)}`, { timeout: 12000, signal, trusted: true, headers: { ...HTML_HEADERS, "accept-language": "zh-CN,zh;q=0.8,en;q=0.7" }, maxBytes: 2_000_000 });
  checkStatus("so360", r.status, r.text.includes("res-list") ? "" : r.text);
  const $ = cheerio.load(r.text);
  const out: SearchHit[] = [];
  $("li.res-list").each((_, el) => {
    const a = $(el).find("h3 a").first();
    const href = a.attr("data-mdurl") || a.attr("href") || "";
    if (!/^https?:\/\//i.test(href) || /(^|\.)(so\.com|360\.cn|360kan\.com)$/i.test(hostOf(href)) || out.some((x) => x.url === href)) return;
    out.push({ title: clean(a.text()), url: href, snippet: clean($(el).find(".res-desc, .res-rich, .res-comm-con, p").first().text()).slice(0, 400), engine: "so360" });
  });
  return out;
}

/** Mwmbl — فهرس مفتوح بواجهة JSON (يقبل كلمات بلا اقتباس) */
export async function mwmblSearch(term: string, signal: AbortSignal): Promise<SearchHit[]> {
  await guard("mwmbl");
  const r = await http(`https://api.mwmbl.org/api/v1/search/?s=${encodeURIComponent(term)}`, { timeout: 12000, signal, trusted: true, headers: { accept: "application/json", "user-agent": BROWSER_UA } });
  checkStatus("mwmbl", r.status);
  let arr: { url?: string; title?: { value: string }[]; extract?: { value: string }[] }[] = [];
  try {
    arr = JSON.parse(r.text);
  } catch {
    return [];
  }
  return (Array.isArray(arr) ? arr : [])
    .filter((x) => x.url && /^https?:/i.test(x.url))
    .map((x) => ({ url: x.url!, title: clean((x.title ?? []).map((t) => t.value).join("")), snippet: clean((x.extract ?? []).map((t) => t.value).join("")), engine: "mwmbl" }));
}

/** هل يرد المصطلح في النص؟ أرقام بأي فواصل · نص بتطبيع عربي (بلا اشتراط حدود كلمة) */
export function mentionsTerm(blob: string, term: string): boolean {
  if (!term) return true;
  const d = toAsciiDigits(term).replace(/\D/g, "");
  if (d.length >= 7 && /^[+\d\s().-]+$/.test(toAsciiDigits(term))) return toAsciiDigits(blob).replace(/[\s().\-\u00a0]/g, "").includes(d.slice(-9));
  return normAr(blob).toLowerCase().includes(normAr(term).toLowerCase().replace(/^@/, "").trim());
}

/** Brave — يحترم الاقتباس؛ يحجب بعد عدد قليل من الطلبات → تباعد + قاطع دائرة */
let braveNext = 0;
export async function braveSearch2(q: string, signal: AbortSignal, term = ""): Promise<SearchHit[]> {
  await guard("brave");
  const wait = braveNext - Date.now();
  if (wait > 15000) throw new Error("طابور Brave مزدحم — تخطٍّ");
  braveNext = Math.max(Date.now(), braveNext) + 2500;
  if (wait > 0) {
    await new Promise((res) => setTimeout(res, wait));
    await guard("brave"); // حُجب أثناء انتظار الدور
  }
  const r = await http(`https://search.brave.com/search?q=${encodeURIComponent(q)}&source=web`, { timeout: 15000, signal, trusted: true, headers: HTML_HEADERS, maxBytes: 2_500_000 });
  checkStatus("brave", r.status, r.text);
  const $ = cheerio.load(r.text);
  const out: SearchHit[] = [];
  const hidden: { hit: SearchHit; go: string }[] = [];
  $('div.snippet[data-type="web"]').each((_, el) => {
    const hit = { title: clean($(el).find(".title, .search-snippet-title").first().text()), url: "", snippet: clean($(el).find(".generic-snippet .content, .snippet-description").first().text()), engine: "brave" };
    const direct = $(el).find("a[href^='http']").first().attr("href") ?? "";
    if (direct && !/brave\.com$/i.test(hostOf(direct))) {
      out.push({ ...hit, url: direct });
      return;
    }
    // الروابط خلف /go/ : تُحلّ فقط للنتائج التي تذكر الهدف (كانت تُسقط كلها)
    const go = $(el).find("a[href^='/go/']").first().attr("href") ?? "";
    if (go && mentionsTerm(`${hit.title} ${hit.snippet} ${$(el).find("cite").first().text()}`, term)) hidden.push({ hit, go });
  });
  await Promise.all(
    hidden.slice(0, 8).map(async ({ hit, go }) => {
      const g = await http(`https://search.brave.com${go}`, { timeout: 8000, signal, trusted: true, maxBytes: 200_000, headers: HTML_HEADERS }).catch(() => null);
      const real = g?.text.match(/https?:\/\/(?![^"'<>\s]*(?:brave\.com|w3\.org))[^"'<>\s]+/)?.[0];
      if (real) out.push({ ...hit, url: real.replace(/&amp;/g, "&") });
    }),
  );
  return out;
}

export async function ddgHtmlSearch(q: string, signal: AbortSignal): Promise<SearchHit[]> {
  await guard("duckduckgo");
  const r = await http("https://html.duckduckgo.com/html/", {
    method: "POST",
    body: `q=${encodeURIComponent(q)}&b=&kl=wt-wt`,
    headers: { ...HTML_HEADERS, "content-type": "application/x-www-form-urlencoded", referer: "https://html.duckduckgo.com/" },
    timeout: 14000,
    signal,
    trusted: true,
  });
  checkStatus("duckduckgo", r.status, r.text.includes("result__a") ? "" : r.text);
  const $ = cheerio.load(r.text);
  const out: SearchHit[] = [];
  $(".result").each((_, el) => {
    const a = $(el).find("a.result__a").first();
    let href = a.attr("href") ?? "";
    try {
      const u = new URL(href, "https://duckduckgo.com");
      if (u.searchParams.get("uddg")) href = u.searchParams.get("uddg") as string;
    } catch {
      /* ignore */
    }
    if (!/^https?:/i.test(href) || /duckduckgo\.com/.test(href)) return;
    out.push({ title: clean(a.text()), url: href, snippet: clean($(el).find(".result__snippet").text()), engine: "duckduckgo" });
  });
  return out;
}

export async function bingSearch2(q: string, signal: AbortSignal): Promise<SearchHit[]> {
  await guard("bing");
  const r = await http(`https://www.bing.com/search?q=${encodeURIComponent(q)}&count=20&setlang=en&cc=us`, { timeout: 14000, signal, trusted: true, headers: HTML_HEADERS });
  checkStatus("bing", r.status, r.text);
  const $ = cheerio.load(r.text);
  const out: SearchHit[] = [];
  $("li.b_algo").each((_, el) => {
    const a = $(el).find("h2 a").first();
    let href = a.attr("href") ?? "";
    try {
      const u = new URL(href, "https://www.bing.com");
      const p = u.searchParams.get("u");
      if (p?.startsWith("a1")) href = Buffer.from(p.slice(2).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    } catch {
      /* ignore */
    }
    if (!/^https?:/i.test(href)) return;
    out.push({ title: clean(a.text()), url: href, snippet: clean($(el).find(".b_caption p, .b_lineclamp2, .b_algoSlug").first().text()), engine: "bing" });
  });
  return out;
}

export async function serpApiSearch(q: string, key: string, signal: AbortSignal): Promise<SearchHit[]> {
  const r = await http(`https://serpapi.com/search.json?engine=google&num=20&q=${encodeURIComponent(q)}&api_key=${encodeURIComponent(key)}`, { signal, trusted: true, timeout: 20000 });
  const d = JSON.parse(r.text || "{}") as { organic_results?: { title: string; link: string; snippet?: string }[]; error?: string };
  if (d.error) throw new Error(`SerpAPI: ${d.error}`);
  return (d.organic_results ?? []).map((x) => ({ title: x.title, url: x.link, snippet: x.snippet ?? "", engine: "serpapi" }));
}

export async function cseSearch2(q: string, key: string, cx: string, signal: AbortSignal): Promise<SearchHit[]> {
  const r = await http(`https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(q)}`, { signal, trusted: true, timeout: 15000 });
  const d = JSON.parse(r.text || "{}") as { items?: { title: string; link: string; snippet?: string }[]; error?: { message?: string } };
  if (d.error) throw new Error(`CSE: ${d.error.message ?? "خطأ"}`);
  return (d.items ?? []).map((x) => ({ title: x.title, url: x.link, snippet: x.snippet ?? "", engine: "google_cse" }));
}

export async function searxSearch2(base: string, q: string, signal: AbortSignal): Promise<SearchHit[]> {
  const r = await http(`${base.replace(/\/+$/, "")}/search?q=${encodeURIComponent(q)}&format=json`, { timeout: 15000, signal });
  const d = JSON.parse(r.text || "{}") as { results?: { title?: string; url?: string; content?: string }[] };
  return (d.results ?? []).filter((x) => x.url).map((x) => ({ title: clean(x.title ?? ""), url: x.url!, snippet: clean(x.content ?? ""), engine: "searxng" }));
}

/* ------------------------------------------ التشغيل المتعدد ------------------------------------------ */

export interface EngineStat {
  engine: EngineId;
  label: string;
  status: "ok" | "empty" | "blocked" | "error" | "skipped";
  total: number;
  ms: number;
  error?: string;
  /** نتائج أعادها المحرك بلا أي ذكر للهدف فأُسقطت */
  off_topic?: number;
}

export interface MultiSearchOpts {
  pages: number;
  keys: Record<string, string>;
  useLocal: boolean;
  signal: AbortSignal;
  /** المصطلح بلا اقتباس (لـ Mwmbl) */
  term: string;
  /** صيغ أخرى مقبولة لإثبات الصلة (الاسم الظاهر…) */
  altTerms?: string[];
  /** هل يُستدعى Mwmbl (مرة واحدة لكل كيان) */
  withMwmbl?: boolean;
  /** محركات بعينها (للدوركات الفرعية: ما يفهم site: وOR وحدها) — توفير للطلبات والحصص */
  only?: ReadonlySet<EngineId>;
}

/** محركات لا تلتزم بالاقتباس من عناوين الخوادم: دفعتها تُقبل فقط إن ذكرت الهدف فعلاً، وإلا فهي صفحات عشوائية تستهلك ميزانية القراءة */
const LOOSE_ENGINES = new Set<EngineId>(["bing", "mwmbl", "so360", "naver"]);
export const OPERATOR_ENGINES: ReadonlySet<EngineId> = new Set<EngineId>(["yahoo_jp", "brave", "duckduckgo", "serpapi", "google_cse", "searxng"]);

export async function multiSearch(q: string, o: MultiSearchOpts): Promise<{ hits: SearchHit[]; stats: EngineStat[] }> {
  const jobs: [EngineId, () => Promise<SearchHit[]>][] = [];
  if (o.keys.SERPAPI_KEY) jobs.push(["serpapi", () => serpApiSearch(q, o.keys.SERPAPI_KEY, o.signal)]);
  if (o.keys.GOOGLE_CSE_KEY && o.keys.GOOGLE_CSE_CX) jobs.push(["google_cse", () => cseSearch2(q, o.keys.GOOGLE_CSE_KEY, o.keys.GOOGLE_CSE_CX, o.signal)]);
  if (o.keys.SEARXNG_URL) jobs.push(["searxng", () => searxSearch2(o.keys.SEARXNG_URL, q, o.signal)]);
  if (o.useLocal || !jobs.length) {
    jobs.push(["yahoo_jp", () => yahooJpSearch(q, o.pages, o.signal, o.term)]);
    jobs.push(["seznam", () => seznamSearch(q, Math.min(o.pages, 2), o.signal)]);
    jobs.push(["naver", () => naverSearch(q, o.signal)]);
    jobs.push(["brave", () => braveSearch2(q, o.signal, o.term)]);
    jobs.push(["duckduckgo", () => ddgHtmlSearch(q, o.signal)]);
    jobs.push(["bing", () => bingSearch2(q, o.signal)]);
    if (o.withMwmbl && o.term.length >= 3) jobs.push(["mwmbl", () => mwmblSearch(o.term, o.signal)]);
    if (o.withMwmbl && o.term.length >= 3 && !/[\u0600-\u06FF]/.test(o.term)) jobs.push(["so360", () => so360Search(q, o.signal)]);
  }
  if (o.only) for (let i = jobs.length - 1; i >= 0; i--) if (!o.only.has(jobs[i][0])) jobs.splice(i, 1);
  const stats: EngineStat[] = [];
  const hits: SearchHit[] = [];
  await Promise.all(
    jobs.map(async ([id, fn]) => {
      const t0 = Date.now();
      void recordEngineUse(id);
      try {
        let r = (await fn()).filter((h) => h.url && !isGarbageText(`${h.title} ${h.snippet}`));
        let dropped = 0;
        if (LOOSE_ENGINES.has(id)) {
          const rel = r.filter((h) => [o.term, ...(o.altTerms ?? [])].some((t) => mentionsTerm(`${h.title} ${h.snippet} ${decodeURIComponentSafe(h.url)}`, t)));
          dropped = r.length - rel.length;
          r = rel;
        }
        failureStreak.delete(id);
        if (r.length) {
          void recordEngineSuccess(id); // نتائج حقيقية = المحرك يعمل (يسجّل ok=true في api_status)
        }
        hits.push(...r);
        stats.push({ engine: id, label: ENGINE_LABELS[id], status: r.length ? "ok" : "empty", total: r.length, ms: Date.now() - t0, ...(dropped ? { off_topic: dropped } : {}) });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!(e instanceof EngineBlocked)) noteEngineFailure(id, msg);
        stats.push({ engine: id, label: ENGINE_LABELS[id], status: e instanceof EngineBlocked ? "blocked" : "error", total: 0, ms: Date.now() - t0, error: msg.slice(0, 140) });
      }
    }),
  );
  return { hits, stats };
}

/** المحركات التي تحترم علامات الاقتباس (نتائجها تستحق التحقق بقراءة الصفحة حتى لو خلا المقتطف من المصطلح) */
export const QUOTE_RESPECTING = new Set(["yahoo_jp", "seznam", "brave", "bing", "serpapi", "google_cse", "duckduckgo", "naver"]);

/* ------------------------------------------ قارئ صفحات النتائج ------------------------------------------ */

export interface PageRead {
  url: string;
  /** true only when usable page content was actually obtained, not merely an HTTP shell/error page. */
  ok: boolean;
  via: "direct" | "reader" | "none";
  status?: number;
  title?: string;
  description?: string;
  site?: string;
  author?: string;
  published?: string;
  image?: string;
  lang?: string;
  kind?: "profile" | "post" | "article" | "page";
  platform?: string;
  term_found: boolean;
  term_count: number;
  mentions: string[];
  emails_near: string[];
  phones_near: string[];
  /** النص المحيط بكل ذكر للهدف (للتنقيب: حسابات مسمّاة، بريد مموّه، هواتف محلية) — لا يُحفظ في النتيجة */
  near_text?: string;
  emails: string[];
  phones: string[];
  socials: { platform: string; type: string; value: string; url: string; exact: boolean; relMe?: boolean }[];
  excerpt?: string;
  /** طول النص المقروء فعلاً (لتمييز «قُرئت ولا تذكر الهدف» عن «صفحة فارغة/جافاسكربت») */
  text_len?: number;
  error?: string;
}

/** عدادات صادقة: المحاولة لا تصبح «قراءة» إلا حين عاد محتوى صالح، والتحقق يتطلب وجود الهدف في المحتوى. */
export function countPageReads(reads: readonly PageRead[]): { attempted: number; read: number; verified: number } {
  let read = 0;
  let verified = 0;
  for (const page of reads) {
    if (!page.ok) continue;
    read++;
    if (page.term_found) verified++;
  }
  return { attempted: reads.length, read, verified };
}

const ERROR_PAGE_RE = /(Ray ID|Error code 5\d\d|Attention Required! \| Cloudflare|Just a moment\.\.\.|Checking your browser|Access denied|403 Forbidden|404 Not Found|Page not found|This page (?:isn't|is not) available|Something went wrong, but don.t fret|verify you are human|Enable JavaScript and cookies to continue)/i;

/** نصوص واجهة لا محتوى: تظهر في كل صفحة من الموقع فتفسد مقاطع الدليل */
const UI_CHROME_RE = /You signed (?:in|out) (?:with|in) another tab or window\.|You switched accounts on another tab or window\.|Reload to refresh your session\.|Dismiss alert|Skip to (?:main )?content|Instantly share code, notes, and snippets\.|انتقل إلى المحتوى|تخطي إلى المحتوى|(?:We use|This (?:site|website) uses) cookies[^.]{0,160}\.|Show hidden characters|This file contains (?:hidden or )?bidirectional Unicode text[^.]{0,260}\.(?: To review, open the file[^.]{0,120}\.)?|Learn more about bidirectional Unicode characters/gi;

function escRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** نمط البحث عن الهدف في نص الصفحة: الهاتف بأي فواصل، والمعرّفات/النصوص بتطبيع عربي وحدود كلمة */
export function termPattern(term: string, kind: "phone" | "handle" | "text"): RegExp {
  if (kind === "phone") {
    const d = toAsciiDigits(term).replace(/\D/g, "").slice(-9);
    return new RegExp(`(?<!\\d)${d.split("").join("[\\s\\-.()\\u00a0]{0,2}")}(?!\\d)`, "g");
  }
  const t = normAr(term).replace(/^@/, "").trim();
  return new RegExp(`(?<![\\p{L}\\p{N}_])@?${escRe(t)}(?![\\p{L}\\p{N}_])`, "giu");
}

function findPublished(p: ReturnType<typeof parsePage>, html: string): string | undefined {
  for (const j of p.jsonld) {
    const d = (j as { datePublished?: unknown; uploadDate?: unknown; dateCreated?: unknown }).datePublished ?? (j as { uploadDate?: unknown }).uploadDate ?? (j as { dateCreated?: unknown }).dateCreated;
    if (typeof d === "string" && !Number.isNaN(Date.parse(d))) return new Date(d).toISOString();
  }
  const m = html.match(/<meta[^>]+(?:property|name)=["'](?:article:published_time|og:published_time|date|pubdate|publish-date|datePublished)["'][^>]+content=["']([^"']+)["']/i) ?? html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
  if (m && !Number.isNaN(Date.parse(m[1]))) return new Date(m[1]).toISOString();
  return undefined;
}

export async function readSearchPage(url: string, term: string, kind: "phone" | "handle" | "text", signal: AbortSignal): Promise<PageRead> {
  const out: PageRead = { url, ok: false, via: "none", term_found: false, term_count: 0, mentions: [], emails_near: [], phones_near: [], emails: [], phones: [], socials: [] };
  const cls = classifyUrl(url);
  const xPost = isXPostUrl(url);
  if (cls) out.platform = cls.platform;
  else if (xPost) out.platform = "x";
  let text = "";
  let html = "";
  let links: string[] = [];
  try {
    const r = await http(url, { timeout: 10000, signal, maxBytes: 1_500_000, headers: HTML_HEADERS });
    out.status = r.status;
    const ct = r.headers.get("content-type") ?? "";
    if (r.ok && /html|xml|text\/plain/i.test(ct || "text/html") && r.text && !LOGIN_WALL_RE.test(r.text.slice(0, 6000))) {
      html = r.text;
      const p = parsePage(html, r.url || url);
      text = p.text;
      links = p.links;
      out.via = "direct";
      out.title = (p.ogTitle || p.title).slice(0, 220);
      out.description = p.description.slice(0, 600);
      out.site = p.siteName || hostOf(url);
      out.author = p.author || undefined;
      out.image = p.ogImage || undefined;
      out.lang = p.lang || undefined;
      out.published = findPublished(p, html);
      out.emails = p.emails.slice(0, 12);
      out.phones = p.phones.slice(0, 8);
      out.kind = /profile/i.test(p.ogType) ? "profile" : /article|video|music/i.test(p.ogType) ? (cls || xPost ? "post" : "article") : xPost ? "post" : cls ? "profile" : "page";
      // نص الصفحة الكامل يشمل الوصف (صفحات المنصات تضع المحتوى في og:description فقط)
      text = `${out.title ?? ""} — ${out.description ?? ""} — ${text}`;
    } else if (!r.ok) {
      out.error = `HTTP ${r.status}`;
    } else {
      out.error = "الاستجابة ليست محتوى نصياً قابلاً للقراءة";
    }
  } catch (e) {
    out.error = (e instanceof Error ? e.message : String(e)).slice(0, 120);
  }
  // بديل القارئ عند الحجب/جدار الدخول/صفحات التحدّي الآلي (حتى لو تجاوزت 300 حرف)
  const isErrDirect = Boolean(text && ERROR_PAGE_RE.test(text.slice(0, 3000)));
  if ((isErrDirect || text.replace(/\s+/g, "").length < 300) && !signal.aborted) {
    const md = await readerFetch(url, { signal, timeout: 18000 }).catch(() => null);
    if (md) {
      out.via = "reader";
      out.title ||= md.match(/^Title:\s*(.+)$/m)?.[1]?.trim().slice(0, 220);
      const pub = md.match(/^Published Time:\s*(.+)$/m)?.[1];
      if (pub && !Number.isNaN(Date.parse(pub))) out.published ||= new Date(pub).toISOString();
      const body = md.split(/Markdown Content:\s*/)[1] ?? md;
      text = `${out.title ?? ""} — ${out.description ?? ""} — ${body.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").slice(0, 30000)}`;
      links = [...new Set([...links, ...extractUrls(body)])];
      out.emails = [...new Set([...out.emails, ...extractEmails(body)])].slice(0, 15);
      out.phones = [...new Set([...out.phones, ...extractPhones(body.slice(0, 25000))])].slice(0, 10);
      out.image ||= body.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/)?.[1];
      out.site ||= hostOf(url);
      out.kind ||= xPost ? "post" : cls ? "profile" : "page";
    }
  }
  if (!text) {
    out.error ||= "لم يصل محتوى قابل للقراءة";
    return out;
  }
  // صفحات الخطأ/التحدّي (Cloudflare وغيرها) ليست محتوى — لا تُحتسب قراءة ولا تُستخرج منها مقاطع
  if (ERROR_PAGE_RE.test(text.slice(0, 3000))) {
    out.error = "صفحة خطأ/تحدٍّ آلي بدل المحتوى";
    out.via = "none";
    out.title = undefined;
    out.description = undefined;
    return out;
  }
  // X يعيد كثيراً HTML ناجحاً بعنوان «X» لكنه مجرد غلاف/صفحة دخول بلا المنشور أو الملف.
  // HTTP 200 هنا لا يساوي قراءة محتوى، فلا نجعله تأكيداً للمقتطف أو نجاحاً في عداد الصفحات.
  const genericXShell =
    out.platform === "x" &&
    /^(?:x|twitter)$/i.test((out.title ?? "").trim()) &&
    !termPattern(term, kind).test(kind === "phone" ? toAsciiDigits(text) : normAr(text));
  if (genericXShell) {
    out.error = "واجهة X عامة بلا محتوى قابل للتحقق";
    out.via = "none";
    return out;
  }
  out.ok = true;
  text = text.replace(UI_CHROME_RE, " ").replace(/\s+/g, " ");
  // مواضع ذكر الهدف + مقاطع السياق (مطابقة مُطبَّعة عربياً مع استقطاع المقاطع من النص الأصلي)
  const re = termPattern(term, kind);
  const normText = kind === "phone" ? toAsciiDigits(text) : normAr(text);
  const hay = `${normText} ${kind === "phone" ? toAsciiDigits(decodeURIComponentSafe(url)) : normAr(decodeURIComponentSafe(url))}`;
  const positions: number[] = [];
  for (const m of hay.matchAll(re)) {
    positions.push(m.index ?? 0);
    if (positions.length > 60) break;
  }
  out.term_count = positions.length;
  out.term_found = positions.length > 0;
  const windows: [number, number][] = [];
  for (const p of positions) {
    const a = Math.max(0, p - 170);
    const b = Math.min(text.length, p + 230);
    if (a >= text.length) continue;
    const last = windows[windows.length - 1];
    if (last && a <= last[1]) last[1] = b;
    else windows.push([a, b]);
  }
  out.mentions = windows.slice(0, 6).map(([a, b]) => `${a > 0 ? "…" : ""}${text.slice(a, b).trim()}${b < text.length ? "…" : ""}`);
  const near = windows.map(([a, b]) => text.slice(Math.max(0, a - 250), Math.min(text.length, b + 250))).join(" \n ");
  if (near) {
    out.near_text = near.slice(0, 12_000);
    const m = mineText(out.near_text, { kind: "page", countries: countryHints(out.near_text) });
    const pick = (t: string) => m.findings.filter((f) => f.type === t && f.certainty >= 70).map((f) => f.value);
    out.emails_near = [...new Set([...pick("email"), ...extractEmails(near)])].slice(0, 8);
    out.phones_near = [...new Set([...pick("phone"), ...extractPhones(near)])].slice(0, 6);
  }
  const t = term.replace(/^@/, "").toLowerCase();
  const seen = new Set<string>();
  for (const l of links) {
    const c = classifyUrl(l);
    if (!c) continue;
    const k = `${c.type}:${c.value.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.socials.push({ platform: c.platform, type: c.type, value: c.value, url: c.url, exact: c.handle.toLowerCase() === t });
    if (out.socials.length >= 25) break;
  }
  out.excerpt = (out.description || text.slice(0, 400)).slice(0, 400);
  out.text_len = text.length;
  return out;
}

function decodeURIComponentSafe(u: string) {
  try {
    return decodeURIComponent(u);
  } catch {
    return u;
  }
}

/* =============================== X (تويتر) عبر Yahoo! リアルタイム検索 =============================== */
// فهرس منشورات X العامة بلا مفتاح ولا تسجيل دخول (Yahoo Japan Realtime):
//   ID:<handle> → منشورات الحساب نفسه · @<handle> → منشورات الآخرين التي تذكره · "<نص>" → أي منشور يذكر النص

export interface XPost {
  id: string;
  url: string;
  text: string;
  at: string | null;
  by: string;
  name: string;
  user_id: string;
  avatar?: string;
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  media: string[];
  hashtags: string[];
  mentions: string[];
  reply_to: string[];
  relation: "by_target" | "mentions_target" | "contains_term";
}
export interface XRealtimeResult {
  ok: boolean;
  queries: { q: string; total: number; returned: number; status: number }[];
  posts: XPost[];
  profile?: { screen_name: string; name: string; user_id: string; avatar?: string; url: string; posts_indexed: number; first_at: string | null; last_at: string | null };
  interactions: { handle: string; name?: string; count: number; kinds: string[] }[];
  hashtags: { tag: string; count: number }[];
  error?: string;
}

interface RtEntry {
  id?: string;
  url?: string;
  displayText?: string;
  displayTextBody?: string;
  createdAt?: number;
  replyCount?: number;
  rtCount?: number;
  qtCount?: number;
  likesCount?: number;
  userId?: string;
  name?: string;
  screenName?: string;
  profileImage?: string;
  media?: { type?: string; item?: { mediaUrl?: string; thumbnailImageUrl?: string } }[];
  hashtags?: ({ text?: string } | string)[];
  mentions?: ({ screenName?: string; name?: string } | string)[];
  replyMentions?: ({ screenName?: string } | string)[];
  inReplyTo?: string;
}

async function rtQuery(q: string, signal?: AbortSignal): Promise<{ status: number; total: number; entries: RtEntry[] }> {
  const r = await geoHttp(`https://search.yahoo.co.jp/realtime/api/v1/pagination?p=${encodeURIComponent(q)}&results=40&ei=UTF-8`, {
    timeout: 12000,
    signal,
    trusted: true,
    headers: { accept: "application/json", "accept-language": "ja,en;q=0.8", referer: "https://search.yahoo.co.jp/realtime/" },
  });
  if (r.status !== 200) return { status: r.status, total: 0, entries: [] };
  try {
    const d = JSON.parse(r.text) as { timeline?: { head?: { totalResultsAvailable?: number }; entry?: RtEntry[] } };
    return { status: 200, total: d.timeline?.head?.totalResultsAvailable ?? 0, entries: d.timeline?.entry ?? [] };
  } catch {
    return { status: 502, total: 0, entries: [] };
  }
}

const cleanXText = (s: string) => s.replace(/\s+/g, " ").replace(/\u2028|\u2029/g, " ").trim();

export async function xRealtimeSearch(term: string, kind: "phone" | "handle" | "text", signal?: AbortSignal): Promise<XRealtimeResult> {
  const t = term.replace(/^@/, "").trim();
  const out: XRealtimeResult = { ok: false, queries: [], posts: [], interactions: [], hashtags: [] };
  if (!t || t.length < 2) return out;
  const plan: { q: string; rel: XPost["relation"] }[] = [];
  if (kind === "handle" && /^[A-Za-z0-9_]{1,15}$/.test(t)) plan.push({ q: `ID:${t}`, rel: "by_target" }, { q: `@${t}`, rel: "mentions_target" });
  else if (kind === "handle") plan.push({ q: t, rel: "contains_term" });
  else if (kind === "phone") {
    const d = toAsciiDigits(t).replace(/\D/g, "");
    plan.push({ q: d, rel: "contains_term" });
    const pn = parsePhoneNumberFromString(t.startsWith("+") ? t : `+${d}`);
    const natJoined = pn ? pn.formatNational().replace(/\D/g, "") : "";
    if (natJoined && natJoined !== d) plan.push({ q: natJoined, rel: "contains_term" });
  } else plan.push({ q: `"${t}"`, rel: "contains_term" });

  const seen = new Set<string>();
  const mentionNames = new Map<string, string>();
  const res = await Promise.all(plan.map((p) => rtQuery(p.q, signal).catch(() => ({ status: 0, total: 0, entries: [] as RtEntry[] }))));
  const low = t.toLowerCase();
  const termRe = kind === "phone" ? termPattern(t, "phone") : new RegExp(`(^|[^\\p{L}\\p{N}_])@?${escRe(low)}($|[^\\p{L}\\p{N}_])`, "iu");
  res.forEach((r, i) => {
    const p = plan[i];
    out.queries.push({ q: p.q, total: r.total, returned: r.entries.length, status: r.status });
    for (const e of r.entries) {
      if (!e.id || seen.has(e.id)) continue;
      const by = String(e.screenName ?? "");
      const text = cleanXText(String(e.displayTextBody ?? e.displayText ?? ""));
      const sn = (m: { screenName?: string; text?: string } | string) => (typeof m === "string" ? m : (m.screenName ?? m.text ?? "")).replace(/^@/, "");
      for (const m of e.mentions ?? []) if (typeof m !== "string" && m.screenName && m.name) mentionNames.set(m.screenName.toLowerCase(), m.name);
      const mentions = [...new Set([...(e.mentions ?? []), ...(e.replyMentions ?? [])].map(sn).filter(Boolean))];
      // تحقق صارم: منشورات الحساب يجب أن يكون كاتبها هو المعرّف نفسه؛ والذكر يجب أن يرد حرفياً
      if (p.rel === "by_target" && by.toLowerCase() !== low) continue;
      if (p.rel === "mentions_target" && by.toLowerCase() === low) continue;
      if (p.rel === "mentions_target" && !mentions.some((m) => m.toLowerCase() === low) && !termRe.test(text)) continue;
      if (p.rel === "contains_term") {
        termRe.lastIndex = 0;
        if (!termRe.test(text) && by.toLowerCase() !== low) continue;
      }
      seen.add(e.id);
      out.posts.push({
        id: e.id,
        url: `https://x.com/${by}/status/${e.id}`,
        text,
        at: e.createdAt ? new Date(e.createdAt * 1000).toISOString() : null,
        by,
        name: String(e.name ?? ""),
        user_id: String(e.userId ?? ""),
        avatar: e.profileImage,
        likes: e.likesCount ?? 0,
        reposts: e.rtCount ?? 0,
        replies: e.replyCount ?? 0,
        quotes: e.qtCount ?? 0,
        media: (e.media ?? []).map((m) => m.item?.mediaUrl || m.item?.thumbnailImageUrl || "").filter(Boolean).slice(0, 4),
        hashtags: (e.hashtags ?? []).map(sn).filter(Boolean).slice(0, 10),
        mentions,
        reply_to: (e.replyMentions ?? []).map(sn).filter(Boolean),
        relation: p.rel,
      });
    }
  });
  out.ok = out.queries.some((q) => q.status === 200);
  if (!out.ok) out.error = `Yahoo Realtime: HTTP ${out.queries.map((q) => q.status).join("/")}`;
  out.posts.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));

  const own = out.posts.filter((p) => p.relation === "by_target");
  if (own.length) {
    const f = own[0];
    const dates = own.map((p) => p.at).filter(Boolean) as string[];
    out.profile = {
      screen_name: f.by,
      name: f.name,
      user_id: f.user_id,
      avatar: f.avatar,
      url: `https://x.com/${f.by}`,
      posts_indexed: res[0]?.total ?? own.length,
      first_at: dates.length ? dates[dates.length - 1] : null,
      last_at: dates[0] ?? null,
    };
  }
  // التفاعلات: من يردّ عليهم/يذكرهم الهدف، ومن يذكر الهدف
  const inter = new Map<string, { handle: string; name?: string; count: number; kinds: Set<string> }>();
  const bump = (h: string, kindL: string, name?: string) => {
    const k = h.toLowerCase();
    if (!h || k === low) return;
    const x = inter.get(k) ?? { handle: h, name, count: 0, kinds: new Set<string>() };
    x.count++;
    x.kinds.add(kindL);
    if (name && !x.name) x.name = name;
    inter.set(k, x);
  };
  for (const p of out.posts) {
    if (p.relation === "by_target") p.mentions.forEach((m) => bump(m, p.reply_to.includes(m) ? "ردّ عليه الهدف" : "ذكره الهدف", mentionNames.get(m.toLowerCase())));
    else if (p.relation === "mentions_target") bump(p.by, "ذكر الهدف", p.name);
  }
  out.interactions = [...inter.values()]
    .map((x) => ({ handle: x.handle, name: x.name, count: x.count, kinds: [...x.kinds] }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 40);
  const tags = new Map<string, number>();
  for (const p of own) for (const h of p.hashtags) tags.set(h, (tags.get(h) ?? 0) + 1);
  out.hashtags = [...tags.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count).slice(0, 20);
  return out;
}
