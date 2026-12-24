/**
 * البحث العكسي الفعلي بالصورة (2026-12-23) — كان مجرد روابط يفتحها المستخدم بيده.
 *  1) تُرفع بايتات الصورة نفسها إلى Yandex Images (يصلح لروابط CDN الموقّعة التي لا يستطيع محرك خارجي فتحها)، ثم تُقرأ «المواقع»
 *     و«مقاسات أخرى» والوسوم والنص داخل الصورة. بدائل: البحث بالرابط، ثم عبر قارئ وسيط، وGoogle Lens إن ضُبط SERPAPI_KEY.
 *  2) كل نتيجة تُتحقق: تُنزَّل صورتها المصغّرة وتُقارن بصرياً (dHash على الصورة كاملة وعلى قصّاتها) — فالمحرك يعيد أيضاً «صوراً مشابهة».
 *  3) صفحات التطابق الفعلي تُفتح ويُقرأ منها: العنوان والكاتب والتاريخ والتعليق المجاور للصورة والبريد والهواتف والحسابات.
 */
import * as cheerio from "cheerio";
import { decodeEntities } from "@/lib/format";
import { classifyUrl } from "@/lib/detect";
import { isEngineBlocked, tripEngine } from "./search-engines";
import { dHashDistance, hostOf, http, parsePage, pool, readerFetch, UA } from "./util";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const YH = { "user-agent": BROWSER, accept: "text/html,application/json,*/*;q=0.8", "accept-language": "en-US,en;q=0.9,ar;q=0.8", referer: "https://yandex.com/images/" };

/* ------------------------------------------------ بصمات الصورة وقصّاتها ------------------------------------------------ */

export interface HashVariant {
  crop: string;
  dhash: string;
  flat: boolean;
  /** صورة رمادية 32×32 مُطبَّعة: تحسم ما لا تحسمه بصمة 64 بت (لقطات الشاشة والنصوص على خلفية بيضاء تتشابه بصماتها) */
  sig: Float32Array;
}
export interface ImagePrint {
  width: number;
  height: number;
  entropy: number;
  variants: HashVariant[];
}

const SIG = 32;
async function dhashOf(img: import("sharp").Sharp): Promise<{ dhash: string; flat: boolean; sig: Float32Array }> {
  const g = await img.clone().greyscale().resize(SIG, SIG, { fit: "fill" }).raw().toBuffer();
  const sig = new Float32Array(SIG * SIG);
  const ch = g.length / sig.length;
  let mean = 0;
  for (let i = 0; i < sig.length; i++) mean += sig[i] = g[i * ch];
  mean /= sig.length;
  let norm = 0;
  for (let i = 0; i < sig.length; i++) norm += (sig[i] -= mean) ** 2;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < sig.length; i++) sig[i] /= norm;
  const raw = await img.greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = BigInt(0);
  let min = 255;
  let max = 0;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 9; x++) {
      const v = raw[y * 9 + x];
      if (v < min) min = v;
      if (v > max) max = v;
      if (x < 8) bits = (bits << BigInt(1)) | (v > raw[y * 9 + x + 1] ? BigInt(1) : BigInt(0));
    }
  return { dhash: bits.toString(16).padStart(16, "0"), flat: max - min < 12, sig };
}

/** بصمة الصورة كاملة + قصّاتها المربّعة (الصورة الشخصية غالباً قصّة مربّعة من صورة أطول) */
export async function imagePrint(bytes: Uint8Array): Promise<ImagePrint | null> {
  try {
    const sharp = (await import("sharp")).default;
    const base = await sharp(Buffer.from(bytes), { failOn: "none", pages: 1 }).rotate().flatten({ background: "#ffffff" }).resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = base.info;
    if (w < 16 || h < 16) return null;
    const stats = await sharp(base.data).stats();
    const variants: HashVariant[] = [{ crop: "full", ...(await dhashOf(sharp(base.data))) }];
    const s = Math.min(w, h);
    if (Math.max(w, h) / s > 1.08) {
      const long = Math.max(w, h) - s;
      for (const [crop, at] of [["start", 0], ["mid", 0.5], ["quarter", 0.25], ["end", 1]] as const) {
        const off = Math.round(long * at);
        variants.push({ crop, ...(await dhashOf(sharp(base.data).extract({ left: w > h ? off : 0, top: h > w ? off : 0, width: s, height: s }))) });
      }
    }
    return { width: w, height: h, entropy: stats.entropy, variants };
  } catch {
    return null;
  }
}

