// نواة استخراج المحتوى الاحترافية — بديل TypeScript لأدوات الكتالوج داخل بيئة serverless:
//  • قارئ المحتوى الرئيسي (خوارزمية Readability: تسجيل الفقرات وكثافة الروابط)
//  • socid-extractor (#71): تفكيك حالات التطبيقات المضمّنة (__NEXT_DATA__ / _sharedData / SIGI_STATE / ytInitialData …)
//  • gallery-dl (#70): جرد الوسائط (صور/فيديو/صوت/تضمينات/مستندات) مع النص البديل والأبعاد
//  • Instaloader (#67) / ماسحات t.me/s (#65): منشورات المنصات من صفحاتها الحية أو المؤرشفة
//  • ExifTool (#75): بيانات المستندات الوصفية (PDF / Office OOXML / ODF) — المؤلف والأداة والتواريخ
//  • waybackpack (#53): فروقات النص بين اللقطات سطراً بسطر
import * as cheerio from "cheerio";
import { strFromU8, unzipSync, unzlibSync } from "fflate";

type $Api = cheerio.CheerioAPI;

export interface MediaItem {
  kind: "image" | "video" | "audio";
  src: string;
  alt?: string;
  poster?: string;
  width?: number;
  height?: number;
}
export interface EmbedItem {
  kind: string;
  src: string;
  id?: string;
  lat?: number;
  lon?: number;
}
export interface DocItem {
  url: string;
  ext: string;
  label?: string;
}
export interface PostItem {
  id?: string;
  url?: string;
  text: string;
  title?: string;
  at?: string | null;
  author?: string;
  media?: string[];
  video?: string;
  likes?: number;
  comments?: number;
  views?: number;
  shares?: number;
  location?: string;
  hashtags?: string[];
  source: string;
}
export interface PlatformProfile {
  platform: string;
  username?: string;
  name?: string;
  bio?: string;
  external_url?: string;
  followers?: number;
  following?: number;
  posts?: number;
  avatar?: string;
  id?: string;
  verified?: boolean;
  private?: boolean;
}
export interface ContentInfo {
  url: string;
  title: string;
  description: string;
  site_name: string;
  canonical: string;
  lang: string;
  byline: string;
  published: string | null;
  modified: string | null;
  main_text: string;
  word_count: number;
  headings: string[];
  posts: PostItem[];
  profile: PlatformProfile | null;
  media: MediaItem[];
  embeds: EmbedItem[];
  documents: DocItem[];
  feeds: string[];
  trackers: { kind: string; id: string }[];
  verifications: { kind: string; id: string }[];
  generator: string;
  geo: { lat: number; lon: number; source: string }[];
  hashtags: string[];
  mentions: string[];
  state_sources: string[];
  /** صفحة هيكلية تُبنى بالجافاسكربت (نص قليل جداً) — تحتاج عارضاً */
  thin: boolean;
}

/* ------------------------------------------------------------------ أدوات عامة ------------------------------------------------------------------ */

