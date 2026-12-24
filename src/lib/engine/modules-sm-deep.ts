/**
 * NEXUS — الاستخراج العميق لـ X و TikTok من المصادر الحيّة والأرشيفية (الجولة 9).
 *
 * تقنيات مدمجة (مأخوذة من أدوات مفتوحة المصدر معروفة):
 *  • أرشيف التغريدات بصيغة JSON في Wayback: منذ 2022 يحفظ Wayback التغريدة كاستجابة Twitter API v2 كاملة
 *    (نص، تاريخ، إشارات، روابط موسّعة، وسائط، مكان، كائن المؤلف بسيرته وأرقامه) — تقنية waybackpack/twitter-archive-recovery
 *    و wayback-tweets. نقرأ النسخة الخام (id_) لكل تغريدة مؤرشفة ونعيد بناء الخط الزمني والملف الشخصي عبر الزمن.
 *  • تحقق الحذف عبر cdn.syndication.twimg.com/tweet-result (TweetTombstone: حذفها كاتبها / حساب محمي / معلّق).
 *  • TikTok: صفحة الفيديو (__UNIVERSAL_DATA_FOR_REHYDRATION__ › webapp.video-detail › itemStruct) تكشف
 *    locationCreated (دولة النشر الفعلية)، poi (الموقع الموسوم)، الإحصاءات الكاملة، الموسيقى، الوسوم، الإشارات،
 *    لغة النص، تصنيفات المحتوى — تقنية TikTok-Api / tiktok-scraper / tikinfo. قائمة الفيديوهات من embed
 *    (__FRONTITY_CONNECT_STATE__ › videoList) والتعليقات من /api/comment/list (بدون توقيع)، والفيديوهات المحذوفة
 *    من لقطات Wayback لروابط /video/ نفسها.
 *  • معدلات التفاعل (Engagement Rate) بالمعيارين: على المشاهدات وعلى المتابعين، والوسيط، وأفضل محتوى.
 */
import { activityProfile, dedupeCandidates, textCandidates, urlToCandidate } from "./helpers";
import { cdx, archiveHttp } from "./modules-web";
import { fail, ok, type Candidate, type ModuleCtx, type ModuleDef } from "./types";
import { http, pool, readerFetch, safeStr } from "./util";

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TT_HEADERS = {
  "user-agent": CHROME_UA,
  "accept-language": "en-US,en;q=0.9,ar;q=0.8",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};