/** معايرة 2026-12-23 على 9 صور: التطابق الحقيقي ≥ 0.966 (ولو بعد قصّ وضغط)، والكاذب ≤ 0.61 */
const CORR_MIN = 0.9;
export interface PrintMatch {
  distance: number;
  /** ارتباط الصورتين بكسلاً ببكسل (1 = متطابقتان) */
  corr: number;
  crop: boolean;
  /** exact: نفس الصورة · near: نفسها بعد قصّ/تعديل · none: صورة أخرى */
  verdict: "exact" | "near" | "none";
}
const corrOf = (a: HashVariant, b: HashVariant) => {
  let c = 0;
  for (let i = 0; i < a.sig.length; i++) c += a.sig[i] * b.sig[i];
  return c;
};
/** مقارنة بصمتين: الكاملة أولاً ثم القصّات بعتبة أضيق، ولا يُقبل تقارب البصمة إلا إن أكّده ارتباط الصورتين نفسيهما */
export function comparePrints(a: ImagePrint, b: ImagePrint): PrintMatch {
  let full = 64;
  let best = 64;
  let fullC = 0;
  let bestC = 0;
  for (const x of a.variants)
    for (const y of b.variants) {
      if (x.flat || y.flat) continue;
      const d = dHashDistance(x.dhash, y.dhash);
      if (x.crop === "full" && y.crop === "full") {
        full = d;
        fullC = corrOf(x, y);
      } else if (d < best || (d === best && corrOf(x, y) > bestC)) {
        best = d;
        bestC = corrOf(x, y);
      }
    }
  const crop = best < full;
  const okF = fullC >= CORR_MIN;
  const okB = bestC >= CORR_MIN;
  const verdict = (full <= 7 && okF) || (best <= 5 && okB) ? "exact" : (full <= 11 && okF) || (best <= 8 && okB) || fullC >= 0.95 || bestC >= 0.96 ? "near" : "none";
  return { distance: Math.min(full, best), crop, verdict, corr: crop ? bestC : fullC };
}

export async function fetchPrint(url: string, signal?: AbortSignal, timeout = 9000): Promise<ImagePrint | null> {
  const u = url.startsWith("//") ? `https:${url}` : url;
  if (!/^https?:\/\//i.test(u)) return null;
  const r = await http(u, { timeout, maxBytes: 6_000_000, signal, headers: { accept: "image/*,*/*;q=0.8" } }).catch(() => null);
  return r?.ok && r.bytes?.length ? imagePrint(r.bytes) : null;
}

/** يحسم «هل هذه الصورة نفسها؟» بعد تقارب البصمة: يرجع نسبة التطابق أو null إن كانت صورة أخرى أو تعذّر تنزيلها */
export async function confirmSame(mine: ImagePrint | null, url: string, signal?: AbortSignal): Promise<number | null> {
  if (!mine) return null;
  const p = await fetchPrint(url, signal, 7000);
  const m = p ? comparePrints(mine, p) : null;
  return m && m.verdict !== "none" ? Math.round(m.corr * 100) : null;
}

/* ------------------------------------------------ Yandex ------------------------------------------------ */

export interface ReverseHit {
  title: string;
  description: string;
  url: string;
  domain: string;
  thumb?: string;
  image?: string;
  width?: number;
  height?: number;
  engine: string;
}
export interface ReverseRaw {
  hits: ReverseHit[];
  other_sizes: { url: string; size: string }[];
  similar: { url: string; title?: string }[];
  tags: string[];
  ocr_text: string;
  ocr_entities: { type: string; text: string }[];
}

const abs = (u?: string) => (u ? (u.startsWith("//") ? `https:${u}` : u) : undefined);
const cleanUrl = (u: string) => {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|yclid|igshid)/i.test(k)) x.searchParams.delete(k);
    x.hash = "";
    return x.toString().replace(/\?$/, "");
  } catch {
    return u;
  }
};