const num = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return undefined;
};
const str = (v: unknown, max = 4000): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const strKeep = (v: unknown, max = 4000): string => (typeof v === "string" ? v.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");

export function toIso(v: unknown): string | null {
  if (v == null || v === "") return null;
  let d: Date;
  if (typeof v === "number" || (typeof v === "string" && /^\d{9,13}$/.test(v))) {
    const n = Number(v);
    d = new Date(n < 1e11 ? n * 1000 : n);
  } else if (typeof v === "string") {
    const pdf = v.match(/^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/);
    if (pdf) d = new Date(Date.UTC(+pdf[1], +(pdf[2] ?? 1) - 1, +(pdf[3] ?? 1), +(pdf[4] ?? 0), +(pdf[5] ?? 0), +(pdf[6] ?? 0)));
    else d = new Date(v);
  } else return null;
  const t = d.getTime();
  if (Number.isNaN(t) || t < 631152000000 /* 1990 */ || t > Date.now() + 86400000 * 2) return null;
  return d.toISOString();
}

/** استخراج كائن JSON متوازن الأقواس يبدأ بعد علامة نصية (window.X = {...}) */
export function jsonAfter(html: string, marker: string | RegExp): unknown {
  let idx: number;
  if (typeof marker === "string") idx = html.indexOf(marker);
  else {
    const m = marker.exec(html);
    idx = m ? m.index + m[0].length - 1 : -1;
    if (m && !/[{[]\s*$/.test(m[0])) idx = m.index + m[0].length;
  }
  if (idx < 0) return null;
  let i = typeof marker === "string" ? idx + marker.length : idx;
  while (i < html.length && html[i] !== "{" && html[i] !== "[") {
    if (i - idx > 40) return null;
    i++;
  }
  const open = html[i];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  let q = "";
  for (let j = i; j < html.length && j - i < 6_000_000; j++) {
    const c = html[j];
    if (inStr) {
      if (c === "\\") j++;
      else if (c === q) inStr = false;
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = true;
      q = c;
    } else if (c === open || c === (open === "{" ? "[" : "{")) depth++;
    else if (c === close || c === (close === "}" ? "]" : "}")) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(i, j + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function scriptJson($: $Api, sel: string): unknown {
  const raw = $(sel).first().contents().text();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** البحث العميق عن كل القيم تحت مفتاح معيّن */
function findKey(o: unknown, key: string, out: unknown[] = [], depth = 0, cap = 400): unknown[] {
  if (!o || typeof o !== "object" || depth > 14 || out.length >= cap) return out;
  if (Array.isArray(o)) {
    for (const x of o) findKey(x, key, out, depth + 1, cap);
    return out;
  }
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (k === key) out.push(v);
    if (v && typeof v === "object") findKey(v, key, out, depth + 1, cap);
  }
  return out;
}

const ICON_RE = /sprite|logo|icon|favicon|pixel|tracking|badge|emoji|twemoji|spacer|blank\.gif|1x1|placeholder|avatar-default|loading|spinner|\/ads?\//i;
const DOC_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|csv|txt|epub|key|pages|zip|rar|7z)(?:[?#]|$)/i;
const NEG_RE = /comment|meta|footer|footnote|foot|nav|menu|sidebar|share|social|related|promo|advert|sponsor|cookie|banner|popup|modal|subscribe|newsletter|breadcrumb|pagination|widget|outbrain|taboola|disqus/i;
const POS_RE = /article|body|content|entry|hentry|main|page|post|text|blog|story|caption|bio|description/i;

/* ------------------------------------------------------------------ Readability ------------------------------------------------------------------ */

function mainText($: $Api): { text: string; headings: string[] } {
  const headings: string[] = [];
  $("h1, h2, h3").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (t && t.length < 160 && headings.length < 25 && !headings.includes(t)) headings.push(t);
  });
  const scores = new Map<unknown, { el: unknown; score: number }>();
  const classWeight = (el: unknown) => {
    const c = `${$(el as never).attr("class") ?? ""} ${$(el as never).attr("id") ?? ""}`;
    let w = 0;
    if (NEG_RE.test(c)) w -= 25;
    if (POS_RE.test(c)) w += 25;
    return w;
  };
  const tagBase: Record<string, number> = { article: 10, main: 8, section: 3, div: 5, td: 3, blockquote: 3, pre: 3, form: -3, ul: -3, ol: -3, li: -3, header: -5, h1: -5, h2: -5, aside: -10 };
  $("p, pre, td, blockquote, div > br + br").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (t.length < 25) return;
    const s = 1 + (t.split(/[,،]/).length - 1) + Math.min(3, Math.floor(t.length / 100));
    const parent = $(el).parent().get(0);
    const grand = $(el).parent().parent().get(0);
    for (const [node, mult] of [
      [parent, 1],
      [grand, 0.5],
    ] as const) {
      if (!node) continue;
      if (!scores.has(node)) {
        const tag = ((node as { tagName?: string }).tagName ?? "div").toLowerCase();
        scores.set(node, { el: node, score: (tagBase[tag] ?? 0) + classWeight(node) });
      }
      scores.get(node)!.score += s * mult;
    }
  });
  let best: { el: unknown; score: number } | null = null;
  for (const c of scores.values()) {
    const txt = $(c.el as never).text().length || 1;
    let linkLen = 0;
    $(c.el as never)
      .find("a")
      .each((_, a) => {
        linkLen += $(a).text().length;
      });
    const adj = c.score * (1 - Math.min(1, linkLen / txt));
    if (!best || adj > best.score) best = { el: c.el, score: adj };
  }
  const collect = (root: unknown) => {
    const parts: string[] = [];
    $(root as never)
      .find("h2, h3, h4, p, li, blockquote, pre, figcaption")
      .each((_, el) => {
        const t = $(el).text().replace(/\s+/g, " ").trim();
        if (t.length >= 2 && !parts.includes(t)) parts.push(t);
      });
    return parts.join("\n");
  };
  let text = best ? collect(best.el) : "";
  if (text.length < 200) {
    const alt = $("article, main, [itemprop='articleBody'], [role='main'], .post-content, .entry-content").first();
    const t2 = alt.length ? collect(alt.get(0)) || alt.text().replace(/\s+/g, " ").trim() : "";
    if (t2.length > text.length) text = t2;
  }
  if (text.length < 120) text = $("body").text().replace(/\s+/g, " ").trim();
  return { text: text.slice(0, 12000), headings };
}

/* ------------------------------------------------------------------ منشورات المنصات (حيّة أو مؤرشفة) ------------------------------------------------------------------ */

/** معرّف وسائط إنستغرام (shortcode) ← تاريخ النشر: أول 41 بت = ملي ثانية منذ 2011-08-24 */
export function igShortcodeDate(sc: string): string | null {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const code = sc.slice(0, 11);
  if (!/^[A-Za-z0-9_-]{8,11}$/.test(code)) return null;
  let id = BigInt(0);
  for (const ch of code) {
    const i = A.indexOf(ch);
    if (i < 0) return null;
    id = id * BigInt(64) + BigInt(i);
  }
  return toIso(Number(id >> BigInt(23)) + 1314220021721);
}
export function igMediaIdDate(id: string): string | null {
  if (!/^\d{15,22}/.test(id)) return null;
  return toIso(Number(BigInt(id.split("_")[0]) >> BigInt(23)) + 1314220021721);
}
/** معرّفات Snowflake (تويتر/X وتيك توك): التاريخ مضمّن في البتات العليا */
export function snowflakeDate(id: string, platform: "x" | "tiktok"): string | null {
  if (!/^\d{15,20}$/.test(id)) return null;
  const b = BigInt(id);
  return platform === "x" ? toIso(Number(b >> BigInt(22)) + 1288834974657) : toIso(Number(b >> BigInt(32)) * 1000);
}

function igEdgeToPost(n: Record<string, unknown>): PostItem | null {
  const sc = str(n.shortcode ?? n.code, 40);
  const cap = (n.edge_media_to_caption as { edges?: { node?: { text?: string } }[] } | undefined)?.edges?.[0]?.node?.text ?? (n.caption as { text?: string } | undefined)?.text ?? "";
  const at = toIso(n.taken_at_timestamp ?? n.taken_at) ?? (sc ? igShortcodeDate(sc) : null);
  if (!sc && !cap) return null;
  return {
    id: sc || undefined,
    url: sc ? `https://www.instagram.com/p/${sc}/` : undefined,
    text: strKeep(cap, 2200),
    at,
    media: [str(n.display_url ?? n.thumbnail_src, 1200)].filter(Boolean),
    video: str(n.video_url, 1200) || undefined,
    likes: num((n.edge_liked_by as { count?: number })?.count ?? (n.edge_media_preview_like as { count?: number })?.count ?? n.like_count),
    comments: num((n.edge_media_to_comment as { count?: number })?.count ?? n.comment_count),
    views: num(n.video_view_count ?? n.play_count),
    location: str((n.location as { name?: string } | null)?.name, 120) || undefined,
    source: "instagram",
  };
}

export function platformState(html: string, $: $Api, url: string): { posts: PostItem[]; profile: PlatformProfile | null; sources: string[] } {
  const posts: PostItem[] = [];
  const sources: string[] = [];
  let profile: PlatformProfile | null = null;
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();

  // ---- Instagram (_sharedData / additionalDataLoaded) — اللقطات المؤرشفة قبل 2020 تحوي المنشورات كاملة
  if (/instagram\.com$/.test(host) || html.includes("_sharedData")) {
    const sd = jsonAfter(html, "window._sharedData =") as Record<string, unknown> | null;
    const add = jsonAfter(html, /window\.__additionalDataLoaded\([^,]+,\s*/) as Record<string, unknown> | null;
    for (const root of [sd, add]) {
      if (!root) continue;
      const users = findKey(root, "user", [], 0, 20).filter((u) => u && typeof u === "object" && "edge_owner_to_timeline_media" in (u as object)) as Record<string, unknown>[];
      for (const u of users.slice(0, 1)) {
        sources.push("instagram:_sharedData");
        profile = {
          platform: "instagram",
          username: str(u.username, 60),
          name: str(u.full_name, 120),
          bio: strKeep(u.biography, 600),
          external_url: str(u.external_url, 300) || undefined,
          followers: num((u.edge_followed_by as { count?: number })?.count),
          following: num((u.edge_follow as { count?: number })?.count),
          posts: num((u.edge_owner_to_timeline_media as { count?: number })?.count),
          avatar: str(u.profile_pic_url_hd ?? u.profile_pic_url, 1200) || undefined,
          id: str(u.id, 30) || undefined,
          verified: Boolean(u.is_verified),
          private: Boolean(u.is_private),
        };
        const edges = ((u.edge_owner_to_timeline_media as { edges?: { node?: Record<string, unknown> }[] })?.edges ?? []).map((e) => e.node).filter(Boolean) as Record<string, unknown>[];
        for (const n of edges) {
          const p = igEdgeToPost(n);
          if (p) posts.push(p);
        }
      }
      for (const m of findKey(root, "shortcode_media", [], 0, 3) as Record<string, unknown>[]) {
        const p = m && igEdgeToPost(m);
        if (p) {
          p.author = str((m.owner as { username?: string })?.username, 60) || undefined;
          posts.push(p);
          sources.push("instagram:shortcode_media");
        }
      }
    }
  }

  // ---- TikTok (SIGI_STATE / __UNIVERSAL_DATA_FOR_REHYDRATION__)
  if (/tiktok\.com$/.test(host)) {
    const sigi = scriptJson($, "script#SIGI_STATE") ?? (jsonAfter(html, "window['SIGI_STATE']=") as unknown);
    const uni = scriptJson($, "script#__UNIVERSAL_DATA_FOR_REHYDRATION__") as { __DEFAULT_SCOPE__?: Record<string, unknown> } | null;
    const items: Record<string, unknown>[] = [];
    if (sigi && typeof sigi === "object") {
      sources.push("tiktok:SIGI_STATE");
      const im = (sigi as { ItemModule?: Record<string, Record<string, unknown>> }).ItemModule ?? {};
      items.push(...Object.values(im));
      const um = (sigi as { UserModule?: { users?: Record<string, Record<string, unknown>>; stats?: Record<string, Record<string, unknown>> } }).UserModule;
      const u = um?.users ? Object.values(um.users)[0] : null;
      if (u) {
        const st = um?.stats?.[str(u.uniqueId, 60)] ?? {};
        profile = { platform: "tiktok", username: str(u.uniqueId, 60), name: str(u.nickname, 120), bio: strKeep(u.signature, 600), followers: num(st.followerCount), following: num(st.followingCount), posts: num(st.videoCount), avatar: str(u.avatarLarger ?? u.avatarMedium, 1200) || undefined, id: str(u.id, 30) || undefined, verified: Boolean(u.verified), private: Boolean(u.privateAccount) };
      }
    }
    const scope = uni?.__DEFAULT_SCOPE__;
    if (scope) {
      sources.push("tiktok:UNIVERSAL_DATA");
      const vd = (scope["webapp.video-detail"] as { itemInfo?: { itemStruct?: Record<string, unknown> } } | undefined)?.itemInfo?.itemStruct;
      if (vd) items.push(vd);
      const ud = (scope["webapp.user-detail"] as { userInfo?: { user?: Record<string, unknown>; stats?: Record<string, unknown> }; itemList?: Record<string, unknown>[] } | undefined);
      if (ud?.userInfo?.user && !profile) {
        const u = ud.userInfo.user;
        const st = ud.userInfo.stats ?? {};
        profile = { platform: "tiktok", username: str(u.uniqueId, 60), name: str(u.nickname, 120), bio: strKeep(u.signature, 600), followers: num(st.followerCount), following: num(st.followingCount), posts: num(st.videoCount), avatar: str(u.avatarLarger, 1200) || undefined, id: str(u.id, 30) || undefined, verified: Boolean(u.verified), private: Boolean(u.privateAccount) };
      }
      if (Array.isArray(ud?.itemList)) items.push(...ud.itemList);
    }
    for (const it of items) {
      const id = str(it.id, 30);
      const author = typeof it.author === "string" ? it.author : str((it.author as { uniqueId?: string })?.uniqueId, 60);
      const stats = (it.stats ?? {}) as Record<string, unknown>;
      const video = (it.video ?? {}) as Record<string, unknown>;
      posts.push({
        id,
        url: id ? `https://www.tiktok.com/@${author || "_"}/video/${id}` : undefined,
        text: strKeep(it.desc, 2200),
        at: toIso(it.createTime) ?? (id ? snowflakeDate(id, "tiktok") : null),
        author: author || undefined,
        media: [str(video.cover ?? video.originCover, 1200)].filter(Boolean),
        likes: num(stats.diggCount),
        comments: num(stats.commentCount),
        views: num(stats.playCount),
        shares: num(stats.shareCount),
        hashtags: ((it.challenges ?? it.textExtra ?? []) as { title?: string; hashtagName?: string }[]).map((c) => c.title ?? c.hashtagName ?? "").filter(Boolean).slice(0, 12),
        location: str((it.poi as { name?: string } | undefined)?.name, 120) || undefined,
        source: "tiktok",
      });
    }
  }

  // ---- X/Twitter: HTML القديم في اللقطات المؤرشفة (قبل 2020) + واجهات nitter
  if (/(^|\.)twitter\.com$|(^|\.)x\.com$|nitter/.test(host)) {
    $(".tweet[data-tweet-id], li.js-stream-item [data-tweet-id]").each((_, el) => {
      const e = $(el);
      const id = e.attr("data-tweet-id") ?? "";
      const text = e.find(".js-tweet-text, .tweet-text").first().text().trim();
      if (!text && !id) return;
      const t = e.find("._timestamp[data-time], .js-short-timestamp[data-time]").first().attr("data-time");
      posts.push({
        id,
        url: e.attr("data-permalink-path") ? `https://twitter.com${e.attr("data-permalink-path")}` : undefined,
        text: strKeep(text, 1200),
        at: toIso(t) ?? snowflakeDate(id, "x"),
        author: e.attr("data-screen-name") ?? undefined,
        media: e
          .find(".AdaptiveMedia img, [data-image-url]")
          .map((__, m) => $(m).attr("data-image-url") ?? $(m).attr("src") ?? "")
          .get()
          .filter(Boolean)
          .slice(0, 4),
        likes: num(e.find(".ProfileTweet-action--favorite [data-tweet-stat-count]").attr("data-tweet-stat-count")),
        comments: num(e.find(".ProfileTweet-action--reply [data-tweet-stat-count]").attr("data-tweet-stat-count")),
        shares: num(e.find(".ProfileTweet-action--retweet [data-tweet-stat-count]").attr("data-tweet-stat-count")),
        source: "x",
      });
    });
    $(".timeline-item").each((_, el) => {
      const e = $(el);
      const href = e.find("a.tweet-link").attr("href") ?? "";
      const id = href.match(/status\/(\d+)/)?.[1] ?? "";
      const text = e.find(".tweet-content").text().trim();
      if (!text) return;
      posts.push({ id, url: id ? `https://x.com${href.replace(/#.*$/, "")}` : undefined, text: strKeep(text, 1200), at: toIso(e.find(".tweet-date a").attr("title")) ?? snowflakeDate(id, "x"), source: "x" });
    });
    if (posts.length) sources.push("x:html");
    const desc = $(".ProfileHeaderCard-bio").text().trim();
    if (desc) profile = { platform: "x", username: $(".ProfileHeaderCard-screennameLink .u-linkComplex-target").first().text().trim() || undefined, name: $(".ProfileHeaderCard-nameLink").first().text().trim() || undefined, bio: strKeep(desc, 600), avatar: $(".ProfileAvatar-image").attr("src") || undefined };
  }

  // ---- Telegram (t.me/s/)
  $(".tgme_widget_message[data-post]").each((_, el) => {
    const e = $(el);
    const id = e.attr("data-post") ?? "";
    const own = e.find(".tgme_widget_message_bubble > .tgme_widget_message_text, .tgme_widget_message_bubble > .media_supported_cont > .tgme_widget_message_text");
    const text = (own.length ? own.first() : e.find(".tgme_widget_message_text").last()).text().trim();
    const photo = (e.find(".tgme_widget_message_photo_wrap").attr("style") ?? "").match(/url\('([^']+)'\)/)?.[1];
    posts.push({ id, url: `https://t.me/${id}`, text: strKeep(text, 1500), at: toIso(e.find("time[datetime]").attr("datetime")), views: countText(e.find(".tgme_widget_message_views").text()), media: photo ? [photo] : [], source: "telegram" });
  });
  if ($(".tgme_widget_message[data-post]").length) sources.push("telegram:t.me/s");

  // ---- YouTube (ytInitialData)
  if (/youtube\.com$/.test(host) && html.includes("ytInitialData")) {
    const yt = jsonAfter(html, "var ytInitialData =") ?? jsonAfter(html, 'window["ytInitialData"] =');
    if (yt) {
      sources.push("youtube:ytInitialData");
      const vids = [...findKey(yt, "videoRenderer", [], 0, 60), ...findKey(yt, "gridVideoRenderer", [], 0, 60), ...findKey(yt, "reelItemRenderer", [], 0, 30)] as Record<string, unknown>[];
      const seen = new Set<string>();
      for (const v of vids) {
        const id = str(v.videoId, 20);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const title = str((v.title as { runs?: { text?: string }[]; simpleText?: string })?.runs?.[0]?.text ?? (v.title as { simpleText?: string })?.simpleText ?? (v.headline as { simpleText?: string })?.simpleText, 300);
        posts.push({ id, url: `https://www.youtube.com/watch?v=${id}`, text: title, title, at: null, views: countText(str((v.viewCountText as { simpleText?: string })?.simpleText, 40)), media: [`https://i.ytimg.com/vi/${id}/hqdefault.jpg`], source: "youtube", author: str((v.publishedTimeText as { simpleText?: string })?.simpleText, 40) ? undefined : undefined });
      }
    }
  }

  // ---- Reddit (old + shreddit)
  $(".thing[data-fullname][data-timestamp]").each((_, el) => {
    const e = $(el);
    posts.push({ id: e.attr("data-fullname"), url: e.attr("data-permalink") ? `https://www.reddit.com${e.attr("data-permalink")}` : undefined, title: e.find("a.title").first().text().trim() || undefined, text: strKeep(e.find("a.title").first().text() + " " + e.find(".usertext-body").first().text(), 1500), at: toIso(Number(e.attr("data-timestamp"))), author: e.attr("data-author") ?? undefined, source: "reddit" });
  });
  $("shreddit-post").each((_, el) => {
    const e = $(el);
    posts.push({ id: e.attr("id"), url: e.attr("permalink") ? `https://www.reddit.com${e.attr("permalink")}` : undefined, title: e.attr("post-title"), text: str(e.attr("post-title"), 400), at: toIso(e.attr("created-timestamp")), author: e.attr("author") ?? undefined, comments: num(e.attr("comment-count")), likes: num(e.attr("score")), source: "reddit" });
  });

  // ---- فحص عام لحالات Next.js/Nuxt/Apollo: مصفوفات كائنات تحمل نصاً + تاريخاً (منشورات/تعليقات)
  if (posts.length < 3) {
    const roots: unknown[] = [];
    const nd = scriptJson($, "script#__NEXT_DATA__");
    if (nd) {
      roots.push(nd);
      sources.push("__NEXT_DATA__");
    }
    for (const mk of ["window.__APOLLO_STATE__ =", "window.__INITIAL_STATE__ =", "window.__PRELOADED_STATE__ =", "window.__NUXT__="]) {
      const j = html.includes(mk) ? jsonAfter(html, mk) : null;
      if (j) {
        roots.push(j);
        sources.push(mk.replace(/^window\.|\s*=$/g, ""));
      }
    }
    for (const r of roots) posts.push(...genericPosts(r));
  }

  // إزالة التكرار
  const seen = new Set<string>();
  const uniq = posts.filter((p) => {
    const k = p.id || p.url || p.text.slice(0, 80);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return Boolean(p.text || p.media?.length || p.url);
  });
  return { posts: uniq.slice(0, 80), profile, sources: [...new Set(sources)] };
}

const TEXT_KEYS = ["text", "caption", "description", "body", "content", "message", "desc", "title", "full_text", "selftext"];
const DATE_KEYS = ["createdAt", "created_at", "createTime", "created", "timestamp", "date", "publishedAt", "published_at", "uploadDate", "datePublished", "taken_at", "time", "postedAt"];
function genericPosts(root: unknown): PostItem[] {
  const out: PostItem[] = [];
  const visit = (o: unknown, depth: number) => {
    if (!o || typeof o !== "object" || depth > 12 || out.length > 60) return;
    if (Array.isArray(o)) {
      const objs = o.filter((x) => x && typeof x === "object" && !Array.isArray(x)) as Record<string, unknown>[];
      if (objs.length >= 2) {
        const hits = objs.filter((x) => TEXT_KEYS.some((k) => typeof x[k] === "string" && (x[k] as string).length > 3) && DATE_KEYS.some((k) => x[k] != null && toIso(x[k]) != null));
        if (hits.length >= Math.max(2, objs.length * 0.5)) {
          for (const x of hits.slice(0, 40)) {
            const tk = TEXT_KEYS.find((k) => typeof x[k] === "string" && (x[k] as string).length > 3)!;
            const dk = DATE_KEYS.find((k) => x[k] != null && toIso(x[k]) != null)!;
            out.push({ id: str(x.id ?? x.uuid ?? x.slug, 60) || undefined, url: str(x.url ?? x.permalink ?? x.link, 400) || undefined, text: strKeep(x[tk], 1500), at: toIso(x[dk]), source: "embedded-state" });
          }
          return;
        }
      }
      for (const x of o) visit(x, depth + 1);
      return;
    }
    for (const v of Object.values(o as Record<string, unknown>)) visit(v, depth + 1);
  };
  visit(root, 0);
  return out;
}

export function countText(s: string): number | undefined {
  const m = s.replace(/,/g, "").match(/([\d.]+)\s*([KkMmBb])?/);
  if (!m) return undefined;
  const v = Number(m[1]) * (m[2] ? ({ k: 1e3, m: 1e6, b: 1e9 } as Record<string, number>)[m[2].toLowerCase()] : 1);
  return Number.isFinite(v) ? Math.round(v) : undefined;
}

/* ------------------------------------------------------------------ JSON-LD / Microformats ------------------------------------------------------------------ */

function ldPosts(jsonld: Record<string, unknown>[]): PostItem[] {
  const out: PostItem[] = [];
  const POST_T = /BlogPosting|NewsArticle|Article|SocialMediaPosting|DiscussionForumPosting|VideoObject|ImageObject|Comment|Review|Recipe|Event|Product|Question|Answer/i;
  const walk = (j: unknown, depth: number) => {
    if (!j || typeof j !== "object" || depth > 5) return;
    if (Array.isArray(j)) return j.forEach((x) => walk(x, depth + 1));
    const o = j as Record<string, unknown>;
    const t = String(o["@type"] ?? "");
    if (POST_T.test(t)) {
      const stats = (Array.isArray(o.interactionStatistic) ? o.interactionStatistic : o.interactionStatistic ? [o.interactionStatistic] : []) as Record<string, unknown>[];
      const stat = (re: RegExp) => num(stats.find((s) => re.test(String((s.interactionType as { "@type"?: string })?.["@type"] ?? s.interactionType ?? "")))?.userInteractionCount);
      const img = o.image ?? o.thumbnailUrl ?? o.contentUrl;
      const imgs = (Array.isArray(img) ? img : [img]).map((x) => (typeof x === "string" ? x : str((x as { url?: string })?.url, 1200))).filter(Boolean) as string[];
      const author = o.author ?? o.creator;
      const authorName = Array.isArray(author) ? str((author[0] as { name?: string })?.name, 120) : typeof author === "string" ? author : str((author as { name?: string })?.name, 120);
      out.push({
        id: str(o.identifier ?? o["@id"], 120) || undefined,
        url: str(o.url ?? o.mainEntityOfPage, 500) || undefined,
        title: str(o.headline ?? o.name, 300) || undefined,
        text: strKeep(o.articleBody ?? o.text ?? o.description ?? o.caption ?? o.headline ?? o.name, 3000),
        at: toIso(o.datePublished ?? o.uploadDate ?? o.dateCreated ?? o.startDate),
        author: authorName || undefined,
        media: imgs.slice(0, 4),
        video: str(o.contentUrl ?? o.embedUrl, 800) && /Video/i.test(t) ? str(o.contentUrl ?? o.embedUrl, 800) : undefined,
        likes: stat(/Like/i),
        comments: stat(/Comment/i),
        views: stat(/Watch|View/i),
        shares: stat(/Share/i),
        source: `ld+json:${t}`,
      });
    }
    for (const k of ["@graph", "mainEntity", "hasPart", "itemListElement", "comment", "video", "blogPost", "item"]) if (o[k]) walk(o[k], depth + 1);
  };
  walk(jsonld, 0);
  return out;
}

function hEntries($: $Api, base: string): PostItem[] {
  const out: PostItem[] = [];
  $(".h-entry").each((_, el) => {
    const e = $(el);
    const text = e.find(".e-content, .p-summary").first().text().trim() || e.find(".p-name").first().text().trim();
    if (!text) return;
    out.push({ title: e.find(".p-name").first().text().trim() || undefined, text: strKeep(text, 2000), at: toIso(e.find(".dt-published").attr("datetime") ?? e.find(".dt-published").text()), url: abs(e.find(".u-url").attr("href"), base) || undefined, author: e.find(".p-author").first().text().trim() || undefined, source: "h-entry" });
  });
  if (out.length) return out;
  const arts = $("article");
  if (arts.length >= 2) {
    arts.slice(0, 40).each((_, el) => {
      const e = $(el);
      const title = e.find("h1, h2, h3").first().text().replace(/\s+/g, " ").trim();
      const p = e.find("p").first().text().replace(/\s+/g, " ").trim();
      if (!title && p.length < 20) return;
      const pDate = p.length < 40 ? toIso(p) : null;
      const body = pDate ? e.find("p").eq(1).text().replace(/\s+/g, " ").trim() : p;
      out.push({ title: title || undefined, text: strKeep([title, body].filter(Boolean).join(" — "), 1200), at: toIso(e.find("time[datetime]").attr("datetime")) ?? pDate, url: abs(e.find("a[href]").first().attr("href"), base) || undefined, media: [abs(e.find("img").first().attr("src"), base)].filter(Boolean), source: "article" });
    });
  }
  return out;
}

function abs(h: string | undefined, base: string): string {
  if (!h) return "";
  try {
    const u = new URL(h.trim(), base).toString();
    return /^https?:/i.test(u) ? u : "";
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------------ التضمينات والوسائط ------------------------------------------------------------------ */

function classifyEmbed(src: string): EmbedItem | null {
  let m: RegExpMatchArray | null;
  if ((m = src.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/i)) || (m = src.match(/youtu\.be\/([\w-]{6,})/i))) return { kind: "youtube", src, id: m[1] };
  if ((m = src.match(/player\.vimeo\.com\/video\/(\d+)/i))) return { kind: "vimeo", src, id: m[1] };
  if ((m = src.match(/tiktok\.com\/(?:embed(?:\/v2)?|@[\w.]+\/video)\/(\d+)/i))) return { kind: "tiktok", src, id: m[1] };
  if ((m = src.match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|tv)\/([\w-]+)/i))) return { kind: "instagram", src, id: m[1] };
  if ((m = src.match(/(?:twitter|x)\.com\/[\w]+\/status(?:es)?\/(\d+)/i)) || (m = src.match(/platform\.twitter\.com\/embed.*[?&]id=(\d+)/i))) return { kind: "x", src, id: m[1] };
  if (/facebook\.com\/plugins\//i.test(src)) return { kind: "facebook", src };
  if (/soundcloud\.com/i.test(src)) return { kind: "soundcloud", src };
  if ((m = src.match(/open\.spotify\.com\/embed\/(\w+\/\w+)/i))) return { kind: "spotify", src, id: m[1] };
  if (/google\.[a-z.]+\/maps|maps\.google\./i.test(src)) {
    const ll = src.match(/[?&](?:q|ll|center)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) ?? src.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) ?? src.match(/!2d(-?\d{1,3}\.\d+)!3d(-?\d{1,2}\.\d+)/);
    if (ll) {
      const swap = /!2d/.test(ll[0]);
      return { kind: "google_maps", src, lat: Number(swap ? ll[2] : ll[1]), lon: Number(swap ? ll[1] : ll[2]) };
    }
    return { kind: "google_maps", src };
  }
  if (/openstreetmap\.org/i.test(src)) {
    const mm = src.match(/marker=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/i);
    return mm ? { kind: "openstreetmap", src, lat: Number(mm[1]), lon: Number(mm[2]) } : { kind: "openstreetmap", src };
  }
  if (/telegram\.org\/js\/telegram-widget|t\.me\/[\w]+\/\d+\?embed/i.test(src)) return { kind: "telegram", src };
  return null;
}

/* ------------------------------------------------------------------ المحرّك الرئيسي ------------------------------------------------------------------ */

export function extractContent(html: string, base: string): ContentInfo {
  const $ = cheerio.load(html);
  const meta = (n: string) => ($(`meta[property="${n}"]`).attr("content") || $(`meta[name="${n}"]`).attr("content") || $(`meta[itemprop="${n}"]`).attr("content") || "").trim();

  const jsonld: Record<string, unknown>[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const j = JSON.parse($(el).contents().text());
      for (const x of Array.isArray(j) ? j : j["@graph"] ? j["@graph"] : [j]) if (x && typeof x === "object") jsonld.push(x);
    } catch {
      /* ignore */
    }
  });

  // متتبعات التحليلات ومعرّفات التحقق — بصمات مشتركة تكشف المالك نفسه عبر مواقع متعددة
  const trackers: { kind: string; id: string }[] = [];
  const addT = (kind: string, id: string) => {
    if (!trackers.some((t) => t.id === id)) trackers.push({ kind, id });
  };
  for (const m of html.matchAll(/\b(UA-\d{4,10}-\d{1,4})\b/g)) addT("Google Analytics (UA)", m[1]);
  for (const m of html.matchAll(/gtag\(\s*['"]config['"]\s*,\s*['"](G-[A-Z0-9]{6,12})['"]/g)) addT("Google Analytics 4", m[1]);
  for (const m of html.matchAll(/googletagmanager\.com\/gtag\/js\?id=(G-[A-Z0-9]{6,12}|AW-\d+)/g)) addT("Google Tag", m[1]);
  for (const m of html.matchAll(/\b(GTM-[A-Z0-9]{4,9})\b/g)) addT("Google Tag Manager", m[1]);
  for (const m of html.matchAll(/\b(ca-pub-\d{10,20})\b/g)) addT("Google AdSense", m[1]);
  for (const m of html.matchAll(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{10,20})['"]/g)) addT("Facebook Pixel", m[1]);
  for (const m of html.matchAll(/ym\(\s*(\d{6,10})\s*,\s*['"]init['"]/g)) addT("Yandex Metrika", m[1]);
  for (const m of html.matchAll(/hjid\s*:\s*(\d{5,9})/g)) addT("Hotjar", m[1]);
  for (const m of html.matchAll(/clarity\.ms\/tag\/([a-z0-9]{8,12})/g)) addT("Microsoft Clarity", m[1]);
  for (const m of html.matchAll(/ttq\.load\(\s*['"]([A-Z0-9]{15,25})['"]/g)) addT("TikTok Pixel", m[1]);
  for (const m of html.matchAll(/[?&]tag=([a-z0-9-]{3,30}-2\d)\b/g)) addT("Amazon Associates", m[1]);
  const verifications: { kind: string; id: string }[] = [];
  for (const [name, kind] of [
    ["google-site-verification", "Google"],
    ["facebook-domain-verification", "Facebook"],
    ["yandex-verification", "Yandex"],
    ["msvalidate.01", "Bing"],
    ["p:domain_verify", "Pinterest"],
    ["baidu-site-verification", "Baidu"],
  ] as const) {
    const v = $(`meta[name="${name}"]`).attr("content");
    if (v) verifications.push({ kind, id: v.trim().slice(0, 80) });
  }

  const ps = platformState(html, $, base);

  // الوسائط
  const media: MediaItem[] = [];
  const seenM = new Set<string>();
  const addM = (m: MediaItem) => {
    if (!m.src || seenM.has(m.src) || m.src.startsWith("data:")) return;
    if (m.kind === "image" && (ICON_RE.test(m.src) || /\.(svg|ico)(\?|$)/i.test(m.src))) return;
    if (m.kind === "image" && m.width && m.height && m.width < 48 && m.height < 48) return;
    seenM.add(m.src);
    media.push(m);
  };
  for (const n of ["og:image", "og:image:secure_url", "twitter:image", "twitter:image:src"]) {
    $(`meta[property="${n}"], meta[name="${n}"]`).each((_, el) => addM({ kind: "image", src: abs($(el).attr("content"), base), alt: meta("og:image:alt") || undefined }));
  }
  for (const n of ["og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream"]) {
    const v = abs(meta(n), base);
    if (v) addM({ kind: "video", src: v });
  }
  if (meta("og:audio")) addM({ kind: "audio", src: abs(meta("og:audio"), base) });
  $("img").each((_, el) => {
    const e = $(el);
    const srcset = e.attr("srcset") ?? e.attr("data-srcset") ?? "";
    const best = srcset
      .split(",")
      .map((s) => s.trim().split(/\s+/))
      .filter((x) => x[0])
      .sort((a, b) => parseInt(b[1] ?? "0") - parseInt(a[1] ?? "0"))[0]?.[0];
    const src = abs(e.attr("data-src") ?? e.attr("data-original") ?? e.attr("data-lazy-src") ?? best ?? e.attr("src"), base);
    addM({ kind: "image", src, alt: str(e.attr("alt"), 200) || undefined, width: num(e.attr("width")), height: num(e.attr("height")) });
  });
  $("video").each((_, el) => {
    const e = $(el);
    const poster = abs(e.attr("poster"), base) || undefined;
    const src = abs(e.attr("src"), base) || abs(e.find("source[src]").first().attr("src"), base);
    if (src) addM({ kind: "video", src, poster });
    else if (poster) addM({ kind: "image", src: poster, alt: "video poster" });
  });
  $("audio").each((_, el) => {
    const e = $(el);
    const src = abs(e.attr("src"), base) || abs(e.find("source[src]").first().attr("src"), base);
    if (src) addM({ kind: "audio", src });
  });
  for (const p of ps.posts) for (const u of p.media ?? []) addM({ kind: "image", src: u, alt: p.text.slice(0, 120) || undefined });

  // التضمينات (iframes + اقتباسات المنصات)
  const embeds: EmbedItem[] = [];
  const addE = (src: string) => {
    if (!src) return;
    const e = classifyEmbed(src);
    if (e && !embeds.some((x) => x.src === e.src)) embeds.push(e);
  };
  $("iframe[src], iframe[data-src], embed[src]").each((_, el) => addE(abs($(el).attr("src") ?? $(el).attr("data-src"), base)));
  $("blockquote.instagram-media[data-instgrm-permalink]").each((_, el) => addE($(el).attr("data-instgrm-permalink") ?? ""));
  $("blockquote.twitter-tweet a[href*='/status/']").each((_, el) => addE($(el).attr("href") ?? ""));
  $("blockquote.tiktok-embed[cite]").each((_, el) => addE($(el).attr("cite") ?? ""));

  // المستندات
  const documents: DocItem[] = [];
  $("a[href]").each((_, el) => {
    const h = abs($(el).attr("href"), base);
    const m = h.match(DOC_EXT_RE);
    if (m && !documents.some((d) => d.url === h) && documents.length < 40) documents.push({ url: h, ext: m[1].toLowerCase(), label: str($(el).text(), 120) || undefined });
  });

  const feeds: string[] = [];
  $('link[rel="alternate"][type*="rss"], link[rel="alternate"][type*="atom"], link[rel="alternate"][type*="feed+json"]').each((_, el) => {
    const h = abs($(el).attr("href"), base);
    if (h && !feeds.includes(h)) feeds.push(h);
  });

  // الموقع الجغرافي
  const geo: ContentInfo["geo"] = [];
  const gp = meta("geo.position") || meta("ICBM");
  const gm = gp.match(/(-?\d+\.\d+)\s*[;,]\s*(-?\d+\.\d+)/);
  if (gm) geo.push({ lat: Number(gm[1]), lon: Number(gm[2]), source: "meta geo.position" });
  const plat = meta("place:location:latitude");
  if (plat && meta("place:location:longitude")) geo.push({ lat: Number(plat), lon: Number(meta("place:location:longitude")), source: "og place" });
  for (const g of findKey(jsonld, "geo", [], 0, 10) as { latitude?: unknown; longitude?: unknown }[]) {
    const la = Number(g?.latitude);
    const lo = Number(g?.longitude);
    if (Number.isFinite(la) && Number.isFinite(lo) && (la || lo)) geo.push({ lat: la, lon: lo, source: "JSON-LD geo" });
  }
  for (const e of embeds) if (e.lat != null && e.lon != null) geo.push({ lat: e.lat, lon: e.lon, source: `${e.kind} embed` });

  // التواريخ والكاتب
  const ldArticle = jsonld.find((j) => /Article|BlogPosting|NewsArticle|WebPage|ProfilePage|VideoObject/i.test(String(j["@type"]))) ?? {};
  const published =
    toIso(meta("article:published_time")) ??
    toIso((ldArticle as { datePublished?: string }).datePublished) ??
    toIso((ldArticle as { uploadDate?: string }).uploadDate) ??
    toIso(meta("datePublished")) ??
    toIso(meta("date")) ??
    toIso(meta("parsely-pub-date")) ??
    toIso(meta("DC.date.issued")) ??
    toIso($("time[datetime]").first().attr("datetime"));
  const modified = toIso(meta("article:modified_time")) ?? toIso(meta("og:updated_time")) ?? toIso((ldArticle as { dateModified?: string }).dateModified);
  const ldAuthor = (ldArticle as { author?: unknown }).author;
  const byline =
    meta("author") ||
    meta("article:author") ||
    meta("twitter:creator") ||
    (Array.isArray(ldAuthor) ? str((ldAuthor[0] as { name?: string })?.name, 120) : typeof ldAuthor === "string" ? ldAuthor : str((ldAuthor as { name?: string })?.name, 120)) ||
    $("[rel='author'], [itemprop='author'], .byline, .author-name").first().text().replace(/\s+/g, " ").trim().slice(0, 120);

  const generator = meta("generator");
  const title = ($("title").first().text() || "").replace(/\s+/g, " ").trim();
  const description = meta("og:description") || meta("description") || meta("twitter:description");

  // تنظيف ثم استخراج المحتوى الرئيسي
  $("script, style, noscript, svg, template, iframe, form, nav, footer, aside, [role='navigation'], [aria-hidden='true'], .cookie, #cookie, .ads, .advert").remove();
  $("*")
    .filter((_, el) => {
      const c = `${$(el).attr("class") ?? ""} ${$(el).attr("id") ?? ""}`;
      return c.length > 3 && NEG_RE.test(c) && !POS_RE.test(c) && $(el).text().length < 3000;
    })
    .remove();
  const mt = mainText($);
  const allPosts = [...ps.posts, ...ldPosts(jsonld), ...hEntries($, base)];
  const seenP = new Set<string>();
  const posts = allPosts.filter((p) => {
    const k = p.id || p.url || p.text.slice(0, 80);
    if (!k || seenP.has(k)) return false;
    seenP.add(k);
    return true;
  });
  const bodyText = `${description} ${mt.text} ${posts.map((p) => p.text).join(" ")}`;
  const hashtags = [...new Set([...bodyText.matchAll(/(?:^|[\s(])#([\p{L}\p{N}_]{2,40})/gu)].map((m) => m[1]))].slice(0, 40);
  const mentions = [...new Set([...bodyText.matchAll(/(?:^|[\s(])@([A-Za-z0-9_.]{2,30}[A-Za-z0-9_])/g)].map((m) => m[1]))].slice(0, 40);

  return {
    url: base,
    title,
    description,
    site_name: meta("og:site_name"),
    canonical: abs($("link[rel=canonical]").attr("href"), base),
    lang: ($("html").attr("lang") || meta("og:locale") || "").slice(0, 12),
    byline,
    published,
    modified,
    main_text: mt.text,
    word_count: mt.text ? mt.text.split(/\s+/).length : 0,
    headings: mt.headings,
    posts: posts.slice(0, 80),
    profile: ps.profile,
    media: media.slice(0, 80),
    embeds: embeds.slice(0, 30),
    documents,
    feeds,
    trackers,
    verifications,
    generator,
    geo: geo.slice(0, 10),
    hashtags,
    mentions,
    state_sources: [...ps.sources, ...(jsonld.length ? ["ld+json"] : [])],
    thin: mt.text.length < 200 && posts.length === 0,
  };
}

/* ------------------------------------------------------------------ RSS / Atom / JSON Feed ------------------------------------------------------------------ */

export function parseFeed(xml: string, base: string): { title: string; items: PostItem[] } {
  const t = xml.trim();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(t) as { title?: string; items?: Record<string, unknown>[] };
      return {
        title: str(j.title, 200),
        items: (j.items ?? []).slice(0, 60).map((i) => ({ id: str(i.id, 200) || undefined, url: str(i.url, 500) || undefined, title: str(i.title, 300) || undefined, text: strKeep(i.content_text ?? stripHtml(String(i.content_html ?? "")) ?? i.summary, 2000), at: toIso(i.date_published), media: [str(i.image, 800)].filter(Boolean), source: "jsonfeed" })),
      };
    } catch {
      return { title: "", items: [] };
    }
  }
  const $ = cheerio.load(t, { xmlMode: true });
  const items: PostItem[] = [];
  $("item").each((_, el) => {
    const e = $(el);
    const desc = e.find("content\\:encoded").text() || e.find("description").first().text();
    const imgs = [e.find("enclosure[type^='image']").attr("url"), e.find("media\\:content").attr("url"), e.find("media\\:thumbnail").attr("url"), desc.match(/<img[^>]+src=["']([^"']+)/i)?.[1]].filter(Boolean) as string[];
    items.push({
      id: e.find("guid").text().trim() || undefined,
      url: abs(e.find("link").first().text().trim(), base) || undefined,
      title: str(e.find("title").first().text(), 300) || undefined,
      text: strKeep(stripHtml(desc) || e.find("title").first().text(), 2000),
      at: toIso(e.find("pubDate").text() || e.find("dc\\:date").text()),
      author: str(e.find("dc\\:creator").text() || e.find("author").text(), 120) || undefined,
      media: [...new Set(imgs)].slice(0, 4),
      video: e.find("enclosure[type^='video']").attr("url") || undefined,
      hashtags: e.find("category").map((__, c) => $(c).text().trim()).get().filter(Boolean).slice(0, 10),
      source: "rss",
    });
  });
  $("entry").each((_, el) => {
    const e = $(el);
    const content = e.find("content").first().text() || e.find("summary").first().text();
    items.push({
      id: e.find("id").first().text().trim() || undefined,
      url: abs(e.find("link[rel='alternate']").attr("href") ?? e.find("link").first().attr("href"), base) || undefined,
      title: str(e.find("title").first().text(), 300) || undefined,
      text: strKeep(stripHtml(content) || e.find("title").first().text(), 2000),
      at: toIso(e.find("published").first().text() || e.find("updated").first().text()),
      author: str(e.find("author > name").first().text(), 120) || undefined,
      media: [e.find("media\\:thumbnail").attr("url"), e.find("media\\:content").attr("url"), content.match(/<img[^>]+src=["']([^"']+)/i)?.[1]].filter(Boolean) as string[],
      source: "atom",
    });
  });
  return { title: str($("channel > title").first().text() || $("feed > title").first().text(), 200), items: items.slice(0, 60) };
}

export function stripHtml(s: string): string {
  if (!s) return "";
  if (!/[<&]/.test(s)) return s;
  return cheerio.load(`<div>${s}</div>`)("div").text().replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/* ------------------------------------------------------------------ بيانات المستندات الوصفية (ExifTool للمستندات) ------------------------------------------------------------------ */

export interface DocMeta {
  format: string;
  pages?: number;
  title?: string;
  author?: string;
  last_modified_by?: string;
  creator_tool?: string;
  producer?: string;
  company?: string;
  manager?: string;
  created?: string | null;
  modified?: string | null;
  keywords?: string;
  subject?: string;
  revision?: string;
  editing_minutes?: number;
  words?: number;
  embedded_media?: number;
  text_excerpt?: string;
  emails?: string[];
  urls?: string[];
}

function pdfString(raw: string): string {
  if (raw.startsWith("<")) {
    const hex = raw.slice(1, -1).replace(/\s+/g, "");
    const bytes = hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? [];
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      let s = "";
      for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      return s;
    }
    return String.fromCharCode(...bytes);
  }
  let s = raw.slice(1, -1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c: string) => (/^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" } as Record<string, string>)[c] ?? c));
  if (s.charCodeAt(0) === 0xfe && s.charCodeAt(1) === 0xff) {
    let o = "";
    for (let i = 2; i + 1 < s.length; i += 2) o += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
    s = o;
  }
  return s.replace(/\u0000/g, "").trim();
}

function pdfMeta(bytes: Uint8Array): DocMeta {
  const latin = (b: Uint8Array) => {
    let s = "";
    for (let i = 0; i < b.length; i += 65536) s += String.fromCharCode(...b.subarray(i, i + 65536));
    return s;
  };
  let raw = latin(bytes);
  // فك ضغط تيارات FlateDecode (تدفقات الكائنات في PDF 1.5+ تخفي قاموس Info والنص)
  const texts: string[] = [];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  let inflated = "";
  let count = 0;
  while ((m = re.exec(raw)) && count < 300) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    const dict = raw.slice(Math.max(0, m.index - 300), m.index);
    count++;
    if (!/FlateDecode/.test(dict) || /Image|FontFile|Length1/.test(dict)) continue;
    try {
      const out = unzlibSync(bytes.subarray(start, end));
      if (out.length > 4_000_000) continue;
      const s = latin(out);
      inflated += "\n" + s.slice(0, 400_000);
      for (const t of s.matchAll(/\((?:\\.|[^\\)]){1,400}\)\s*Tj|\[((?:\((?:\\.|[^\\)])*\)|[^\]]){1,2000})\]\s*TJ/g)) {
        const seg = t[1] ?? t[0];
        const parts = [...seg.matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((x) => pdfString(`(${x[1]})`)).join("");
        if (parts.trim()) texts.push(parts);
        if (texts.length > 4000) break;
      }
    } catch {
      /* stream غير قابل للفك */
    }
  }
  raw = raw + inflated;
  const encrypted = /\/Encrypt\s/.test(raw);
  const clean = (v: string | undefined) => {
    if (!v) return undefined;
    const bad = [...v].filter((c) => {
      const n = c.charCodeAt(0);
      return n < 32 || (n > 126 && n < 160) || n === 0xfffd;
    }).length;
    return bad / v.length > 0.1 ? undefined : v;
  };
  const info = (k: string) => {
    const r = raw.match(new RegExp(`/${k}\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]+>)`));
    return r ? clean(pdfString(r[1])) : undefined;
  };
  const xmp = (k: string) => raw.match(new RegExp(`<${k}>(?:\\s*<rdf:(?:Seq|Alt|Bag)>\\s*<rdf:li[^>]*>)?([^<]{1,300})`))?.[1]?.trim() ?? raw.match(new RegExp(`${k}="([^"]{1,300})"`))?.[1];
  const text = texts.join(" ").replace(/\s+/g, " ").trim();
  return {
    format: `PDF ${raw.match(/%PDF-(\d\.\d)/)?.[1] ?? ""}${encrypted ? " (مشفّر)" : ""}`.trim(),
    pages: (raw.match(/\/Type\s*\/Page[^s]/g) ?? []).length || undefined,
    title: info("Title") || xmp("dc:title"),
    author: info("Author") || xmp("dc:creator"),
    creator_tool: info("Creator") || xmp("xmp:CreatorTool"),
    producer: info("Producer") || xmp("pdf:Producer"),
    created: toIso(info("CreationDate")) ?? toIso(xmp("xmp:CreateDate")),
    modified: toIso(info("ModDate")) ?? toIso(xmp("xmp:ModifyDate")),
    keywords: info("Keywords") || xmp("pdf:Keywords"),
    subject: info("Subject"),
    text_excerpt: encrypted ? undefined : clean(text.slice(0, 4000)) || undefined,
  };
}

function xmlTag(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return m ? m[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim() || undefined : undefined;
}

function officeMeta(bytes: Uint8Array, ext: string): DocMeta {
  const files = unzipSync(bytes, { filter: (f) => /docProps\/|word\/document\.xml|ppt\/slides\/slide\d+\.xml|xl\/sharedStrings\.xml|^meta\.xml$|^content\.xml$|\/media\//.test(f.name) && f.originalSize < 8_000_000 });
  const get = (n: string) => (files[n] ? strFromU8(files[n]) : "");
  const core = get("docProps/core.xml");
  const app = get("docProps/app.xml");
  const odfMeta = get("meta.xml");
  let text = "";
  if (files["word/document.xml"]) text = [...get("word/document.xml").matchAll(/<w:t[^>]*>([^<]*)<\/w:t>|<\/w:p>/g)].map((m) => (m[1] != null ? m[1] : "\n")).join("");
  else if (files["xl/sharedStrings.xml"]) text = [...get("xl/sharedStrings.xml").matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]).join(" | ");
  else {
    const slides = Object.keys(files).filter((n) => /ppt\/slides\/slide\d+\.xml/.test(n)).sort();
    if (slides.length) text = slides.map((s) => [...get(s).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" ")).join("\n");
    else if (files["content.xml"]) text = get("content.xml").replace(/<\/text:p>/g, "\n").replace(/<[^>]+>/g, "");
  }
  if (odfMeta) {
    return {
      format: `OpenDocument (${ext})`,
      title: xmlTag(odfMeta, "dc:title"),
      author: xmlTag(odfMeta, "meta:initial-creator"),
      last_modified_by: xmlTag(odfMeta, "dc:creator"),
      creator_tool: xmlTag(odfMeta, "meta:generator"),
      created: toIso(xmlTag(odfMeta, "meta:creation-date")),
      modified: toIso(xmlTag(odfMeta, "dc:date")),
      keywords: xmlTag(odfMeta, "meta:keyword"),
      revision: xmlTag(odfMeta, "meta:editing-cycles"),
      text_excerpt: text.replace(/\s+\n/g, "\n").trim().slice(0, 4000) || undefined,
    };
  }
  return {
    format: `Office OOXML (${ext})`,
    title: xmlTag(core, "dc:title"),
    subject: xmlTag(core, "dc:subject"),
    author: xmlTag(core, "dc:creator"),
    last_modified_by: xmlTag(core, "cp:lastModifiedBy"),
    created: toIso(xmlTag(core, "dcterms:created")),
    modified: toIso(xmlTag(core, "dcterms:modified")),
    keywords: xmlTag(core, "cp:keywords"),
    revision: xmlTag(core, "cp:revision"),
    creator_tool: [xmlTag(app, "Application"), xmlTag(app, "AppVersion")].filter(Boolean).join(" ") || undefined,
    company: xmlTag(app, "Company"),
    manager: xmlTag(app, "Manager"),
    editing_minutes: num(xmlTag(app, "TotalTime")),
    pages: num(xmlTag(app, "Pages") ?? xmlTag(app, "Slides")),
    words: num(xmlTag(app, "Words")),
    embedded_media: Object.keys(files).filter((n) => /\/media\//.test(n)).length || undefined,
    text_excerpt: text.replace(/[ \t]+/g, " ").trim().slice(0, 4000) || undefined,
  };
}

export function documentMeta(bytes: Uint8Array, url: string, mime = ""): DocMeta | null {
  const ext = (url.match(DOC_EXT_RE)?.[1] ?? "").toLowerCase();
  let meta: DocMeta | null = null;
  try {
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) meta = pdfMeta(bytes);
    else if (bytes[0] === 0x50 && bytes[1] === 0x4b) meta = officeMeta(bytes, ext || mime.split("/").pop() || "zip");
    else if (/text\/plain|csv/.test(mime) || ext === "txt" || ext === "csv") meta = { format: ext.toUpperCase() || "TEXT", text_excerpt: new TextDecoder().decode(bytes.subarray(0, 8000)) };
  } catch {
    meta = null;
  }
  if (!meta) return null;
  const tx = meta.text_excerpt ?? "";
  meta.emails = [...new Set(tx.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])].slice(0, 15);
  meta.urls = [...new Set(tx.match(/https?:\/\/[^\s"'<>)]+/g) ?? [])].slice(0, 20);
  return meta;
}

export function isDocumentUrl(u: string): boolean {
  return DOC_EXT_RE.test(u) && !/\.(zip|rar|7z)(?:[?#]|$)/i.test(u);
}

/* ------------------------------------------------------------------ فروقات النص بين اللقطات (waybackpack diff) ------------------------------------------------------------------ */

export function textDiff(a: string, b: string, cap = 25): { added: string[]; removed: string[]; similarity: number } {
  const lines = (s: string) =>
    s
      .split(/\n|(?<=[.!?؟])\s+/)
      .map((x) => x.replace(/\s+/g, " ").trim())
      .filter((x) => x.length > 3 && x.length < 600);
  const A = lines(a);
  const B = lines(b);
  const sa = new Set(A);
  const sb = new Set(B);
  const added = B.filter((x) => !sa.has(x));
  const removed = A.filter((x) => !sb.has(x));
  const inter = A.filter((x) => sb.has(x)).length;
  const union = new Set([...A, ...B]).size || 1;
  return { added: [...new Set(added)].slice(0, cap), removed: [...new Set(removed)].slice(0, cap), similarity: Math.round((inter / union) * 100) };
}

/* ------------------------------------------------------------------ تحليل السيرة: أعلام الدول والكلمات المفتاحية ------------------------------------------------------------------ */

const FLAG_NAMES: Record<string, string> = {
  EG: "مصر", JO: "الأردن", SA: "السعودية", AE: "الإمارات", KW: "الكويت", QA: "قطر", BH: "البحرين", OM: "عُمان", YE: "اليمن", IQ: "العراق", SY: "سوريا", LB: "لبنان", PS: "فلسطين",
  MA: "المغرب", DZ: "الجزائر", TN: "تونس", LY: "ليبيا", SD: "السودان", TR: "تركيا", IR: "إيران", US: "الولايات المتحدة", GB: "المملكة المتحدة", FR: "فرنسا", DE: "ألمانيا",
  ES: "إسبانيا", IT: "إيطاليا", NL: "هولندا", BE: "بلجيكا", SE: "السويد", NO: "النرويج", CA: "كندا", AU: "أستراليا", RU: "روسيا", UA: "أوكرانيا", IN: "الهند", PK: "باكستان",
  BD: "بنغلاديش", ID: "إندونيسيا", MY: "ماليزيا", CN: "الصين", JP: "اليابان", KR: "كوريا الجنوبية", BR: "البرازيل", AR: "الأرجنتين", MX: "المكسيك", PT: "البرتغال", GR: "اليونان",
};
export function flagsIn(text: string): { code: string; country: string; pinned: boolean }[] {
  const out: { code: string; country: string; pinned: boolean }[] = [];
  for (const m of text.matchAll(/([\u{1F1E6}-\u{1F1FF}])([\u{1F1E6}-\u{1F1FF}])(\s*📍)?/gu)) {
    const code = String.fromCharCode(m[1].codePointAt(0)! - 0x1f1e6 + 65, m[2].codePointAt(0)! - 0x1f1e6 + 65);
    if (!out.some((x) => x.code === code)) out.push({ code, country: FLAG_NAMES[code] ?? code, pinned: Boolean(m[3]) });
  }
  // «📍 القاهرة» أو «📍Cairo»
  return out;
}
export function pinnedPlace(text: string): string | null {
  const m = text.match(/📍[ \t]*([\p{L}][^\n|•·,،]{1,39})/u);
  if (!m) return null;
  const v = m[1].replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "").trim();
  return v.length >= 2 ? v : null;
}