type J = Record<string, unknown>;
const o = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const a = (v: unknown): J[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as J[]) : []);
const s = (v: unknown, max = 4000): string => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "");
const n = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v);
  return undefined;
};
const iso = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  const num = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null;
  const d = num != null ? new Date(num < 1e12 ? num * 1000 : num) : new Date(String(v));
  return Number.isNaN(d.getTime()) || d.getFullYear() < 2005 ? null : d.toISOString();
};
const tsIso = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}T${ts.slice(8, 10) || "00"}:${ts.slice(10, 12) || "00"}:${ts.slice(12, 14) || "00"}Z`;
const countBy = <T,>(xs: T[], key: (x: T) => string | undefined | null) => {
  const m = new Map<string, number>();
  for (const x of xs) {
    const k = key(x);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((p, q) => q[1] - p[1]);
};
const median = (xs: number[]) => {
  if (!xs.length) return undefined;
  const z = [...xs].sort((p, q) => p - q);
  const m = Math.floor(z.length / 2);
  return z.length % 2 ? z[m] : Math.round((z[m - 1] + z[m]) / 2);
};
const pct = (x: number) => +(x * 100).toFixed(2);
let regionNames: Intl.DisplayNames | null = null;
function countryAr(code: string): string {
  try {
    regionNames ??= new Intl.DisplayNames(["ar"], { type: "region" });
    return regionNames.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}
/** وسائط Wayback: نسخة im_ تعمل حتى بعد موت الرابط الأصلي */
const wbMedia = (ts: string, u: string) => (/^https?:\/\//.test(u) ? `https://web.archive.org/web/${ts}im_/${u}` : u);
const isUnverifiedCollision = (ctx: ModuleCtx) => {
  if ((ctx.entity.confidence ?? 0) >= (ctx.opts.verifiedThreshold ?? 68)) return false;
  if ([...(ctx.seedHandles ?? [])].some((s) => s && String(ctx.entity.value ?? "").toLowerCase().includes(s.toLowerCase()))) return false;
  return ctx.entity.depth > 0 && ctx.entity.data?.origin === "handle_match" && ctx.entity.data?.corroborated === false && !ctx.entity.data?.manual_run;
};
const cleanHandle = (v: string) =>
  v
    .trim()
    .replace(/^https?:\/\/(www\.|mobile\.|m\.)?(twitter|x|tiktok)\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");

const pushC = (arr: Candidate[], c: Candidate | null) => {
  if (c) arr.push(c);
};

/* ============================================================================================
 *                                   X / Twitter — أرشيف التغريدات
 * ============================================================================================ */

export interface ArchivedTweet {
  id: string;
  text: string;
  at: string | null;
  author?: string;
  author_name?: string;
  lang?: string;
  likes?: number;
  replies?: number;
  reposts?: number;
  quotes?: number;
  views?: number;
  reply_to?: string;
  quoted?: string;
  mentions: string[];
  hashtags: string[];
  links: string[];
  media: string[];
  place?: string;
  coords?: [number, number];
  source_app?: string;
  archived_at: string;
  snapshot: string;
  format: string;
  status?: "live" | "deleted" | "protected" | "suspended" | "unavailable" | "unknown";
  status_note?: string;
}
interface ArchivedXUser {
  date: string;
  id?: string;
  username?: string;
  name?: string;
  bio?: string;
  location?: string;
  url?: string;
  created_at?: string | null;
  followers?: number;
  following?: number;
  posts?: number;
  listed?: number;
  verified?: boolean;
  protected?: boolean;
  avatar?: string;
  pinned?: string;
  snapshot: string;
}

/** يفكّ أي صيغة تغريدة مؤرشفة: Twitter API v2 / v1.1 / syndication / GraphQL legacy */
export function parseArchivedTweetJson(raw: string, ts: string, original: string): { tweet: ArchivedTweet | null; users: ArchivedXUser[] } {
  let j: J;
  try {
    j = JSON.parse(raw) as J;
  } catch {
    return { tweet: null, users: [] };
  }
  const snapshot = `https://web.archive.org/web/${ts}/${original}`;
  const archived_at = tsIso(ts);
  const users: ArchivedXUser[] = [];
  const userFrom = (u: J, fmt: "v2" | "v1"): ArchivedXUser => {
    if (fmt === "v2") {
      const pm = o(u.public_metrics);
      const urls = a(o(o(u.entities).url).urls);
      const bioUrls = a(o(o(u.entities).description).urls);
      let bio = s(u.description, 1200);
      for (const x of bioUrls) if (x.url && x.expanded_url) bio = bio.replace(s(x.url), s(x.expanded_url));
      return {
        date: archived_at.slice(0, 10),
        id: s(u.id) || undefined,
        username: s(u.username) || undefined,
        name: s(u.name, 200) || undefined,
        bio: bio || undefined,
        location: s(u.location, 200) || undefined,
        url: s(urls[0]?.expanded_url ?? u.url) || undefined,
        created_at: iso(u.created_at),
        followers: n(pm.followers_count),
        following: n(pm.following_count),
        posts: n(pm.tweet_count),
        listed: n(pm.listed_count),
        verified: typeof u.verified === "boolean" ? u.verified : undefined,
        protected: typeof u.protected === "boolean" ? u.protected : undefined,
        avatar: s(u.profile_image_url).replace("_normal.", "_400x400.") || undefined,
        pinned: s(u.pinned_tweet_id) || undefined,
        snapshot,
      };
    }
    const urls = a(o(o(u.entities).url).urls);
    return {
      date: archived_at.slice(0, 10),
      id: s(u.id_str ?? u.id) || undefined,
      username: s(u.screen_name) || undefined,
      name: s(u.name, 200) || undefined,
      bio: s(u.description, 1200) || undefined,
      location: s(u.location, 200) || undefined,
      url: s(urls[0]?.expanded_url ?? u.url) || undefined,
      created_at: iso(u.created_at),
      followers: n(u.followers_count),
      following: n(u.friends_count),
      posts: n(u.statuses_count),
      listed: n(u.listed_count),
      verified: Boolean(u.verified || u.is_blue_verified),
      protected: typeof u.protected === "boolean" ? u.protected : undefined,
      avatar: s(u.profile_image_url_https).replace("_normal.", "_400x400.") || undefined,
      snapshot,
    };
  };

  // ---- Twitter API v2 { data, includes }
  if (j.data && typeof j.data === "object" && !Array.isArray(j.data) && (o(j.data).text != null || o(j.data).id)) {
    const d = o(j.data);
    const inc = o(j.includes);
    for (const u of a(inc.users)) users.push(userFrom(u, "v2"));
    const authorId = s(d.author_id);
    const author = users.find((u) => u.id === authorId);
    const ent = o(d.entities);
    // note_tweet يأتي أحياناً فارغاً ({entities:{}}) — النص الطويل منه فقط إن وُجد فعلاً
    let text = s(o(d.note_tweet).text, 25000) || s(d.text, 25000);
    // إعادة تغريد مقتطعة («RT @x: …») → النص الكامل من التغريدة الأصلية في includes.tweets
    const rtRef = a(d.referenced_tweets).find((r) => s(r.type) === "retweeted");
    if (rtRef && /…$/.test(text)) {
      const orig = a(inc.tweets).find((t) => s(t.id) === s(rtRef.id));
      const full = orig ? s(o(orig.note_tweet).text, 25000) || s(orig.text, 25000) : "";
      const who = text.match(/^RT @([A-Za-z0-9_]{1,15}):/)?.[1];
      if (full) text = who ? `RT @${who}: ${full}` : full;
    }
    const links: string[] = [];
    for (const u of a(ent.urls)) {
      const full = s(u.unwound_url) || s(u.expanded_url);
      if (full) {
        text = text.replace(s(u.url), full);
        if (!/twitter\.com\/[^/]+\/status\/\d+\/(photo|video)|pic\.twitter\.com/.test(full)) links.push(full);
      }
    }
    const mediaKeys = new Set<string>();
    for (const k of (o(d.attachments).media_keys as unknown[] | undefined) ?? []) mediaKeys.add(String(k));
    const media = a(inc.media)
      .filter((m) => !mediaKeys.size || mediaKeys.has(s(m.media_key)))
      .map((m) => s(m.url) || s(m.preview_image_url))
      .filter(Boolean)
      .map((u) => wbMedia(ts, u));
    const placeId = s(o(d.geo).place_id);
    const place = a(inc.places).find((p) => !placeId || s(p.id) === placeId);
    const coords = o(o(d.geo).coordinates).coordinates as number[] | undefined;
    const pm = o(d.public_metrics);
    const refs = a(d.referenced_tweets);
    const replyTo = refs.find((r) => r.type === "replied_to");
    const quoted = refs.find((r) => r.type === "quoted");
    const replyUser = s(d.in_reply_to_user_id) ? users.find((u) => u.id === s(d.in_reply_to_user_id))?.username : undefined;
    return {
      users,
      tweet: {
        id: s(d.id),
        text,
        at: iso(d.created_at),
        author: author?.username ?? original.match(/(?:twitter|x)\.com\/([^/]+)\/status/i)?.[1],
        author_name: author?.name,
        lang: s(d.lang) || undefined,
        likes: n(pm.like_count),
        replies: n(pm.reply_count),
        reposts: n(pm.retweet_count),
        quotes: n(pm.quote_count),
        views: n(o(d.non_public_metrics).impression_count) ?? n(pm.impression_count),
        reply_to: replyTo ? (replyUser ? `@${replyUser} (${s(replyTo.id)})` : s(replyTo.id)) : undefined,
        quoted: quoted ? s(quoted.id) : undefined,
        mentions: a(ent.mentions).map((m) => s(m.username)).filter(Boolean),
        hashtags: a(ent.hashtags).map((h) => s(h.tag)).filter(Boolean),
        links: [...new Set(links)],
        media,
        place: place ? [s(place.full_name), s(place.country)].filter(Boolean).join("، ") : undefined,
        coords: Array.isArray(coords) && coords.length === 2 ? [coords[1], coords[0]] : undefined,
        source_app: s(d.source) || undefined,
        archived_at,
        snapshot,
        format: "Twitter API v2 JSON",
      },
    };
  }

  // ---- v1.1 / syndication / GraphQL legacy
  const res = o(o(o(o(j.data).tweetResult).result));
  const legacy = Object.keys(o(res.legacy)).length ? o(res.legacy) : j;
  const text0 = s(legacy.full_text ?? legacy.text, 25000);
  if (!text0 && !legacy.id_str) return { tweet: null, users };
  const uRaw = Object.keys(o(legacy.user)).length ? o(legacy.user) : o(o(o(o(res.core).user_results).result).legacy);
  if (Object.keys(uRaw).length) users.push(userFrom(uRaw, "v1"));
  const ent = o(legacy.entities);
  let text = text0;
  const links: string[] = [];
  for (const u of a(ent.urls)) {
    const full = s(u.expanded_url);
    if (full) {
      text = text.replace(s(u.url), full);
      links.push(full);
    }
  }
  const media = [...a(o(legacy.extended_entities).media), ...a(ent.media), ...a(legacy.mediaDetails), ...a(legacy.photos)]
    .map((m) => s(m.media_url_https ?? m.url))
    .filter((u) => /^https?:/.test(u))
    .map((u) => wbMedia(ts, u));
  const place = o(legacy.place);
  const geo = o(legacy.coordinates ?? legacy.geo).coordinates as number[] | undefined;
  return {
    users,
    tweet: {
      id: s(legacy.id_str ?? legacy.id),
      text,
      at: iso(legacy.created_at),
      author: users[0]?.username,
      author_name: users[0]?.name,
      lang: s(legacy.lang) || undefined,
      likes: n(legacy.favorite_count),
      replies: n(legacy.reply_count ?? legacy.conversation_count),
      reposts: n(legacy.retweet_count),
      quotes: n(legacy.quote_count),
      reply_to: s(legacy.in_reply_to_screen_name) ? `@${s(legacy.in_reply_to_screen_name)}` : undefined,
      quoted: s(legacy.quoted_status_id_str) || undefined,
      mentions: a(ent.user_mentions).map((m) => s(m.screen_name)).filter(Boolean),
      hashtags: a(ent.hashtags).map((h) => s(h.text ?? h.tag)).filter(Boolean),
      links: [...new Set(links)],
      media: [...new Set(media)],
      place: s(place.full_name) ? [s(place.full_name), s(place.country)].filter(Boolean).join("، ") : undefined,
      coords: Array.isArray(geo) && geo.length === 2 ? (o(legacy.coordinates).coordinates ? [geo[1], geo[0]] : [geo[0], geo[1]]) : undefined,
      source_app: s(legacy.source).replace(/<[^>]+>/g, "") || undefined,
      archived_at,
      snapshot,
      format: Object.keys(o(res.legacy)).length ? "GraphQL JSON" : "API v1.1 JSON",
    },
  };
}

/** صفحة تغريدة HTML قديمة (قبل 2020) أو صفحة بوسوم og */
function parseArchivedTweetHtml(html: string, ts: string, original: string, id: string): ArchivedTweet | null {
  const snapshot = `https://web.archive.org/web/${ts}/${original}`;
  const pick = (re: RegExp) => html.match(re)?.[1]?.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">") ?? "";
  // HTML القديم: <p class="TweetTextSize ... js-tweet-text tweet-text" ...>نص</p> داخل العنصر data-tweet-id=id
  const block = html.split(`data-tweet-id="${id}"`)[1] ?? "";
  let text = block ? pick(/js-tweet-text[^>]*>([\s\S]*?)<\/p>/).replace(/<[^>]+>/g, "").trim() : "";
  if (!text) {
    const og = pick(/<meta\s+property="og:description"\s+content="([^"]*)"/i) || pick(/<meta\s+content="([^"]*)"\s+property="og:description"/i);
    text = og.replace(/^“|”$/g, "").trim();
  }
  if (!text || /JavaScript is not available|Something went wrong/i.test(text)) return null;
  const t = block.match(/data-time="(\d{9,11})"/)?.[1];
  const stat = (k: string) => n(block.match(new RegExp(`ProfileTweet-action--${k}[\\s\\S]{0,400}?data-tweet-stat-count="(\\d+)"`))?.[1]);
  return {
    id,
    text: text.slice(0, 4000),
    at: iso(t ? Number(t) : null) ?? snowflakeIso(id),
    author: original.match(/(?:twitter|x)\.com\/([^/]+)\/status/i)?.[1],
    likes: stat("favorite"),
    replies: stat("reply"),
    reposts: stat("retweet"),
    mentions: [...text.matchAll(/@([A-Za-z0-9_]{2,15})/g)].map((m) => m[1]),
    hashtags: [...text.matchAll(/#([\p{L}\p{N}_]{2,60})/gu)].map((m) => m[1]),
    links: [...text.matchAll(/https?:\/\/[^\s"<>]+/g)].map((m) => m[0]),
    media: [...block.matchAll(/data-image-url="([^"]+)"/g)].slice(0, 4).map((m) => wbMedia(ts, m[1])),
    archived_at: tsIso(ts),
    snapshot,
    format: "HTML",
  };
}
const snowflakeIso = (id: string): string | null => {
  if (!/^\d{15,20}$/.test(id)) return null;
  return new Date(Number(BigInt(id) >> BigInt(22)) + 1288834974657).toISOString();
};

/** حالة التغريدة الآن عبر syndication (Tombstone) — يميّز «حذفها كاتبها» عن «حساب محمي/معلّق» */
export async function tweetLiveStatus(id: string, signal: AbortSignal): Promise<{ status: ArchivedTweet["status"]; note?: string; live?: J }> {
  try {
    const r = await http(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=a&lang=en`, {
      timeout: 9000,
      signal,
      trusted: true,
      headers: { "user-agent": CHROME_UA },
    });
    if (r.status === 404) return { status: "deleted", note: "غير موجودة (404)" };
    if (!r.ok || !r.text.startsWith("{")) return { status: "unknown" };
    const j = JSON.parse(r.text) as J;
    if (j.__typename === "TweetTombstone") {
      const t = s(o(o(j.tombstone).text).text);
      if (/deleted by the Post author|deleted by the Tweet author/i.test(t)) return { status: "deleted", note: "حذفها كاتبها" };
      if (/limits who can view|protected/i.test(t)) return { status: "protected", note: "الحساب محمي/مقيّد الآن" };
      if (/suspended/i.test(t)) return { status: "suspended", note: "الحساب معلّق" };
      if (/no longer exists/i.test(t)) return { status: "deleted", note: "الحساب لم يعد موجوداً" };
      return { status: "unavailable", note: t.slice(0, 120) };
    }
    if (j.__typename === "Tweet" || j.id_str) return { status: "live", live: j };
    return { status: "unknown" };
  } catch {
    return { status: "unknown" };
  }
}

type QItem = [string, { ts: string; original: string; mime: string; all: number }];
interface TweetHarvest {
  queue: QItem[];
  handle: string;
  cdx_total: number;
  by_host: Record<string, number>;
  by_format: Record<string, number>;
  tweets: ArchivedTweet[];
  users: ArchivedXUser[];
  read: number;
  failed: number;
  pending: number;
  errors: string[];
}
const harvestCache = new Map<string, { at: number; p: Promise<TweetHarvest> }>();

/** يجمع كل التغريدات المؤرشفة لمعرّف (مشترك بين x_archive_tweets و x_deleted — طلبات Wayback مرة واحدة) */
export function harvestArchivedTweets(handle: string, ctx: ModuleCtx, budgetMs: number, resume?: { queue: QItem[]; skip: Set<string>; retryHosts?: string[] }): Promise<TweetHarvest> {
  if (resume) return doHarvest(handle, ctx, budgetMs, resume);
  const key = handle.toLowerCase();
  const hit = harvestCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.p;
  const p = doHarvest(handle, ctx, budgetMs);
  harvestCache.set(key, { at: Date.now(), p });
  if (harvestCache.size > 50) harvestCache.delete(harvestCache.keys().next().value as string);
  p.catch(() => harvestCache.delete(key));
  return p;
}

async function doHarvest(handle: string, ctx: ModuleCtx, budgetMs: number, resume?: { queue: QItem[]; skip: Set<string>; retryHosts?: string[] }): Promise<TweetHarvest> {
  const deadline = Date.now() + budgetMs;
  const errors: string[] = [];
  const byId = new Map<string, { ts: string; original: string; mime: string; all: number }>(resume?.queue ?? []);
  const byHost: Record<string, number> = {};
  const deep = Boolean(ctx.opts.deepArchive);
  // استعلامات CDX متتابعة (لا متوازية) — التوازي على نفس IP يستدعي حجب Wayback
  // في الاستئناف: نعيد فقط النطاقات التي فشل استعلامها سابقاً (twitter.com يحمل أغلب اللقطات — فشله لا يُترك)
  const hosts = resume ? resume.retryHosts ?? [] : deep ? ["twitter.com", "x.com", "mobile.twitter.com"] : ["twitter.com", "x.com"];
  for (const host of hosts) {
    await (async () => {
      try {
        // تحت الضغط تستغرق البادئة الكبيرة 30–40ث: مهلة واحدة طويلة أفضل من 3 محاولات قصيرة تُهدر الميزانية
        if (host !== "twitter.com" && errors.some((e) => /timeout|مهلة|HTTP 5/i.test(e))) return;
        if (Date.now() > deadline - 20000) return;
        const rows = await cdx(`${host}/${handle}/status/`, { matchType: "prefix", page: 0, timeout: Math.min(55000, Math.max(20000, deadline - Date.now() - 15000)), retries: 1, signal: ctx.signal });
        byHost[host] = rows.length;
        for (const r of rows) {
          const id = r.original.match(/status(?:es)?\/(\d{6,25})/)?.[1];
          if (!id || /\/(photo|video|analytics|likes|retweets)\b/.test(r.original.split(id)[1] ?? "")) continue;
          const cur = byId.get(id);
          const score = (m: string, ts: string) => (/json/.test(m) ? 3 : /html/.test(m) && ts < "20200601" ? 2 : /html/.test(m) ? 1 : 0);
          if (!cur || score(r.mime, r.timestamp) > score(cur.mime, cur.ts)) byId.set(id, { ts: r.timestamp, original: r.original, mime: r.mime, all: (cur?.all ?? 0) + 1 });
          else cur.all++;
        }
      } catch (e) {
        errors.push(`CDX ${host}: ${e instanceof Error ? e.message : "فشل"}`);
      }
    })();
  }
  // ترتيب القراءة: JSON أولاً (أغنى صيغة)، الأحدث أولاً، ثم HTML القديم
  const queue: QItem[] = [...byId.entries()].filter(([id]) => !resume?.skip.has(id)).sort((x, y) => {
    const sx = /json/.test(x[1].mime) ? 2 : x[1].ts < "20200601" ? 1 : 0;
    const sy = /json/.test(y[1].mime) ? 2 : y[1].ts < "20200601" ? 1 : 0;
    return sy - sx || y[0].localeCompare(x[0], "en", { numeric: true });
  });
  const cap = deep ? 120 : 70;
  const pick = queue.slice(0, cap);
  const tweets: ArchivedTweet[] = [];
  const users: ArchivedXUser[] = [];
  const byFormat: Record<string, number> = {};
  let failed = 0;
  let pending = queue.length - pick.length;
  const readIds = new Set<string>();
  const failedIds: string[] = [];
  await pool(pick, 4, async ([id, r]) => {
    if (Date.now() > deadline || ctx.signal.aborted) {
      pending++;
      return;
    }
    readIds.add(id);
    try {
      const res = await archiveHttp(`https://web.archive.org/web/${r.ts}id_/${r.original}`, { timeout: 15000, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(Math.max(2000, deadline + 3000 - Date.now()))]), maxBytes: 1_500_000, retries: 1 });
      if (!res.ok || !res.text) {
        failed++;
        failedIds.push(id);
        return;
      }
      const body = res.text.trimStart();
      let tw: ArchivedTweet | null = null;
      if (body.startsWith("{")) {
        const p = parseArchivedTweetJson(body, r.ts, r.original);
        tw = p.tweet;
        users.push(...p.users);
      } else tw = parseArchivedTweetHtml(body, r.ts, r.original, id);
      if (tw && (tw.text || tw.media.length)) {
        if (!tw.id) tw.id = id;
        tweets.push(tw);
        byFormat[tw.format] = (byFormat[tw.format] ?? 0) + 1;
      } else failed++;
    } catch (e) {
      failed++;
      failedIds.push(id);
      readIds.delete(id);
      if (errors.length < 6) errors.push(e instanceof Error ? e.message : "فشل");
    }
  });
  tweets.sort((x, y) => (y.at ?? y.archived_at).localeCompare(x.at ?? x.archived_at));
  // ما تبقّى للجولات التالية: غير المقروء + ما فشل لأسباب مؤقتة (يُعاد مرة)
  const rest = queue.filter(([id]) => !readIds.has(id));
  return { handle, cdx_total: byId.size, by_host: byHost, by_format: byFormat, tweets, users, read: tweets.length, failed, pending, errors, queue: rest };
}

/** يُبقي كائنات المؤلف المميّزة فقط (تغيّر حقل) لتخزين حالة الحصاد */
function compactUsers(users: ArchivedXUser[], handle: string): ArchivedXUser[] {
  const out: ArchivedXUser[] = [];
  const seen = new Set<string>();
  for (const u of [...users].sort((p, q) => p.date.localeCompare(q.date))) {
    if (u.username?.toLowerCase() !== handle.toLowerCase()) continue;
    const k = [u.name, u.bio, u.location, u.url, u.followers, u.avatar].join("|");
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(u);
  }
  return out.slice(-200);
}

function profileTimeline(users: ArchivedXUser[], handle: string) {
  const mine = users
    .filter((u) => u.username?.toLowerCase() === handle.toLowerCase())
    .sort((p, q) => p.date.localeCompare(q.date));
  const rows: ArchivedXUser[] = [];
  for (const u of mine) {
    const last = rows[rows.length - 1];
    if (last && last.name === u.name && last.bio === u.bio && last.location === u.location && last.url === u.url && last.followers === u.followers) continue;
    rows.push(u);
  }
  const changes: { date: string; field: string; from: unknown; to: unknown }[] = [];
  for (let i = 1; i < rows.length; i++)
    for (const f of ["name", "bio", "location", "url", "avatar"] as const) {
      const p = rows[i - 1][f];
      const q = rows[i][f];
      if (p && q && p !== q) changes.push({ date: rows[i].date, field: f, from: p, to: q });
    }
  return { rows, changes, latest: rows[rows.length - 1] ?? null, id: mine.find((u) => u.id)?.id, created: mine.find((u) => u.created_at)?.created_at };
}

const xArchiveTweets: ModuleDef = {
  id: "x_archive_tweets",
  name: "أرشيف التغريدات الكامل (Wayback JSON — نصوص ووسائط وملف شخصي عبر الزمن)",
  category: "x",
  accepts: ["x_account"],
  collect: "archive",
  description:
    "يستخرج كل تغريدة مؤرشفة للحساب من Wayback (twitter.com/x.com/mobile) ويقرأ نسختها الخام: يحفظ Wayback منذ 2022 التغريدة كاستجابة Twitter API كاملة — النص الكامل، التاريخ، التفاعل، الإشارات، الوسوم، الروابط الموسّعة، الوسائط (عبر نسخة الأرشيف)، المكان، وكائن المؤلف (السيرة/الموقع/الأرقام في كل تاريخ). ثم يتحقق حياً من حالة كل تغريدة (محذوفة/محمي/معلّق) ويبني نمط النشاط وشبكة التفاعل وتاريخ تغيّر الملف.",
  async run(ctx) {
    if (isUnverifiedCollision(ctx)) return ok({ skipped: "حساب غير مؤكّد الارتباط — شغّله يدوياً" }, [], { engine: "wayback-json" });
    const handle = cleanHandle(ctx.entity.value);
    if (!/^[A-Za-z0-9_]{1,20}$/.test(handle)) return fail("معرّف X غير صالح");
    const budget = Math.min(78_000, (ctx.opts.moduleTimeoutSec - 8) * 1000);
    // الحصاد التدريجي: نستأنف من حالة الجولة السابقة (اللقطات المقروءة/المتبقية) وندمج النتائج
    const prev = (await ctx.resultsOf("x_archive_tweets").catch(() => [])).filter((r) => r.entityId === ctx.entity.id).map((r) => o(o(r.data).harvest_state)).find((x) => Array.isArray(x.queue));
    const round = (n(prev?.round) ?? 0) + 1;
    const prevTweets = (prev ? (prev.tweets as ArchivedTweet[] | undefined) ?? [] : []).filter((t) => t && t.id);
    const prevUsers = (prev ? (prev.users as ArchivedXUser[] | undefined) ?? [] : []).filter(Boolean);
    const resume = prev ? { queue: (prev.queue as QItem[]) ?? [], skip: new Set(prevTweets.map((t) => t.id)), retryHosts: (prev.failed_hosts as string[] | undefined) ?? [] } : undefined;
    const h0 = await harvestArchivedTweets(handle, ctx, budget - 14_000, resume);
    const seenT = new Set<string>();
    const h: TweetHarvest = {
      ...h0,
      cdx_total: prev ? Math.max(n(prev.cdx_total) ?? 0, h0.cdx_total) : h0.cdx_total,
      by_host: prev ? { ...(o(prev.by_host) as Record<string, number>), ...h0.by_host } : h0.by_host,
      tweets: [...h0.tweets, ...prevTweets].filter((t) => !seenT.has(t.id) && Boolean(seenT.add(t.id))).sort((x, y) => (y.at ?? y.archived_at).localeCompare(x.at ?? x.archived_at)),
      users: [...prevUsers, ...h0.users],
    };
    h.read = h.tweets.length;
    h.pending = h0.queue.length;
    const stall = h0.tweets.length || Object.values(h0.by_host).some((v) => v > 0) ? 0 : (n(prev?.stall) ?? 0) + 1;
    // نطاقات فشل استعلامها (لا «صفر نتائج») → تُعاد في الجولة التالية
    const failedHosts = ["twitter.com", "x.com", "mobile.twitter.com"].filter((hst) => h0.errors.some((e) => e.startsWith(`CDX ${hst}:`)) && h.by_host[hst] == null);
    // فشل CDX على كل النطاقات ≠ «لا توجد تغريدات» → خطأ مؤقت يُعاد تلقائياً
    if (!h.cdx_total && !prev && !Object.values(h0.by_host).some((v) => v > 0) && h0.errors.some((e) => e.startsWith("CDX") && /مشغول|HTTP 5|timeout|مهلة/i.test(e))) {
      harvestCache.delete(handle.toLowerCase());
      return ok({ handle, unavailable: true, outcome: "unavailable", unavailable_reason: "أرشيف Wayback مشغول مؤقتاً؛ أُجّل حصاد منشورات X", errors: h0.errors }, [], { engine: "wayback-json" });
    }
    if (!h.cdx_total)
      return ok({ handle, archived_tweets: 0, cdx_by_host: h.by_host, errors: h.errors, empty: true, empty_reason: "لا توجد تغريدات مؤرشفة لهذا المعرّف في Wayback (twitter.com / x.com / mobile.twitter.com)." }, [], { engine: "wayback-json" });

    const own = h.tweets.filter((t) => !t.author || t.author.toLowerCase() === handle.toLowerCase());
    // حالة كل تغريدة الآن (أحدث 30) — syndication tombstone
    const checkList = own.slice(0, 30);
    const st = await pool(checkList, 5, (t) => tweetLiveStatus(t.id, ctx.signal));
    checkList.forEach((t, i) => {
      t.status = st[i].status;
      t.status_note = st[i].note;
      const live = st[i].live;
      if (live) {
        t.likes = n(live.favorite_count) ?? t.likes;
        t.replies = n(live.conversation_count) ?? t.replies;
      }
    });
    const tl = profileTimeline(h.users, handle);
    const act = activityProfile(own.map((t) => t.at));
    const ments = countBy(own.flatMap((t) => [...new Set(t.mentions.map((m) => m.toLowerCase()))]), (x) => x).filter(([m]) => m !== handle.toLowerCase());
    const replyPartners = countBy(own, (t) => t.reply_to?.match(/^@([A-Za-z0-9_]+)/)?.[1]?.toLowerCase());
    const tags = countBy(own.flatMap((t) => t.hashtags.map((x) => x.toLowerCase())), (x) => x);
    const domains = countBy(own.flatMap((t) => t.links), (u) => {
      try {
        return new URL(u).hostname.replace(/^www\./, "");
      } catch {
        return null;
      }
    });
    const langs = countBy(own, (t) => t.lang);
    const places = countBy(own, (t) => t.place);
    const apps = countBy(own, (t) => t.source_app);
    const withViews = own.filter((t) => t.views);
    const inter = own.map((t) => (t.likes ?? 0) + (t.replies ?? 0) + (t.reposts ?? 0) + (t.quotes ?? 0));
    const followers = tl.latest?.followers;
    const deleted = own.filter((t) => t.status === "deleted");
    const engagement = own.length
      ? {
          tweets_measured: own.length,
          avg_interactions: +(inter.reduce((p, q) => p + q, 0) / own.length).toFixed(2),
          median_interactions: median(inter),
          avg_likes: +(own.reduce((p, t) => p + (t.likes ?? 0), 0) / own.length).toFixed(2),
          engagement_rate_by_followers: followers ? pct(inter.reduce((p, q) => p + q, 0) / own.length / followers) : undefined,
          engagement_rate_by_views: withViews.length ? pct(withViews.reduce((p, t) => p + (t.likes ?? 0) + (t.replies ?? 0) + (t.reposts ?? 0), 0) / withViews.reduce((p, t) => p + (t.views ?? 0), 0)) : undefined,
          replies_share: pct(own.filter((t) => t.reply_to).length / own.length),
          top_tweet: [...own].sort((p, q) => (q.likes ?? 0) + (q.reposts ?? 0) - (p.likes ?? 0) - (p.reposts ?? 0))[0]?.snapshot,
        }
      : null;

    const insights: string[] = [];
    insights.push(`قُرئت ${h.read} تغريدة مؤرشفة نصاً كاملاً من أصل ${h.cdx_total} رابط تغريدة في Wayback (الجولة ${round}، +${h0.tweets.length} جديدة)${h.pending ? ` — ${h.pending} لقطة متبقية تُقرأ تلقائياً في الجولات التالية` : " — اكتمل الحصاد"}.`);
    if (deleted.length) insights.push(`${deleted.length} تغريدة محذوفة الآن ونصّها مُستعاد من الأرشيف.`);
    if (tl.created) insights.push(`تاريخ إنشاء الحساب (من كائن API المؤرشف): ${tl.created.slice(0, 10)} — المعرّف الرقمي الثابت ${tl.id ?? "؟"}.`);
    if (tl.changes.length) insights.push(`رُصد ${tl.changes.length} تغيير في الاسم/السيرة/الموقع/الرابط عبر اللقطات.`);
    if (act?.timezone_estimate) insights.push(`المنطقة الزمنية المرجّحة من أوقات النشر: ${act.timezone_estimate}.`);
    if (places.length) insights.push(`أماكن موسومة في التغريدات: ${places.slice(0, 4).map(([p, c]) => `${p} (${c})`).join("، ")}.`);
    if (ments.length) insights.push(`أكثر الحسابات إشارةً: ${ments.slice(0, 5).map(([m, c]) => `@${m} (${c})`).join("، ")}.`);
    if (domains.length) insights.push(`أكثر النطاقات مشاركة: ${domains.slice(0, 5).map(([d, c]) => `${d} (${c})`).join("، ")}.`);

    // ---- المرشّحون
    const cands: Candidate[] = [];
    const latest = tl.latest;
    if (latest?.url) pushC(cands, urlToCandidate(latest.url, 74, "link", "رابط الملف الشخصي (أرشيف API)", { archived_at: latest.date }));
    for (const r of tl.rows) {
      for (const u of (r.bio ?? "").match(/https?:\/\/[^\s]+/g) ?? []) pushC(cands, urlToCandidate(u, 72, "link", `رابط في سيرة X المؤرشفة ${r.date}`, { snapshot: r.snapshot }));
      if (r.bio) cands.push(...textCandidates(r.bio, 70, "self", `سيرة X مؤرشفة ${r.date}`));
    }
    for (const r of tl.rows) {
      if (r.location) cands.push({ type: "location", value: safeStr(r.location, 80), relation: `موقع ملف X المؤرشف (${r.date})`, confidence: 66, origin: "self", data: { snapshot: r.snapshot } });
    }
    for (const c of tl.changes.filter((x) => x.field === "name")) cands.push({ type: "name", value: safeStr(String(c.from), 80), relation: `اسم ظاهر سابق على X (حتى ${c.date})`, confidence: 62, origin: "self" });
    // روابط نشرها صاحب الحساب في تغريداته (حسابات تواصل بديلة: سناب/واتساب/تيليجرام…)
    const linkCount = countBy(own.flatMap((t) => [...new Set(t.links)]), (u) => u.replace(/\?.*$/, "").replace(/\/$/, ""));
    for (const [u, c] of linkCount.slice(0, 25)) {
      if (/(?:twitter|x)\.com\/[^/]+\/status\//i.test(u)) continue;
      pushC(cands, urlToCandidate(u, Math.min(76, 60 + c * 4), "link", `رابط نشره الحساب في ${c} تغريدة مؤرشفة`));
    }
    for (const t of own) if (t.text) cands.push(...textCandidates(t.text, 60, "archive", "نص تغريدة مؤرشفة"));
    for (const [m, c] of ments.filter(([, c]) => c >= 2).slice(0, 12))
      cands.push({ type: "x_account", value: m, relation: `تفاعل متكرر في التغريدات المؤرشفة (${c} مرة)`, confidence: Math.min(58, 44 + c * 2), origin: "engage", terminal: true, data: { mentions: c } });
    for (const t of deleted.slice(0, 10))
      cands.push({ type: "url", value: t.snapshot, label: "تغريدة محذوفة (مستعادة)", relation: "تغريدة محذوفة نصّها محفوظ في الأرشيف", confidence: 64, origin: "archive", terminal: true, data: { tweet_id: t.id, text: t.text.slice(0, 400), at: t.at } });

    return ok(
      {
        handle,
        // يستمر الحصاد ما دام هناك متبقٍّ؛ يتوقف بعد جولتين متتاليتين بلا تقدم (أرشيف محجوب/مزدحم)
        partial: (h.pending > 0 || failedHosts.length > 0) && stall < 2,
        round,
        harvest_state: {
          round,
          stall,
          failed_hosts: failedHosts,
          cdx_total: h.cdx_total,
          by_host: h.by_host,
          queue: h0.queue.slice(0, 4000),
          tweets: h.tweets.slice(0, 600),
          users: compactUsers(h.users, handle),
        },
        archived_tweets: h.cdx_total,
        read_tweets: h.read,
        failed_reads: h.failed,
        pending_reads: h.pending,
        cdx_by_host: h.by_host,
        formats: h.by_format,
        deleted_count: deleted.length,
        insights,
        account_signals: {
          user_id: tl.id,
          created_at: tl.created ?? undefined,
          verified: latest?.verified,
          protected: latest?.protected,
          location: latest?.location,
          listed: latest?.listed,
        },
        engagement,
        tweets: own.slice(0, 150).map((t) => ({
          id: t.id,
          text: t.text,
          at: t.at,
          likes: t.likes,
          replies: t.replies,
          reposts: t.reposts,
          quotes: t.quotes,
          views: t.views,
          media: t.media,
          hashtags: t.hashtags,
          location: t.place,
          lat: t.coords?.[0],
          lng: t.coords?.[1],
          url: `https://x.com/${t.author ?? handle}/status/${t.id}`,
          snapshot: t.snapshot,
          archived_at: t.archived_at,
          source: t.status === "deleted" ? `🗑 محذوفة — ${t.status_note ?? ""}` : t.status === "live" ? "✅ ما زالت منشورة" : t.status_note ?? t.format,
          kind: t.reply_to ? `رد على ${t.reply_to}` : t.quoted ? "اقتباس" : undefined,
          lang: t.lang,
          links: t.links,
        })),
        media: [...new Set(own.flatMap((t) => t.media))].slice(0, 60).map((u) => ({ kind: "image", url: u })),
        activity: act,
        hashtags: tags.slice(0, 30).map(([tag, count]) => ({ tag, count })),
        mentioned_accounts: ments.slice(0, 30).map(([handle, count]) => ({ handle, count })),
        reply_partners: replyPartners.slice(0, 20).map(([handle, count]) => ({ handle, count })),
        shared_domains: domains.slice(0, 20).map(([domain, count]) => ({ domain, count })),
        languages: langs.map(([lang, count]) => ({ lang, count })),
        places: places.map(([place, count]) => ({ place, count })),
        source_apps: apps.map(([app, count]) => ({ app, count })),
        profile_history: tl.rows.map((r) => ({ date: r.date, name: r.name, bio: r.bio, followers: r.followers, following: r.following, posts: r.posts, location: r.location, external_url: r.url, snapshot: r.snapshot, archive: "wayback" })),
        profile_history_changes: tl.changes,
        errors: h.errors,
      },
      dedupeCandidates(cands).slice(0, 60),
      { engine: "wayback-json+syndication" },
    );
  },
};

/* ============================================================================================
 *                                   TikTok — المحلل العميق
 * ============================================================================================ */

interface TtVideo {
  id: string;
  desc: string;
  at: string | null;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  reposts?: number;
  duration?: number;
  cover?: string;
  country?: string;
  poi?: { name: string; address?: string; city?: string; region?: string; country?: string; type?: string; id?: string };
  music?: { title?: string; author?: string; original?: boolean; id?: string };
  hashtags: string[];
  mentions: string[];
  lang?: string;
  labels: string[];
  aigc?: boolean;
  ad?: boolean;
  source: "live" | "archive" | "embed";
  deleted?: boolean;
  snapshot?: string;
}

function ttItemToVideo(it: J, src: TtVideo["source"]): TtVideo | null {
  const id = s(it.id);
  if (!id) return null;
  const st = { ...o(it.stats), ...o(it.statsV2) };
  const v = o(it.video);
  const poi = o(it.poi);
  const music = o(it.music);
  const author = typeof it.author === "string" ? it.author : s(o(it.author).uniqueId);
  const textExtra = a(it.textExtra).concat(a(it.contents).flatMap((c) => a(c.textExtra)));
  return {
    id,
    desc: s(it.desc, 4000),
    at: iso(it.createTime),
    views: n(st.playCount),
    likes: n(st.diggCount),
    comments: n(st.commentCount),
    shares: n(st.shareCount),
    saves: n(st.collectCount),
    reposts: n(st.repostCount),
    duration: n(v.duration),
    cover: s(v.cover || v.originCover || v.dynamicCover) || undefined,
    country: s(it.locationCreated) || undefined,
    poi: s(poi.name)
      ? { name: s(poi.name), address: s(poi.address) || undefined, city: s(poi.city) || undefined, region: s(poi.province) || undefined, country: s(poi.country) || undefined, type: s(poi.ttTypeNameMedium ?? poi.type) || undefined, id: s(poi.id) || undefined }
      : undefined,
    music: Object.keys(music).length ? { title: s(music.title, 200) || undefined, author: s(music.authorName, 120) || undefined, original: Boolean(music.original), id: s(music.id) || undefined } : undefined,
    hashtags: [...new Set([...a(it.challenges).map((c) => s(c.title)), ...textExtra.map((t) => s(t.hashtagName))].filter(Boolean))].slice(0, 20),
    mentions: [...new Set(textExtra.map((t) => s(t.userUniqueId)).filter((u) => u && u !== author))].slice(0, 20),
    lang: s(it.textLanguage) || undefined,
    labels: (Array.isArray(it.diversificationLabels) ? (it.diversificationLabels as unknown[]) : []).map(String).slice(0, 6),
    aigc: it.IsAigc === true || Boolean(s(it.AIGCDescription)),
    ad: it.isAd === true,
    source: src,
  };
}

function ttUniversal(html: string): J | null {
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return o(o(JSON.parse(m[1]) as J).__DEFAULT_SCOPE__);
  } catch {
    return null;
  }
}
function ttSigiItem(html: string, id: string): J | null {
  const m = html.match(/<script id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/) ?? html.match(/window\['SIGI_STATE'\]\s*=\s*(\{[\s\S]*?\});\s*window\[/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[1]) as J;
    return o(o(j.ItemModule)[id]) ?? null;
  } catch {
    return null;
  }
}

async function ttVideoPage(handle: string, id: string, signal: AbortSignal): Promise<{ item: J | null; status: number; code?: number }> {
  const r = await http(`https://www.tiktok.com/@${handle}/video/${id}`, { timeout: 14000, signal, trusted: true, headers: TT_HEADERS, maxBytes: 2_500_000 }).catch(() => null);
  if (!r?.ok) return { item: null, status: r?.status ?? 0 };
  const sc = ttUniversal(r.text);
  const vd = o(sc?.["webapp.video-detail"]);
  const item = o(o(vd.itemInfo).itemStruct);
  return { item: Object.keys(item).length ? item : null, status: r.status, code: n(vd.statusCode) };
}

async function ttComments(id: string, signal: AbortSignal, count = 50) {
  const r = await http(`https://www.tiktok.com/api/comment/list/?aid=1988&aweme_id=${id}&count=${count}&cursor=0`, {
    timeout: 12000,
    signal,
    trusted: true,
    headers: { ...TT_HEADERS, accept: "application/json", referer: `https://www.tiktok.com/video/${id}` },
  }).catch(() => null);
  if (!r?.ok || !r.text.startsWith("{")) return { total: undefined as number | undefined, comments: [] as J[] };
  try {
    const j = JSON.parse(r.text) as J;
    return { total: n(j.total), comments: a(j.comments) };
  } catch {
    return { total: undefined, comments: [] };
  }
}

/** مرآة tikwm (واجهة عامة بلا توقيع): ملف المستخدم + منشوراته — عبر القارئ عند حجب Cloudflare */
async function tikwmUser(handle: string, signal: AbortSignal): Promise<{ user: J; stats: J; videos: J[] }> {
  const hdrs = { accept: "application/json", "user-agent": CHROME_UA };
  const parse = (t: string): J => {
    const m = t.trim().startsWith("{") ? t : t.match(/\{[\s\S]*\}/)?.[0] ?? "";
    if (!m) return {};
    try {
      return o(JSON.parse(m));
    } catch {
      return {};
    }
  };
  const grab = async (url: string): Promise<J> => {
    const r = await http(url, { timeout: 12000, signal, trusted: true, headers: hdrs }).catch(() => null);
    if (r?.text && r.text.trim().startsWith("{") && !/just a moment/i.test(r.text.slice(0, 400))) return parse(r.text);
    // حجب Cloudflare → القارئ (r.jina.ai) يجلب الاستجابة عبر متصفح حقيقي
    const rd = await readerFetch(url, { signal, timeout: 25000 }).catch(() => null);
    return rd ? parse(rd) : {};
  };
  const [ji, jp] = await Promise.all([
    grab(`https://www.tikwm.com/api/user/info?unique_id=${encodeURIComponent(handle)}`),
    grab(`https://www.tikwm.com/api/user/posts?unique_id=${encodeURIComponent(handle)}&count=30&cursor=0`),
  ]);
  const dInfo = o(ji.data);
  const dPosts = o(jp.data);
  return { user: o(dInfo.user), stats: o(dInfo.stats), videos: a(dPosts.videos) };
}

/** مرآة Urlebird: تحفظ فيديوهات TikTok (حتى المحذوفة أحياناً) — مباشرة ثم عبر القارئ عند الحجب */
async function urlebirdVideos(handle: string, signal: AbortSignal): Promise<{ videos: { id: string; desc: string }[]; found: number }> {
  const url = `https://urlebird.com/user/${encodeURIComponent(handle)}/`;
  let text = "";
  const r = await http(url, { timeout: 15000, signal, maxBytes: 3_000_000, headers: { "user-agent": CHROME_UA, accept: "text/html" } }).catch(() => null);
  if (r?.ok && r.text.length > 500 && !/just a moment|attention required/i.test(r.text.slice(0, 2000))) text = r.text;
  if (!text) text = (await readerFetch(url, { signal, timeout: 25000 }).catch(() => null)) ?? "";
  if (text.length < 200) return { videos: [], found: 0 };
  const out = new Map<string, string>();
  for (const m of text.matchAll(/href="[^"]*\/video\/(\d{15,22})[^"]*"[^>]*>([\s\S]{0,400}?)<\/a>/g)) {
    const desc = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!out.has(m[1])) out.set(m[1], desc);
  }
  // روابط القارئ (Markdown) + أي معرّفات فيديو ظهرت في الصفحة
  for (const m of text.matchAll(/\]\((https?:[^)\s]*\/video\/(\d{15,22})[^)\s]*)\)/g)) {
    const near = text.slice(Math.max(0, m.index! - 200), m.index!).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!out.has(m[2])) out.set(m[2], near.slice(-120));
  }
  for (const m of text.matchAll(/\/video\/(\d{15,22})/g)) if (!out.has(m[1])) out.set(m[1], "");
  return { videos: [...out.entries()].slice(0, 40).map(([id, desc]) => ({ id, desc })), found: out.size };
}