/** يقرأ حالة صفحة نتائج Yandex (JSON مهرّب داخل سمات data-state) */
export function parseYandexCbir(html: string): ReverseRaw | null {
  const st: Record<string, any> = {};  
  for (const m of html.matchAll(/data-state="([^"]{60,})"/g)) {
    try {
      const j = JSON.parse(decodeEntities(m[1])) as { initialState?: Record<string, unknown> };
      for (const [k, v] of Object.entries(j.initialState ?? {})) if (/^cbir/i.test(k) && v) st[k] ??= v;
    } catch {
      /* كتلة أخرى */
    }
  }
  if (!Object.keys(st).length) return null;
  const s = (x: unknown) => (typeof x === "string" ? decodeEntities(x).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : "");
  const seen = new Set<string>();
  const hits: ReverseHit[] = [];
  for (const x of (st.cbirSites?.sites ?? []) as Record<string, any>[]) {  
    const url = cleanUrl(String(x.url ?? ""));
    if (!/^https?:/.test(url) || seen.has(url)) continue;
    seen.add(url);
    hits.push({ title: s(x.title), description: s(x.description), url, domain: s(x.domain) || hostOf(url), thumb: abs(x.thumb?.url), image: abs(x.originalImage?.url), width: x.originalImage?.width, height: x.originalImage?.height, engine: "yandex" });
  }
  const sizes = (st.cbirOtherSizes?.items?.small_dups ?? st.cbirOtherSizes?.items ?? st.cbirOtherSizes?.sizes ?? []) as { url?: string; text?: string }[];
  const similar = ((st.cbirSimilar?.thumbs ?? []) as { linkUrl?: string; imageUrl?: string; title?: string }[]).map((x) => {
    const m = String(x.linkUrl ?? "").match(/[?&]img_url=([^&]+)/);
    let u = abs(x.imageUrl) ?? "";
    try {
      if (m) u = decodeURIComponent(m[1]);
    } catch {
      /* يبقى رابط المصغّرة */
    }
    return { url: u, title: s(x.title) || undefined };
  });
  const ocr = st.cbirOcr ?? {};
  return {
    hits,
    other_sizes: (Array.isArray(sizes) ? sizes : []).filter((x) => x?.url).map((x) => ({ url: abs(x.url) as string, size: s(x.text) })).slice(0, 12),
    similar: similar.filter((x) => /^https?:/.test(x.url)).slice(0, 12),
    tags: ((st.cbirTags?.tags ?? []) as { text?: string }[]).map((x) => s(x.text)).filter(Boolean).slice(0, 10),
    ocr_text: typeof ocr.plainText === "string" ? ocr.plainText.trim().slice(0, 6000) : "",
    ocr_entities: ((ocr.entities ?? []) as { type?: string; text?: string }[]).filter((x) => x?.text).map((x) => ({ type: String(x.type ?? ""), text: String(x.text) })).slice(0, 20),
  };
}

const isCaptcha = (url: string, body: string) => /showcaptcha|\/checkcaptcha/i.test(url) || /SmartCaptcha|Are you not a robot|confirm that you and not a robot/i.test(body.slice(0, 6000));

export async function yandexReverse(o: { bytes?: Uint8Array | null; url?: string; signal: AbortSignal }): Promise<{ raw: ReverseRaw | null; via: string; error?: string }> {
  const errors: string[] = [];
  const read = async (page: string, via: string) => {
    const r = await http(page, { timeout: 16000, signal: o.signal, trusted: true, noCache: true, maxBytes: 3_500_000, headers: YH });
    if (isCaptcha(r.url, r.text)) {
      tripEngine("yandex_images", "تحقق آلي (captcha)", 20);
      throw new Error("Yandex طلب تحققاً آلياً");
    }
    const raw = r.ok ? parseYandexCbir(r.text) : null;
    if (!raw) throw new Error(`Yandex: HTTP ${r.status} بلا نتائج مقروءة`);
    return { raw, via };
  };
  const blocked = await isEngineBlocked("yandex_images");
  if (!blocked && o.bytes?.length) {
    try {
      const sharp = (await import("sharp")).default;
      const jpg = await sharp(Buffer.from(o.bytes), { failOn: "none", pages: 1 }).rotate().flatten({ background: "#ffffff" }).resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
      const up = await http("https://yandex.com/images-apphost/image-download?cbird=111&images_avatars_size=preview&images_avatars_namespace=images-cbir", { method: "POST", body: new Uint8Array(jpg), timeout: 16000, signal: o.signal, trusted: true, headers: { ...YH, "content-type": "image/jpeg" } });
      const id = (() => {
        try {
          return (JSON.parse(up.text) as { cbir_id?: string }).cbir_id;
        } catch {
          return undefined;
        }
      })();
      if (!id) throw new Error(isCaptcha(up.url, up.text) ? "Yandex طلب تحققاً آلياً عند الرفع" : `رفع الصورة: HTTP ${up.status}`);
      return await read(`https://yandex.com/images/search?cbir_id=${encodeURIComponent(id)}&rpt=imageview&cbir_page=sites`, "yandex:upload");
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "فشل الرفع");
    }
  }
  if (o.url && !o.signal.aborted) {
    const page = `https://yandex.com/images/search?rpt=imageview&url=${encodeURIComponent(o.url)}&cbir_page=sites`;
    if (!(await isEngineBlocked("yandex_images"))) {
      try {
        return await read(page, "yandex:url");
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "فشل البحث بالرابط");
      }
    }
    // عنوان الخادم محجوب: قارئ وسيط يفتح الصفحة نفسها ويعيد HTML الخام
    try {
      const r = await http(`https://r.jina.ai/${page}`, { timeout: 30000, signal: o.signal, trusted: true, noCache: true, maxBytes: 3_500_000, headers: { "x-respond-with": "html", accept: "text/html" } });
      const raw = r.ok ? parseYandexCbir(r.text) : null;
      if (raw) return { raw, via: "yandex:reader" };
      errors.push(`القارئ الوسيط: HTTP ${r.status}`);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "فشل القارئ الوسيط");
    }
  }
  return { raw: null, via: "none", error: errors.join(" · ") || "Yandex محجوب مؤقتاً" };
}

/** Google Lens عبر SerpAPI (اختياري — يتطلب مفتاحاً ورابطاً عاماً للصورة) */
export async function lensReverse(url: string, key: string, signal: AbortSignal): Promise<ReverseHit[]> {
  const r = await http(`https://serpapi.com/search.json?engine=google_lens&url=${encodeURIComponent(url)}&api_key=${encodeURIComponent(key)}`, { signal, trusted: true, timeout: 25000, noCache: true });
  const d = JSON.parse(r.text || "{}") as { visual_matches?: { title?: string; link?: string; source?: string; thumbnail?: string; image?: string }[]; error?: string };
  if (d.error) throw new Error(`SerpAPI Lens: ${d.error}`);
  return (d.visual_matches ?? []).filter((x) => x.link).map((x) => ({ title: x.title ?? "", description: x.source ?? "", url: cleanUrl(x.link!), domain: hostOf(x.link!), thumb: x.thumbnail, image: x.image, engine: "google_lens" }));
}

/* ------------------------------------------------ التحقق وقراءة الصفحات ------------------------------------------------ */

export interface VerifiedHit extends ReverseHit {
  verdict: "exact" | "near" | "none" | "unverified";
  distance?: number;
  /** نسبة التطابق المعروضة: ارتباط الصورتين نفسيهما */
  similarity?: number;
  cropped?: boolean;
  account?: { type: string; value: string; platform: string; handle: string; is_post: boolean };
  page?: ImagePage;
}
export interface ImagePage {
  title?: string;
  description?: string;
  author?: string;
  site?: string;
  published?: string;
  lang?: string;
  alt?: string;
  caption?: string;
  emails: string[];
  phones: string[];
  socials: { platform: string; type: string; value: string; url: string }[];
  excerpt?: string;
  via: "direct" | "reader";
}

const TABS = /^(?:videos?|shorts|playlists|community|about|featured|streams|channels|media|with_replies|followers|following|likes|reels|tagged|photos|posts|tiers|repositories|stars|overview|info)$/i;
/** صور الملفات الشخصية على شبكات التوزيع: وجودها في صفحة منشور يعني أنها صورة حساب لا محتوى المنشور */
const AVATAR_CDN = /profile_images|\/img\/avatar|t51\.2885-19|t51\.82787-19|yt3\.g|ggpht|avt-|~tplv-|\/avatars?\/|avatars\.githubusercontent|userpic|profile[-_]?(?:pic|photo)/i;