/** أرشيف arquivo.pt (CDX) — طبقة أرشيفية ثانية حين يكون Wayback مشغولاً */
async function arquivoCdx(pattern: string, signal: AbortSignal): Promise<{ original: string; timestamp: string; status: string }[]> {
  const r = await http(`https://arquivo.pt/wayback/cdx?url=${encodeURIComponent(pattern)}&output=json&limit=80`, {
    timeout: 15000,
    signal,
    trusted: true,
    maxBytes: 1_500_000,
    headers: { accept: "application/json", "user-agent": CHROME_UA },
  }).catch(() => null);
  if (!r?.ok || !r.text.trim().startsWith("[")) return [];
  try {
    const rows = JSON.parse(r.text) as unknown[];
    return rows
      .map((row) => {
        const c = Array.isArray(row) ? (row as unknown[]) : [];
        return { original: s(c[2]), timestamp: s(c[1]), status: s(c[4]) };
      })
      .filter((x) => x.original.includes("/video/") && /^\d{8,14}/.test(x.timestamp));
  } catch {
    return [];
  }
}

const tiktokDeep: ModuleDef = {
  id: "tiktok_deep",
  name: "محلل TikTok العميق (دولة النشر، الموقع، التفاعل، التعليقات، المحذوف)",
  category: "tiktok",
  accepts: ["tiktok_account"],
  collect: "tweets",
  description:
    "يحلّل حساب TikTok بعمق: بيانات الحساب الخفية (تاريخ الإنشاء، اللغة، آخر تغيير للاسم/المعرّف، secUid)، قائمة الفيديوهات (embed) + الفيديوهات المؤرشفة/المحذوفة (Wayback)، ثم يفتح كل فيديو ليستخرج دولة النشر الفعلية locationCreated والموقع الموسوم POI والإحصاءات الكاملة والموسيقى والوسوم والإشارات ولغة النص وتصنيف المحتوى، ويحسب معدلات التفاعل ونمط النشاط والمنطقة الزمنية، ويقرأ التعليقات (أكثر المعلّقين، ردود صاحب الحساب).",
  async run(ctx) {
    const handle = cleanHandle(ctx.entity.value);
    if (!/^[A-Za-z0-9_.]{2,30}$/.test(handle)) return fail("معرّف TikTok غير صالح");
    const deadline = Date.now() + Math.min(80_000, (ctx.opts.moduleTimeoutSec - 6) * 1000);
    const deep = Boolean(ctx.opts.deepArchive);
    const errors: string[] = [];

    // 1) الملف الشخصي + embed + CDX للفيديوهات المؤرشفة — بالتوازي
    const [prof, emb, arch] = await Promise.all([
      http(`https://www.tiktok.com/@${handle}`, { timeout: 15000, signal: ctx.signal, trusted: true, headers: TT_HEADERS, maxBytes: 2_500_000 }).catch((e: Error) => (errors.push(`profile: ${e.message}`), null)),
      http(`https://www.tiktok.com/embed/@${handle}`, { timeout: 15000, signal: ctx.signal, trusted: true, headers: TT_HEADERS, maxBytes: 2_500_000 }).catch((e: Error) => (errors.push(`embed: ${e.message}`), null)),
      Promise.all(
        ["tiktok.com/@" + handle + "/video/", "m.tiktok.com/@" + handle + "/video/"].map((u) =>
          // الأرشيف اختياري هنا (إثراء للفيديوهات المحذوفة) — لا يُسمح له باستهلاك ميزانية الوحدة
          cdx(u, { matchType: "prefix", page: 0, timeout: 25000, retries: 1, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(30_000)]) }).catch((e: Error) => (errors.push(`CDX: ${e.message}`), [])),
        ),
      ).then((x) => x.flat()),
    ]);
    const scope = prof?.ok ? ttUniversal(prof.text) : null;
    const ud = o(scope?.["webapp.user-detail"]);
    const user = o(o(ud.userInfo).user);
    const stats = { ...o(o(ud.userInfo).stats), ...o(o(ud.userInfo).statsV2) };
    if (n(ud.statusCode) && n(ud.statusCode) !== 0 && !Object.keys(user).length) errors.push(`TikTok statusCode ${ud.statusCode} (${s(ud.statusMsg) || "الحساب غير متاح/محظور إقليمياً"})`);

    let embedVideos: J[] = [];
    let embedUser: J = {};
    if (emb?.ok) {
      const m = emb.text.match(/<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
      if (m) {
        try {
          const d = o(o(o(JSON.parse(m[1]) as J).source).data);
          const k = Object.keys(d).find((x) => x.toLowerCase().includes(`/embed/@${handle.toLowerCase()}`));
          const e = o(k ? d[k] : null);
          embedVideos = a(e.videoList);
          embedUser = o(e.userInfo);
        } catch {
          /* تالف */
        }
      }
    }
    // 1.5) مصادر مرآة حين يُمسح الحساب أو تُحجب واجهاته (لا/قليل فيديوهات): tikwm + Urlebird + arquivo.pt
    // — Urlebird تحديداً تحتفظ بفيديوهات حُذفت من TikTok نفسه، وتُغلق فجوة «لا مصدر للمحتوى المحذوف إلا الأرشيف»
    if (embedVideos.length + arch.length < 3) {
      const [tw, ur, ar] = await Promise.all([
        tikwmUser(handle, AbortSignal.any([ctx.signal, AbortSignal.timeout(18_000)])).catch(() => null),
        urlebirdVideos(handle, AbortSignal.any([ctx.signal, AbortSignal.timeout(18_000)])).catch(() => ({ videos: [], found: 0 })),
        arquivoCdx(`tiktok.com/@${handle}/video/*`, AbortSignal.any([ctx.signal, AbortSignal.timeout(18_000)])).catch(() => []),
      ]);
      if (tw) {
        for (const v of tw.videos) {
          const id = s(v.video_id ?? v.id);
          if (!id) continue;
          embedVideos.push({
            id,
            desc: s(v.title, 2000),
            createTime: n(v.create_time),
            playCount: n(v.play_count),
            diggCount: n(v.digg_count),
            commentCount: n(v.comment_count),
            shareCount: n(v.share_count),
            coverUrl: s(v.cover) || undefined,
            fromTikwm: true,
          });
        }
        if (!Object.keys(embedUser).length && Object.keys(tw.user).length) embedUser = { ...tw.user, ...tw.stats };
      }
      for (const v of ur.videos) {
        if (!embedVideos.some((x) => s(x.id) === v.id)) embedVideos.push({ id: v.id, desc: v.desc, fromUrleird: true });
      }
      for (const r of ar) arch.push({ mime: "", digest: "", ...r });
    }

    const archived = new Map<string, { ts: string; original: string }>();
    for (const r of arch) {
      const id = r.original.match(/\/video\/(\d{15,22})/)?.[1];
      if (id && (!archived.has(id) || (r.status === "200" && archived.get(id)!.ts < r.timestamp))) archived.set(id, { ts: r.timestamp, original: r.original });
    }
    const ids = [...new Set([...embedVideos.map((v) => s(v.id)), ...[...archived.keys()].sort().reverse()].filter(Boolean))];
    if (!Object.keys(user).length && !Object.keys(embedUser).length && !ids.length)
      return ok({ handle, note: "لم تُتح بيانات الحساب (قد يكون محذوفاً أو محظوراً إقليمياً) ولا توجد فيديوهات مؤرشفة.", errors }, [], { engine: "tiktok-deep" });

    // 2) فتح كل فيديو (حياً، وإن حُذف فمن لقطته في الأرشيف)
    const cap = deep ? 36 : 22;
    const videos: TtVideo[] = [];
    let pendingVideos = Math.max(0, ids.length - cap);
    await pool(ids.slice(0, cap), 4, async (id) => {
      if (Date.now() > deadline - 22_000 || ctx.signal.aborted) {
        pendingVideos++;
        const ev = embedVideos.find((x) => s(x.id) === id);
        if (ev) videos.push({ id, desc: s(ev.desc), at: null, views: n(ev.playCount), cover: s(ev.coverUrl) || undefined, hashtags: [], mentions: [], labels: [], source: "embed" });
        return;
      }
      const live = await ttVideoPage(handle, id, ctx.signal);
      if (live.item) {
        const v = ttItemToVideo(live.item, "live");
        if (v) {
          if (archived.has(id)) v.snapshot = `https://web.archive.org/web/${archived.get(id)!.ts}/${archived.get(id)!.original}`;
          videos.push(v);
          return;
        }
      }
      const snap = archived.get(id);
      if (snap) {
        try {
          const r = await archiveHttp(`https://web.archive.org/web/${snap.ts}id_/${snap.original}`, { timeout: 18000, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(Math.max(2000, deadline - 12_000 - Date.now()))]), maxBytes: 3_000_000, retries: 1 });
          if (r.ok) {
            const sc = ttUniversal(r.text);
            const item = o(o(o(sc?.["webapp.video-detail"]).itemInfo).itemStruct);
            const it = Object.keys(item).length ? item : ttSigiItem(r.text, id);
            const v = it && Object.keys(it).length ? ttItemToVideo(it, "archive") : null;
            const og = r.text.match(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/i)?.[1];
            const vv = v ?? (og ? { id, desc: og, at: null, hashtags: [], mentions: [], labels: [], source: "archive" as const } : null);
            if (vv) {
              vv.deleted = live.status === 404 || live.code === 10204 || live.code === 10216 || (live.status === 200 && !live.item);
              vv.snapshot = `https://web.archive.org/web/${snap.ts}/${snap.original}`;
              if (vv.cover) vv.cover = wbMedia(snap.ts, vv.cover);
              if (!vv.at) vv.at = new Date(Number(BigInt(id) >> BigInt(32)) * 1000).toISOString();
              videos.push(vv);
              return;
            }
          }
        } catch (e) {
          if (errors.length < 8) errors.push(`أرشيف ${id}: ${e instanceof Error ? e.message : "فشل"}`);
        }
      }
      const ev = embedVideos.find((x) => s(x.id) === id);
      if (ev) videos.push({ id, desc: s(ev.desc), at: new Date(Number(BigInt(id) >> BigInt(32)) * 1000).toISOString(), views: n(ev.playCount), cover: s(ev.coverUrl) || undefined, hashtags: [], mentions: [], labels: [], source: "embed" });
    });
    videos.sort((p, q) => (q.at ?? "").localeCompare(p.at ?? ""));

    // 3) التعليقات على أكثر الفيديوهات تعليقاً
    const commentTargets = [...videos].filter((v) => !v.deleted && (v.comments ?? 1) > 0).sort((p, q) => (q.comments ?? 0) - (p.comments ?? 0)).slice(0, deep ? 8 : 5);
    const commentsAll: J[] = [];
    if (Date.now() < deadline - 10_000)
      await pool(commentTargets, 3, async (v) => {
        if (Date.now() > deadline - 4000) return;
        const c = await ttComments(v.id, AbortSignal.any([ctx.signal, AbortSignal.timeout(Math.max(1500, deadline - 2000 - Date.now()))]));
        for (const x of c.comments) {
          const u = o(x.user);
          commentsAll.push({
            video: v.id,
            by: s(u.unique_id),
            by_name: s(u.nickname, 120),
            by_region: s(u.region) || undefined,
            text: s(x.text, 1000),
            at: iso(x.create_time),
            likes: n(x.digg_count),
            replies: n(x.reply_comment_total),
            lang: s(x.comment_language) || undefined,
            author_liked: x.is_author_digged === true,
            author_reply: a(x.reply_comment).find((r) => s(o(r.user).unique_id).toLowerCase() === handle.toLowerCase())?.text,
          });
        }
      });

    // 4) التجميع والتحليل
    const followers = n(stats.followerCount) ?? n(embedUser.followerCount);
    const measured = videos.filter((v) => v.views && v.views > 0 && v.likes != null);
    const er = (v: TtVideo) => ((v.likes ?? 0) + (v.comments ?? 0) + (v.shares ?? 0) + (v.saves ?? 0)) / Math.max(1, v.views ?? 1);
    const sumViews = measured.reduce((p, v) => p + (v.views ?? 0), 0);
    const sumInter = measured.reduce((p, v) => p + (v.likes ?? 0) + (v.comments ?? 0) + (v.shares ?? 0) + (v.saves ?? 0), 0);
    const engagement = measured.length
      ? {
          videos_measured: measured.length,
          total_views: sumViews,
          avg_views: Math.round(sumViews / measured.length),
          median_views: median(measured.map((v) => v.views ?? 0)),
          avg_likes: Math.round(measured.reduce((p, v) => p + (v.likes ?? 0), 0) / measured.length),
          avg_comments: +(measured.reduce((p, v) => p + (v.comments ?? 0), 0) / measured.length).toFixed(2),
          avg_shares: +(measured.reduce((p, v) => p + (v.shares ?? 0), 0) / measured.length).toFixed(2),
          engagement_rate_by_views: pct(sumInter / Math.max(1, sumViews)),
          median_engagement_rate: pct(median(measured.map((v) => Math.round(er(v) * 1e6)))! / 1e6),
          engagement_rate_by_followers: followers ? pct(sumInter / measured.length / followers) : undefined,
          views_to_followers: followers ? +(sumViews / measured.length / followers).toFixed(2) : undefined,
          likes_per_video_from_profile: n(stats.heartCount) && n(stats.videoCount) ? Math.round(n(stats.heartCount)! / Math.max(1, n(stats.videoCount)!)) : undefined,
          top_video: [...measured].sort((p, q) => (q.views ?? 0) - (p.views ?? 0))[0]?.id,
          best_engagement_video: [...measured].sort((p, q) => er(q) - er(p))[0]?.id,
        }
      : null;
    const countries = countBy(videos, (v) => v.country);
    const pois = countBy(videos, (v) => (v.poi ? [v.poi.name, v.poi.city, v.poi.country].filter(Boolean).join("، ") : null));
    const tags = countBy(videos.flatMap((v) => v.hashtags.map((x) => x.toLowerCase())), (x) => x);
    const ments = countBy(videos.flatMap((v) => v.mentions.map((x) => x.toLowerCase())), (x) => x);
    const labels = countBy(videos.flatMap((v) => v.labels), (x) => x);
    const langs = countBy(videos, (v) => v.lang);
    const musicAuthors = countBy(videos.filter((v) => v.music && !v.music.original), (v) => v.music?.author);
    const commenters = countBy(commentsAll, (c) => s(c.by).toLowerCase()).filter(([u]) => u && u !== handle.toLowerCase());
    const commenterRegions = countBy(commentsAll, (c) => s(c.by_region));
    const act = activityProfile(videos.map((v) => v.at));
    const deletedVids = videos.filter((v) => v.deleted);

    const created = iso(user.createTime);
    if (!videos.length && (n(stats.videoCount) === 0 || n(stats.videoCount) == null) && (n(stats.heartCount) ?? 0) > 0 && !archived.size && errors.some((e) => e.startsWith("CDX") && /مشغول|timeout|مهلة|HTTP 5/i.test(e)))
      return fail("أرشيف Wayback مشغول مؤقتاً — الفيديوهات محذوفة من الحساب ولا مصدر لها إلا الأرشيف (يُعاد تلقائياً)");
    const insights: string[] = [];
    if (countries.length) {
      const [cc, cn] = countries[0];
      insights.push(`دولة النشر الفعلية (locationCreated): ${countryAr(cc)} (${cc}) في ${cn} من ${videos.filter((v) => v.country).length} فيديو${countries.length > 1 ? ` — وأيضاً: ${countries.slice(1, 4).map(([c, k]) => `${countryAr(c)} (${k})`).join("، ")}` : ""}. هذا الحقل يحدده TikTok من شبكة/جهاز النشر ولا يكتبه المستخدم.`);
    }
    if (pois.length) insights.push(`مواقع موسومة (POI): ${pois.slice(0, 5).map(([p, c]) => `${p} (${c})`).join("، ")}.`);
    if (engagement) insights.push(`معدل التفاعل على المشاهدات ${engagement.engagement_rate_by_views}%${engagement.engagement_rate_by_followers != null ? `، وعلى المتابعين ${engagement.engagement_rate_by_followers}%` : ""} — متوسط المشاهدات ${engagement.avg_views.toLocaleString("en")} (الوسيط ${engagement.median_views?.toLocaleString("en")}).`);
    if (created) insights.push(`تاريخ إنشاء الحساب: ${created.slice(0, 10)}${n(user.nickNameModifyTime) ? ` — آخر تغيير للاسم الظاهر ${iso(user.nickNameModifyTime)?.slice(0, 10)}` : ""}${n(user.uniqueIdModifyTime) ? ` — آخر تغيير للمعرّف ${iso(user.uniqueIdModifyTime)?.slice(0, 10)}` : " — المعرّف لم يتغيّر قط"}.`);
    if (act?.timezone_estimate) insights.push(`المنطقة الزمنية المرجّحة من أوقات النشر: ${act.timezone_estimate}.`);
    if (deletedVids.length) insights.push(`${deletedVids.length} فيديو محذوف الآن ومُستعاد من أرشيف Wayback.`);
    // إعجابات بلا فيديوهات = حذف/إخفاء كل المحتوى (الإعجابات المتراكمة تبقى في العدّاد)
    const hearts = n(stats.heartCount) ?? 0;
    const vcount = n(stats.videoCount);
    if (vcount === 0 && hearts > 0)
      insights.push(`⚠️ الحساب يعرض 0 فيديو لكن مجموع إعجاباته ${hearts.toLocaleString("en")} — أي أن فيديوهات نُشرت ثم حُذفت أو أُخفيت (خاصة). المحتوى القديم يُستعاد من الأرشيف فقط.`);
    else if (vcount != null && videos.length && vcount > 0 && hearts > 0 && hearts / vcount > 20 * Math.max(1, ...videos.map((v) => v.likes ?? 0)))
      insights.push(`متوسط الإعجابات لكل فيديو في العدّاد (${Math.round(hearts / vcount).toLocaleString("en")}) أعلى بكثير من الفيديوهات الظاهرة — مؤشر على حذف فيديوهات ناجحة سابقاً.`);
    if (archived.size) insights.push(`${archived.size} رابط فيديو مؤرشف في Wayback.`);
    if (labels.length) insights.push(`تصنيف المحتوى لدى TikTok: ${labels.slice(0, 5).map(([l, c]) => `${l} (${c})`).join("، ")}.`);
    if (commenters.length) insights.push(`أكثر المعلّقين: ${commenters.slice(0, 5).map(([u, c]) => `@${u} (${c})`).join("، ")}.`);
    if (commenterRegions.length) insights.push(`مناطق المعلّقين: ${commenterRegions.slice(0, 5).map(([r, c]) => `${countryAr(r)} (${c})`).join("، ")}.`);

    // 5) المرشّحون — الفيديوهات كيانات تتفرّع، والمعلّقون/المشار إليهم بثقة تعبر العتبة (لم يكونوا يعبرونها إطلاقاً)
    const cands: Candidate[] = [];
    // كل فيديو (حي/مؤرشف) كيان url قابل للقراءة والتعمين — هذا هو تفرّع «النتائج» المطلوب
    for (const v of videos.filter((x) => !x.deleted).slice(0, 12))
      cands.push({
        type: "url",
        value: `https://www.tiktok.com/@${handle}/video/${v.id}`,
        label: `فيديو TikTok — ${v.desc.slice(0, 60) || v.id}`,
        relation: `فيديو ${v.at ? `(${v.at.slice(0, 10)}) ` : ""}${v.views != null ? `${v.views.toLocaleString("en")} مشاهدة` : ""}`.trim(),
        confidence: 66,
        origin: "self",
        data: { kind: "tiktok_video", video_id: v.id, desc: v.desc.slice(0, 300), at: v.at, views: v.views, likes: v.likes, comments: v.comments, snapshot: v.snapshot, source: v.source },
      });
    const vc = videos.filter((v) => v.country).length;
    for (const [cc, cnt] of countries.slice(0, 3)) {
      const share = cnt / Math.max(1, vc);
      cands.push({ type: "location", value: countryAr(cc), label: `${countryAr(cc)} (${cc})`, relation: `دولة نشر فيديوهات TikTok (locationCreated) — ${cnt}/${vc}`, confidence: Math.round(56 + share * 26), origin: "self", data: { country_code: cc, videos: cnt, share: pct(share) } });
    }
    for (const v of videos.filter((x) => x.poi).slice(0, 8))
      cands.push({ type: "location", value: safeStr([v.poi!.name, v.poi!.city, v.poi!.country].filter(Boolean).join("، "), 120), relation: "موقع موسوم في فيديو TikTok (POI)", confidence: 70, origin: "self", data: { poi: v.poi, video: v.id } });
    for (const v of videos) if (v.desc) cands.push(...textCandidates(v.desc, 62, "self", "وصف فيديو TikTok"));
    for (const [m, c] of ments.slice(0, 12)) cands.push({ type: "tiktok_account", value: m, relation: `مُشار إليه في ${c} فيديو`, confidence: Math.min(68, 50 + c * 4), origin: "engage", terminal: true });
    for (const [u, c] of commenters.filter(([, c]) => c >= 2).slice(0, 10)) cands.push({ type: "tiktok_account", value: u, relation: `معلّق متكرر (${c} تعليق)`, confidence: Math.min(72, 50 + c * 4), origin: "engage", terminal: true });
    for (const v of deletedVids.slice(0, 8)) if (v.snapshot) cands.push({ type: "url", value: v.snapshot, label: "فيديو TikTok محذوف (مستعاد)", relation: "فيديو محذوف محفوظ في الأرشيف", confidence: 62, origin: "archive", terminal: true, data: { video_id: v.id, desc: v.desc.slice(0, 300) } });

    return ok(
      {
        handle,
        insights,
        account_signals: {
          user_id: s(user.id ?? embedUser.id) || undefined,
          sec_uid: s(user.secUid) || undefined,
          created_at: created ?? undefined,
          language: s(user.language) || undefined,
          region: s(user.region) || undefined,
          nickname_changed_at: iso(user.nickNameModifyTime) ?? undefined,
          handle_changed_at: iso(user.uniqueIdModifyTime) ?? undefined,
          handle_never_changed: user.uniqueIdModifyTime === 0 ? true : undefined,
          verified: typeof user.verified === "boolean" ? user.verified : undefined,
          private: typeof user.privateAccount === "boolean" ? user.privateAccount : undefined,
          organization: user.isOrganization ? true : undefined,
          seller: user.ttSeller ? true : undefined,
          friends: n(stats.friendCount),
          following_list: user.followingVisibility === 1 ? "علنية" : user.followingVisibility === 2 ? "مخفية" : undefined,
        },
        profile: {
          name: s(user.nickname, 200) || undefined,
          bio: s(user.signature ?? embedUser.signature, 1200) || undefined,
          followers,
          following: n(stats.followingCount) ?? n(embedUser.followingCount),
          likes: n(stats.heartCount) ?? n(embedUser.heartCount),
          videos: n(stats.videoCount),
          avatar: s(user.avatarLarger ?? embedUser.avatarThumbUrl) || undefined,
          bio_link: s(o(user.bioLink).link) || undefined,
        },
        engagement,
        locations: countries.map(([code, count]) => ({ code, country: countryAr(code), count })),
        pois: pois.map(([place, count]) => ({ place, count })),
        videos: videos.map((v) => ({
          id: v.id,
          text: v.desc,
          at: v.at,
          views: v.views,
          likes: v.likes,
          comments: v.comments,
          shares: v.shares,
          saves: v.saves,
          engagement_rate: v.views && v.likes != null ? pct(er(v)) : undefined,
          cover: v.cover,
          url: `https://www.tiktok.com/@${handle}/video/${v.id}`,
          location: [v.poi?.name, v.country ? `${countryAr(v.country)} (${v.country})` : ""].filter(Boolean).join(" — ") || undefined,
          hashtags: v.hashtags,
          keywords: [...v.labels, v.music ? `🎵 ${v.music.original ? "صوت أصلي" : `${v.music.title ?? ""} — ${v.music.author ?? ""}`}` : "", v.lang ? `لغة: ${v.lang}` : "", v.aigc ? "AIGC" : "", v.duration ? `${v.duration}ث` : ""].filter(Boolean),
          snapshot: v.snapshot,
          source: v.deleted ? "🗑 محذوف — من الأرشيف" : v.source === "archive" ? "📦 أرشيف" : v.source === "embed" ? "embed" : "✅ حي",
        })),
        comments: commentsAll.slice(0, 120),
        commenters: commenters.slice(0, 25).map(([handle, count]) => ({ handle, count })),
        commenter_regions: commenterRegions.map(([code, count]) => ({ code, country: countryAr(code), count })),
        activity: act,
        hashtags: tags.slice(0, 30).map(([tag, count]) => ({ tag, count })),
        mentioned_accounts: ments.slice(0, 20).map(([handle, count]) => ({ handle, count })),
        content_labels: labels.map(([label, count]) => ({ label, count })),
        languages: langs.map(([lang, count]) => ({ lang, count })),
        music_used: musicAuthors.slice(0, 10).map(([author, count]) => ({ author, count })),
        archived_videos: archived.size,
        deleted_videos: deletedVids.length,
        pending_videos: pendingVideos,
        errors,
      },
      dedupeCandidates(cands).slice(0, 50),
      { engine: "tiktok-deep" },
    );
  },
};

export const SM_DEEP_MODULES: ModuleDef[] = [xArchiveTweets, tiktokDeep];