/** حساب المنصة صاحب الصفحة: ملف شخصي · منشور على حسابه · أو صفحة لا تدل على الحساب (مستودع مثلاً = undefined) */
export function accountOf(url: string, image?: string, title = ""): VerifiedHit["account"] | undefined {
  const c = classifyUrl(url);
  if (!c) return undefined;
  let segs: string[] = [];
  try {
    segs = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean);
  } catch {
    return undefined;
  }
  const low = c.handle.toLowerCase();
  const at = segs.findIndex((x) => x.replace(/^@/, "").toLowerCase() === low);
  const rest = at >= 0 ? segs.slice(at + 1) : [];
  const profile = rest.length === 0 || (rest.length === 1 && TABS.test(rest[0]));
  if (!profile && /^(?:github|gitlab|codeberg|npm|pypi|huggingface)$/.test(c.platform)) return undefined;
  const authorAvatar = !profile && AVATAR_CDN.test(image ?? "") && title.toLowerCase().includes(low);
  // Bluesky قد يعيد الرابط بمعرّف did: — المعرّف المقروء في العنوان («@name.dom on Bluesky»)
  const bsky = c.platform === "bluesky" && low.startsWith("did:") ? title.match(/@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i)?.[1]?.toLowerCase() : undefined;
  if (bsky) return { type: c.type, value: bsky, platform: c.platform, handle: bsky, is_post: !profile && !AVATAR_CDN.test(image ?? "") };
  return { type: c.type, value: c.value, platform: c.platform, handle: c.handle, is_post: !profile && !authorAvatar };
}

/** يتحقق بصرياً من كل نتيجة عبر مصغّرتها (ثم الصورة الأصلية إن تعذّرت) */
export async function verifyHits(mine: ImagePrint, hits: ReverseHit[], signal: AbortSignal, max = 40): Promise<VerifiedHit[]> {
  const list = hits.slice(0, max);
  return pool(list, 10, async (h): Promise<VerifiedHit> => {
    const account = accountOf(h.url, h.image, h.title);
    if (signal.aborted) return { ...h, account, verdict: "unverified" };
    const p = (h.thumb ? await fetchPrint(h.thumb, signal, 7000) : null) ?? (h.image ? await fetchPrint(h.image, signal, 8000) : null);
    if (!p) return { ...h, account, verdict: "unverified" };
    let m = comparePrints(mine, p);
    // حدّي: المصغّرة قد تكون مضغوطة بشدة — تُحسم بالصورة الأصلية
    if (m.verdict === "none" && (m.distance <= 14 || m.corr > 0.8) && h.image && h.thumb) {
      const q = await fetchPrint(h.image, signal, 8000);
      if (q) {
        const m2 = comparePrints(mine, q);
        if (m2.corr > m.corr) m = m2;
      }
    }
    return { ...h, account, verdict: m.verdict, distance: m.distance, similarity: Math.max(0, Math.round(m.corr * 100)), cropped: m.crop || undefined };
  });
}

const fileKey = (u?: string) => (u ?? "").replace(/[?#].*$/, "").split("/").pop()?.replace(/[-_]?\d{2,4}x\d{2,4}|-scaled|_(?:normal|bigger|\d{3}x\d{3})/gi, "").toLowerCase() ?? "";

/** بيانات الصفحة التي تستخدم الصورة: النص المجاور للصورة تحديداً هو أهم ما فيها */
export async function readImagePage(h: ReverseHit, signal: AbortSignal): Promise<ImagePage | null> {
  try {
    const r = await http(h.url, { timeout: 11000, signal, maxBytes: 1_800_000, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9,ar;q=0.8" } });
    if (r.ok && r.text && !/just a moment|attention required|captcha/i.test(r.text.slice(0, 3000))) {
      const p = parsePage(r.text, r.url || h.url);
      const $ = cheerio.load(r.text);
      const key = fileKey(h.image);
      let alt = "";
      let caption = "";
      if (key.length > 4) {
        const img = $("img").filter((_, el) => [$(el).attr("src"), $(el).attr("data-src"), $(el).attr("srcset")?.split(/[\s,]+/)[0]].some((x) => x && fileKey(x) === key)).first();
        if (img.length) {
          alt = (img.attr("alt") || img.attr("title") || "").trim();
          caption = img.closest("figure").find("figcaption").first().text().replace(/\s+/g, " ").trim();
          if (!caption) {
            // أقرب حاوية فيها نص مفيد (بطاقة عضو الفريق / صندوق الكاتب)
            let box = img.parent();
            for (let i = 0; i < 5 && box.length; i++, box = box.parent()) {
              const t = box.clone().find("script,style").remove().end().text().replace(/\s+/g, " ").trim();
              if (t.length > 14) {
                caption = t.length <= 420 ? t : "";
                break;
              }
            }
          }
        }
      }
      const date = r.text.match(/<meta[^>]+(?:property|name)=["'](?:article:published_time|og:published_time|date|pubdate|datePublished)["'][^>]+content=["']([^"']+)/i)?.[1] ?? r.text.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
      return {
        title: (p.ogTitle || p.title || h.title).slice(0, 220),
        description: p.description.slice(0, 500) || undefined,
        author: p.author || undefined,
        site: p.siteName || h.domain,
        published: date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : undefined,
        lang: p.lang || undefined,
        alt: alt.slice(0, 200) || undefined,
        caption: caption.slice(0, 420) || undefined,
        emails: p.emails.slice(0, 8),
        phones: p.phones.slice(0, 6),
        socials: p.socials.map((s) => ({ platform: s.platform, type: s.type, value: s.value, url: s.url })).slice(0, 14),
        excerpt: p.text.slice(0, 500) || undefined,
        via: "direct",
      };
    }
  } catch {
    /* القارئ الوسيط */
  }
  if (signal.aborted) return null;
  const md = await readerFetch(h.url, { signal, timeout: 16000 }).catch(() => null);
  // صفحة التحقق من الروبوتات ليست محتوى: يبقى عنوان محرك البحث
  if (!md || /^Title:\s*(?:just a moment|attention required|access denied|checking your browser)/im.test(md) || /performing security verification|verif(?:y|ies) you are (?:human|not a bot)/i.test(md.slice(0, 1500))) return null;
  const body = md.split(/Markdown Content:\s*/)[1] ?? md;
  const key = fileKey(h.image);
  const at = key.length > 4 ? body.toLowerCase().indexOf(key) : -1;
  const around = at >= 0 ? body.slice(at, at + 500).replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim() : "";
  return { title: md.match(/^Title:\s*(.+)$/m)?.[1]?.trim().slice(0, 220) || h.title, site: h.domain, published: md.match(/^Published Time:\s*(.+)$/m)?.[1], caption: around.slice(0, 420) || undefined, emails: [], phones: [], socials: [], excerpt: body.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").slice(0, 500), via: "reader" };
}

/* ------------------------------------------------ الجلسة الكاملة ------------------------------------------------ */

export interface ReverseResult {
  ok: boolean;
  via: string;
  error?: string;
  entropy: number;
  hits: VerifiedHit[];
  exact: number;
  near: number;
  exact_domains: number;
  /** صورة شائعة (شعار/شخصية عامة/صورة مخزون): التطابق فيها ليس دليلاً على هوية */
  common: boolean;
  other_sizes: ReverseRaw["other_sizes"];
  similar: ReverseRaw["similar"];
  tags: string[];
  ocr_text: string;
  ocr_entities: ReverseRaw["ocr_entities"];
  ms: number;
}

const COMMON_DOMAINS = 18;
const mem: { at: number; print: ImagePrint; p: Promise<ReverseResult> }[] = [];

/** بحث عكسي كامل بصورة واحدة؛ الصورة نفسها (ولو برابط أو مقاس آخر) لا يُعاد البحث بها خلال ساعة */
export async function reverseImageSearch(o: { bytes: Uint8Array | null; url?: string; signal: AbortSignal; keys?: Record<string, string>; pages?: number }): Promise<ReverseResult> {
  const t0 = Date.now();
  const empty: ReverseResult = { ok: false, via: "none", entropy: 0, hits: [], exact: 0, near: 0, exact_domains: 0, common: false, other_sizes: [], similar: [], tags: [], ocr_text: "", ocr_entities: [], ms: 0 };
  const print = o.bytes?.length ? await imagePrint(o.bytes) : o.url ? await fetchPrint(o.url, o.signal) : null;
  if (!print) return { ...empty, error: "تعذّرت قراءة الصورة" };
  while (mem.length && (Date.now() - mem[0].at > 3600_000 || mem.length > 60)) mem.shift();
  const hit = mem.find((m) => {
    if (m.print.variants[0].flat) return false;
    const c = comparePrints(m.print, print);
    return c.distance <= 2 && c.corr >= 0.98 && !c.crop;
  });
  if (hit) return hit.p;
  const run = (async (): Promise<ReverseResult> => {
    const [yx, lens] = await Promise.all([
      yandexReverse({ bytes: o.bytes, url: o.url, signal: o.signal }),
      o.keys?.SERPAPI_KEY && o.url ? lensReverse(o.url, o.keys.SERPAPI_KEY, o.signal).catch(() => [] as ReverseHit[]) : Promise.resolve([] as ReverseHit[]),
    ]);
    const raw = yx.raw;
    const all = [...(raw?.hits ?? []), ...lens.filter((l) => !raw?.hits.some((h) => h.url === l.url))];
    // الحسابات أولاً ثم البقية بترتيب المحرك — حتى لا يضيع حساب متأخر في القائمة خارج حدّ التحقق
    const ordered = [...all.filter((h) => classifyUrl(h.url)), ...all.filter((h) => !classifyUrl(h.url))];
    // لقطة شاشة نصية: المحرك يعيد نصوصاً أخرى لا الصورة نفسها، فيكفي التحقق من أول النتائج
    const texty = (raw?.ocr_text.length ?? 0) > 60 && print.entropy < 5;
    const verified = await verifyHits(print, ordered, o.signal, texty ? 20 : 60);
    const rank = { exact: 0, near: 1, unverified: 2, none: 3 };
    verified.sort((a, b) => rank[a.verdict] - rank[b.verdict] || Number(!!b.account) - Number(!!a.account) || (a.distance ?? 64) - (b.distance ?? 64));
    const matched = verified.filter((h) => h.verdict === "exact" || h.verdict === "near");
    const exact = verified.filter((h) => h.verdict === "exact");
    const domains = new Set(exact.map((h) => h.domain.replace(/^www\./, ""))).size;
    const common = domains >= COMMON_DOMAINS || matched.length >= 30;
    if (!common) {
      const pages = matched.filter((h) => !h.account || h.account.is_post).slice(0, o.pages ?? 6);
      const sig = AbortSignal.any([o.signal, AbortSignal.timeout(14_000)]); // سقف زمني لقراءة الصفحات كلها
      await pool(pages, 6, async (h) => {
        const p = sig.aborted ? null : await Promise.race([readImagePage(h, sig), new Promise<null>((r) => sig.addEventListener("abort", () => r(null), { once: true }))]).catch(() => null);
        if (p) h.page = p;
      });
    }
    return {
      ok: Boolean(raw || lens.length),
      via: [yx.raw ? yx.via : "", lens.length ? "google_lens" : ""].filter(Boolean).join("+") || "none",
      error: raw ? undefined : yx.error,
      entropy: Math.round(print.entropy * 100) / 100,
      hits: verified,
      exact: exact.length,
      near: matched.length - exact.length,
      exact_domains: domains,
      common,
      other_sizes: raw?.other_sizes ?? [],
      similar: raw?.similar ?? [],
      tags: raw?.tags ?? [],
      ocr_text: raw?.ocr_text ?? "",
      ocr_entities: raw?.ocr_entities ?? [],
      ms: Date.now() - t0,
    };
  })();
  const slot = { at: Date.now(), print, p: run };
  mem.push(slot);
  const drop = () => {
    const i = mem.indexOf(slot);
    if (i >= 0) mem.splice(i, 1);
  };
  return run.then(
    (r) => {
      if (!r.ok) drop();
      return r;
    },
    (e) => {
      drop();
      throw e;
    },
  );
}
