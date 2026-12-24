import * as cheerio from "cheerio";
import { classifyUrl, entityUrl } from "@/lib/detect";
import { dedupeCandidates, isPlatformSuggestionDenied, profileUrlFor, textCandidates, urlToCandidate } from "./helpers";
import { archiveHttp, cdx, waybackLink } from "./modules-web";
import { ghHeaders } from "./modules-social";
import { fail, ok, type Candidate, type ModuleCtx, type ModuleDef, type Origin } from "./types";
import {
  cleanProfileTitle,
  dHashDistance,
  extractEmails,
  fetchAvatarDhash,
  getJson,
  http,
  isBoilerplate,
  isGenericName,
  isValidExtractedEmail,
  looksLikeRealName,
  parsePage,
  pool,
  safeStr,
  sleep,
} from "./util";

function isUnverifiedCollision(ctx: ModuleCtx): boolean {
  if ((ctx.entity.confidence ?? 0) >= (ctx.opts.verifiedThreshold ?? 68)) return false;
  if ([...(ctx.seedHandles ?? [])].some((s) => s && String(ctx.entity.value ?? "").toLowerCase().includes(s.toLowerCase()))) return false;
  return ctx.entity.depth > 0 && ctx.entity.data?.origin === "handle_match" && ctx.entity.data?.corroborated === false && !ctx.entity.data?.manual_run;
}

const normName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/* =============================== 1. شبكة المتابعين والمتابَعين =============================== */

interface ConnItem {
  type: string;
  value: string;
  name: string;
  avatar?: string | null;
}

/** قائمة متابعين/متابَعين لـ GitHub عبر صفحات الملف العامة (50 نتيجة لكل صفحة) */
async function githubList(login: string, kind: "follower" | "following", cap: number, signal: AbortSignal): Promise<ConnItem[]> {
  const seen = new Map<string, ConnItem>();
  const pages = Math.ceil(cap / 50);
  const tab = kind === "follower" ? "followers" : "following";
  for (let p = 1; p <= pages && seen.size < cap; p++) {
    const url = `https://github.com/${encodeURIComponent(login)}?tab=${tab}&page=${p}`;
    const r = await http(url, { timeout: 15000, signal, trusted: true, maxBytes: 1_200_000, headers: { accept: "text/html" } }).catch(() => null);
    if (!r?.ok) break;
    const $ = cheerio.load(r.text);
    const rows = $(".d-table.table-fixed");
    if (!rows.length) break;
    rows.each((_, row) => {
      const href = $(row).find("a[data-hovercard-type='user']").first().attr("href") ?? "";
      const m = href.match(/^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)$/);
      if (!m) return;
      const l = m[1];
      if (l.toLowerCase() === login.toLowerCase() || seen.has(l.toLowerCase())) return;
      const avatar = $(row).find("img.avatar").first().attr("src")?.split("?")[0] ?? null;
      seen.set(l.toLowerCase(), { type: "github_account", value: l, name: "", avatar });
    });
    if (rows.length < 20) break;
    await sleep(200);
  }
  return [...seen.values()].slice(0, cap);
}

interface BskyActor {
  handle: string;
  displayName?: string;
  avatar?: string;
}

/** قائمة متابعين/متابَعين لـ Bluesky عبر واجهة AT العامة مع ترقيم كامل */
async function bskyList(actor: string, kind: "follower" | "following", cap: number, signal: AbortSignal): Promise<ConnItem[]> {
  const out = new Map<string, ConnItem>();
  const ep = kind === "follower" ? "app.bsky.graph.getFollowers" : "app.bsky.graph.getFollows";
  let cursor = "";
  for (let i = 0; i < 12 && out.size < cap; i++) {
    const url = `https://public.api.bsky.app/xrpc/${ep}?actor=${encodeURIComponent(actor)}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const r = await getJson<{ cursor?: string; followers?: BskyActor[]; follows?: BskyActor[] }>(url, { timeout: 12000, signal, trusted: true });
    const arr = (kind === "follower" ? r.data?.followers : r.data?.follows) ?? [];
    for (const a of arr) {
      const h = a.handle.toLowerCase();
      if (!h || h.endsWith(".invalid")) continue;
      out.set(h, { type: "bluesky_account", value: h, name: safeStr(a.displayName, 80), avatar: a.avatar ?? null });
    }
    cursor = r.data?.cursor ?? "";
    if (!arr.length || !cursor) break;
  }
  return [...out.values()].slice(0, cap);
}

/** قائمة متابعين/متابَعين لـ Mastodon/ActivityPub مع ترقيم عبر max_id */
async function mastodonList(acct: string, kind: "follower" | "following", cap: number, signal: AbortSignal): Promise<ConnItem[]> {
  const [user, host] = acct.includes("@") ? acct.split("@") : [acct, "mastodon.social"];
  const lk = await getJson<{ id?: string }>(`https://${host}/api/v1/accounts/lookup?acct=${encodeURIComponent(user)}`, { timeout: 10000, signal, trusted: true });
  const id = lk.data?.id;
  if (!id) return [];
  const out = new Map<string, ConnItem>();
  let maxId = "";
  for (let i = 0; i < 12 && out.size < cap; i++) {
    const url = `https://${host}/api/v1/accounts/${id}/${kind === "follower" ? "followers" : "following"}?limit=80${maxId ? `&max_id=${maxId}` : ""}`;
    const r = await http(url, { timeout: 12000, signal, trusted: true, headers: { accept: "application/json" } });
    if (!r.ok) break;
    let arr: Array<{ acct?: string; username?: string; display_name?: string; avatar?: string }> = [];
    try {
      arr = JSON.parse(r.text) as typeof arr;
    } catch {
      break;
    }
    for (const a of arr) {
      const raw = String(a.acct || a.username || "");
      if (!raw) continue;
      const full = (raw.includes("@") ? raw : `${raw}@${host}`).toLowerCase();
      out.set(full, { type: "mastodon_account", value: full, name: safeStr(a.display_name, 80), avatar: safeStr(a.avatar, 300) || null });
    }
    const m = (r.headers.get("link") ?? "").match(/max_id=(\d+)[^>]*>;\s*rel="next"/);
    if (!m || !arr.length) break;
    maxId = m[1];
  }
  return [...out.values()].slice(0, cap);
}

/** قائمة متابعين/متابَعين لـ GitLab عبر صفحات الملف العامة (followers.json/following.json — 20 لكل صفحة) */
async function gitlabList(user: string, kind: "follower" | "following", cap: number, signal: AbortSignal): Promise<ConnItem[]> {
  const out = new Map<string, ConnItem>();
  const tab = kind === "follower" ? "followers" : "following";
  for (let p = 1; p <= Math.ceil(cap / 20) && out.size < cap; p++) {
    const r = await getJson<{ html?: string }>(`https://gitlab.com/users/${encodeURIComponent(user)}/${tab}.json?page=${p}`, { timeout: 12000, signal, trusted: true });
    const html = r.data?.html ?? "";
    if (!html) break;
    const $ = cheerio.load(html);
    const cards = $(".gl-card");
    cards.each((_, el) => {
      const a = $(el).find("a[data-qa-username]").first();
      const u = a.attr("data-qa-username");
      if (!u || u.toLowerCase() === user.toLowerCase()) return;
      const src = $(el).find("img").first().attr("src") ?? "";
      out.set(u.toLowerCase(), { type: "account", value: `https://gitlab.com/${u}`, name: safeStr(a.text().trim(), 80), avatar: src ? (src.startsWith("http") ? src : `https://gitlab.com${src}`) : null });
    });
    if (cards.length < 20 || !/rel="next"/.test(html)) break;
    await sleep(150);
  }
  return [...out.values()].slice(0, cap);
}

/** قائمة متابعين/متابَعين لـ Keybase عبر واجهة العرض العامة */
async function keybaseList(user: string, kind: "follower" | "following", cap: number, signal: AbortSignal): Promise<ConnItem[]> {
  const lk = await getJson<{ them?: { id?: string }[] }>(`https://keybase.io/_/api/1.0/user/lookup.json?usernames=${encodeURIComponent(user)}&fields=basics`, { timeout: 12000, signal, trusted: true });
  const uid = lk.data?.them?.[0]?.id;
  if (!uid) return [];
  const r = await getJson<{ users?: { username?: string; full_name?: string | null; thumbnail?: string | null }[] }>(
    `https://keybase.io/_/api/1.0/user/list_followers_for_display.json?uid=${uid}&num_wanted=${Math.min(cap, 500)}&reverse=${kind === "follower" ? 0 : 1}`,
    { timeout: 15000, signal, trusted: true },
  );
  return (r.data?.users ?? [])
    .filter((u) => u.username)
    .map((u) => ({ type: "account", value: `https://keybase.io/${u.username}`, name: safeStr(u.full_name ?? "", 80), avatar: u.thumbnail ?? null }))
    .slice(0, cap);
}

/** أصدقاء Steam (تُتاح فقط للملفات العامة، وغالباً محجوبة بمعدل الطلبات) */
async function steamFriends(custom: string, signal: AbortSignal): Promise<ConnItem[]> {
  const path = /^\d{17}$/.test(custom) ? `profiles/${custom}` : `id/${encodeURIComponent(custom)}`;
  const r = await http(`https://steamcommunity.com/${path}/friends/`, { timeout: 12000, signal, trusted: true, maxBytes: 900_000 }).catch(() => null);
  if (!r?.ok) return [];
  const $ = cheerio.load(r.text);
  const out: ConnItem[] = [];
  $(".friend_block_v2").each((_, el) => {
    const id = $(el).attr("data-steamid");
    if (!id) return;
    out.push({
      type: "steam_account",
      value: id,
      name: $(el).find(".friend_block_content").first().contents().first().text().trim().slice(0, 60),
      avatar: $(el).find("img").first().attr("src") ?? null,
    });
  });
  return out.slice(0, 300);
}

const followersGraph: ModuleDef = {
  id: "followers_graph",
  name: "شبكة المتابعين والمتابَعين (GitHub · Bluesky · Mastodon · Steam · GitLab · Keybase)",
  category: "social",
  accepts: ["github_account", "bluesky_account", "mastodon_account", "steam_account", "account"],
  acceptsValue: (v, t) => t !== "account" || /^(?:https?:\/\/)?(?:www\.)?(gitlab\.com|keybase\.io)\/[A-Za-z0-9_.-]{2,40}\/?$/i.test(v),
  collect: "friends",
  description:
    "يجمع قوائم المتابعين والمتابَعين العامة للحسابات المؤكّدة بترقيم كامل (Bluesky/Mastodon عبر واجهات API، وGitHub عبر صفحات الملف). تُخزَّن كجداول (اسم المستخدم · الاسم · الصورة · المنصة · العلاقة) داخل نتائج الحساب نفسه — لا تُضاف كعقد في الخريطة — وتظهر في معلومات الحساب عند الضغط عليه مع إمكانية ترقية أي صف لكيان أو تشغيل وحدات عليه، وتُكشف المتابعات المشتركة بين عدّة حسابات مؤكّدة.",
  async run(ctx) {
    if (isUnverifiedCollision(ctx)) return ok({ skipped: "حساب غير مؤكّد الارتباط — لا تُوسَّع شبكته" }, [], { engine: "social-graph" });
    const { type, value } = ctx.entity;
    const cap = Math.max(20, Math.min(400, Number(ctx.opts.scope.quotas.connections) || 150));
    const errors: string[] = [];
    let source = "";
    let followers: ConnItem[] = [];
    let following: ConnItem[] = [];
    try {
      if (type === "github_account") {
        source = "github";
        [followers, following] = await Promise.all([githubList(value, "follower", cap, ctx.signal), githubList(value, "following", cap, ctx.signal)]);
      } else if (type === "bluesky_account") {
        source = "bluesky";
        [followers, following] = await Promise.all([bskyList(value, "follower", cap, ctx.signal), bskyList(value, "following", cap, ctx.signal)]);
      } else if (type === "mastodon_account") {
        source = "mastodon";
        [followers, following] = await Promise.all([mastodonList(value, "follower", cap, ctx.signal), mastodonList(value, "following", cap, ctx.signal)]);
      } else if (type === "steam_account") {
        source = "steam";
        following = await steamFriends(value, ctx.signal);
      } else if (type === "account") {
        const m = value.match(/^(?:https?:\/\/)?(?:www\.)?(gitlab\.com|keybase\.io)\/([A-Za-z0-9_.-]{2,40})\/?$/i);
        if (!m) return ok({ skipped: "منصة لا تتيح قوائم متابعين علنية" }, [], { engine: "social-graph" });
        if (m[1].toLowerCase() === "gitlab.com") {
          source = "gitlab";
          [followers, following] = await Promise.all([gitlabList(m[2], "follower", cap, ctx.signal), gitlabList(m[2], "following", cap, ctx.signal)]);
        } else {
          source = "keybase";
          [followers, following] = await Promise.all([keybaseList(m[2], "follower", cap, ctx.signal), keybaseList(m[2], "following", cap, ctx.signal)]);
        }
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
    if (!followers.length && !following.length) {
      return fail(errors[0] ?? "لا قائمة متابعين عامة متاحة لهذا الحساب (أو محجوبة مؤقتاً بمعدل الطلبات)", { platform: source, errors });
    }
    // الصلات جداول داخل نتيجة الحساب (لا مرشّحات/عقد خريطة) — P-19: وسم اقتراحات المنصة بدل إسقاطها
    const brief = (list: ConnItem[]) =>
      list.map((f) => ({ type: f.type, value: f.value, name: f.name, avatar: f.avatar ?? null, ...(isPlatformSuggestionDenied(f.type, f.value) ? { suggested_by_platform: true } : {}) }));
    return ok(
      {
        platform: source,
        followers_listed: followers.length,
        following_listed: following.length,
        followers: brief(followers),
        following: brief(following),
        note: "القوائم كما تُتيحها المنصة للحسابات العامة؛ المتابِعون لا يعنون بالضرورة صلة شخصية بالهدف. تُعرض كجدول في معلومات الحساب ولا تُضاف للخريطة.",
      },
      [],
      { engine: `${source}-public-graph` },
    );
  },
};

/* =============================== 2. تاريخ الملف الشخصي في الأرشيف =============================== */

const CDN_RE = /cdninstagram|fbcdn|scontent|pbs\.twimg|tiktokcdn|ytimg|yt3\.ggpht|githubusercontent|avatars\.|licdn|pinimg/i;
const RE_FOLLOWERS = /([\d][\d.,]*\s*[KMBkmb]?)\s+followers\b/i;
const RE_FOLLOWING = /([\d][\d.,]*\s*[KMBkmb]?)\s+following\b/i;
const RE_POSTS = /([\d][\d.,]*\s*[KMBkmb]?)\s+posts\b/i;

/** يحوّل نص عدد مثل 98M أو 4,577 أو 1.2K إلى رقم */
export function countOf(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = s.trim().match(/^([\d][\d.,]*)\s*([KkMmBb])?$/);
  if (!m) return null;
  const mult: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };
  let n: number;
  if (m[2]) n = parseFloat(m[1].replace(/,/g, "")) * mult[m[2].toLowerCase()];
  else n = Number(m[1].replace(/[.,](?=\d{3}(\D|$))/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}

const isoTs = (ts: string): string | null => {
  const d = new Date(`${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}T${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

function profileArchiveTargets(type: string, value: string): string[] {
  const h = value.replace(/^@/, "").replace(/\/+$/, "");
  switch (type) {
    case "x_account":
      return [`twitter.com/${h}`, `x.com/${h}`];
    case "github_account":
      return [`github.com/${h}`];
    case "instagram_account":
      return [`instagram.com/${h}`, `instagram.com/${h}/`];
    case "tiktok_account":
      return [`tiktok.com/@${h}`];
    case "youtube_channel":
      return [`youtube.com/@${h}`];
    case "telegram_account":
      return [`t.me/${h}`, `t.me/s/${h}`];
    case "facebook_account":
      return [`facebook.com/${h}`];
    case "account": {
      const u = value.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");
      return u.includes(".") ? [u] : [];
    }
    default:
      return [];
  }
}

/** عنوان صفحة وليس اسماً: يحوي المعرّف أو نقطتين/فاصلاً أو كلمات تدل على صفحة ويب */
function isPageTitleLike(name: string, handle: string): boolean {
  const v = name.trim();
  if (!v || isBoilerplate(v)) return true;
  // المعرّف وحده (مثل "sindresorhus") ليس اسماً؛ أما الاسم الذي يحوي المعرّف كجزء منه (مثل Linus Torvalds) فاسم صالح
  if (handle && v.toLowerCase() === handle.toLowerCase()) return true;
  if (/[:|—–]|\s-\s|\.(io|com|org|net|dev|app)\b/i.test(v)) return true;
  return /\b(profile|overview|dashboard|registry|sign in|log in|login|just a moment|page not found|repositories)\b/i.test(v);
}

function sampleEven<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.round((i * (arr.length - 1)) / (n - 1))]);
  return [...new Set(out)];
}

interface Snap {
  at: string | null;
  archive: string;
  handle: string | null;
  name: string;
  bio: string;
  avatar: string | null;
  followers: number | null;
  following: number | null;
  posts: number | null;
  emails: string[];
  socials: { type: string; value: string; url: string; platform: string }[];
  images: string[];
}

/** يحلّل لقطة واحدة من ملف شخصي مؤرشف: الاسم والمعرّف والسيرة والصورة والعدادات والوسائط */
async function parseProfileSnapshot(ts: string, orig: string, signal: AbortSignal, deadline: number): Promise<Snap | null> {
  if (Date.now() > deadline) return null;
  const r = await archiveHttp(waybackLink(ts, orig, "id_"), { timeout: 15000, signal, maxBytes: 900_000, retries: 1 }).catch(() => null);
  if (!r?.ok || !r.text) return null;
  const html = r.text;
  const $ = cheerio.load(html);
  const pg = parsePage(html, orig);
  const canonical = $("link[rel=canonical]").attr("href") || $('meta[property="og:url"]').attr("content") || "";
  const cls = classifyUrl(canonical) ?? classifyUrl(orig);
  const desc = pg.description || "";
  const ghName = $(".vcard-fullname").first().text().trim();
  // كثير من صفحات الملفات تضع الاسم الحقيقي بين قوسين في العنوان: sindresorhus (Sindre Sorhus)
  const rawTitle = pg.ogTitle || pg.title;
  const parenName = rawTitle.match(/\(([^()@]{3,60})\)/)?.[1]?.trim() ?? "";
  const name = ghName || (parenName ? parenName : cleanProfileTitle(rawTitle));
  const followers = (() => {
    const m = desc.match(RE_FOLLOWERS) ?? pg.text.match(RE_FOLLOWERS) ?? html.match(/"(?:followerCount|followers_count|follower_count)"\s*:\s*(\d+)/);
    return m ? countOf(m[1]) : null;
  })();
  const following = (() => {
    const m = desc.match(RE_FOLLOWING) ?? pg.text.match(RE_FOLLOWING) ?? html.match(/"(?:followingCount|following_count|friends_count)"\s*:\s*(\d+)/);
    return m ? countOf(m[1]) : null;
  })();
  const posts = (() => {
    const m = desc.match(RE_POSTS) ?? pg.text.match(RE_POSTS);
    return m ? countOf(m[1]) : null;
  })();
  const bioRaw = desc.replace(/^[\d][\d.,]*\s*[KMBkmb]?\s+Followers,.*?Posts\s*-\s*/i, "").replace(/\s+/g, " ").trim();
  const bio = isBoilerplate(bioRaw) ? "" : bioRaw || ($(".user-profile-bio").first().text().trim() || "");
  const avatar = pg.ogImage || $("img.avatar-user").first().attr("src") || null;
  return {
    at: isoTs(ts),
    archive: waybackLink(ts, orig),
    handle: cls?.handle ?? null,
    name: name && !isBoilerplate(name) ? name : "",
    bio,
    avatar,
    followers,
    following,
    posts,
    emails: pg.emails.filter((e) => isValidExtractedEmail(e)).slice(0, 6),
    socials: pg.socials.slice(0, 12),
    images: pg.images.filter((i) => CDN_RE.test(i)).slice(0, 8),
  };
}

const profileHistory: ModuleDef = {
  id: "wayback_profile_history",
  name: "تاريخ الملف الشخصي في الأرشيف (الأسماء · المعرّفات · السِّيَر · المتابعون · صور الملف · الوسائط)",
  category: "archive",
  accepts: ["x_account", "github_account", "instagram_account", "tiktok_account", "youtube_channel", "telegram_account", "facebook_account", "account"],
  collect: "archive",
  description:
    "يستخرج تاريخ الملف الشخصي من Wayback Machine عبر لقطات شهرية موزّعة: الأسماء السابقة، المعرّفات القديمة (عبر الروابط القانونية)، تطوّر السيرة، عدد المتابعين والمتابَعين والمنشورات عبر السنين، صور الملف المتميّزة بالبصمة البصرية، والوسائط المؤرشفة.",
  async run(ctx) {
    if (isUnverifiedCollision(ctx)) return ok({ skipped: "حساب غير مؤكّد الارتباط" }, [], { engine: "wayback-profile" });
    const { type, value } = ctx.entity;
    const targets = profileArchiveTargets(type, value);
    if (!targets.length) return fail("لا رابط ملف قابل للأرشفة لهذا النوع");

    // ميزانية زمنية صريحة: بعدها نُرجع ما اكتمل بدل انتظار الأرشيف البطيء
    // يجب أن تنتهي قبل مهلة الوحدة (90ث على Vercel) وإلا ضاعت كل النتائج — نترك 25ث للتجزئة البصرية والحفظ
    const t0 = Date.now();
    const deadline = t0 + Math.max(20_000, Math.min(100_000, (ctx.opts.moduleTimeoutSec - 25) * 1000));
    const cdxSig = AbortSignal.any([ctx.signal, AbortSignal.timeout(Math.max(10_000, (deadline - t0) / 2))]);
    const rows: { ts: string; orig: string }[] = [];
    const errs: string[] = [];
    const cdxOut = await Promise.all(
      targets.map(async (t) => {
        try {
          return { t, got: await cdx(t, { limit: 240, collapse: "timestamp:6", filter: ["statuscode:200", "mimetype:text/html"], signal: cdxSig }) };
        } catch (e) {
          return { t, err: e instanceof Error ? e.message : "فشل" };
        }
      }),
    );
    for (const x of cdxOut) {
      if (x.got) {
        for (const g of x.got) rows.push({ ts: g.timestamp, orig: g.original });
      } else {
        errs.push(`${x.t}: ${x.err ?? "فشل"}`);
      }
    }
    if (!rows.length) {
      if (errs.length === targets.length) return ok({ targets, errors: errs, unavailable: true, outcome: "unavailable", unavailable_reason: "أرشيف Wayback غير متاح مؤقتاً؛ أُجّل تاريخ الملف" }, [], { engine: "wayback-profile" });
      return ok({ targets, snapshots_total: 0, errors: errs, empty: true, empty_reason: "لا لقطات أرشيفية لهذا الملف" }, [], { engine: "wayback-profile" });
    }
    rows.sort((a, b) => a.ts.localeCompare(b.ts));

    const sampleN = ctx.opts.deepArchive ? 10 : 5;
    const pick = sampleEven(rows, sampleN);
    const snaps = (await pool(pick, 3, (r) => parseProfileSnapshot(r.ts, r.orig, ctx.signal, deadline))).filter((s): s is Snap => s !== null);
    if (!snaps.length) return ok({ targets, sampled: pick.length, unavailable: true, outcome: "unavailable", unavailable_reason: "تعذّر تحميل أي لقطة من الأرشيف (مشغول أو محجوب مؤقتاً)" }, [], { engine: "wayback-profile" });
    snaps.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));

    const ownUrl = profileUrlFor(type, value) ?? value;
    const ownHandle = (classifyUrl(ownUrl)?.handle ?? value.replace(/^@/, "").split("/").filter(Boolean).pop() ?? value).toLowerCase();
    const isCorr = ctx.entity.depth === 0 || ctx.entity.data?.corroborated === true;
    const selfOrArchive: Origin = isCorr ? "self" : "archive";
    const platform = classifyUrl(ownUrl)?.platform ?? type;

    // الأسماء عبر الزمن
    const nameMap = new Map<string, { name: string; first: string | null; last: string | null; count: number }>();
    const handleMap = new Map<string, { handle: string; first: string | null; last: string | null; count: number }>();
    const bioMap = new Map<string, { bio: string; first: string | null; count: number }>();
    for (const s of snaps) {
      if (s.name && !isGenericName(s.name, ownHandle) && (looksLikeRealName(s.name) || type !== "x_account")) {
        const k = s.name.toLowerCase();
        const e = nameMap.get(k) ?? { name: s.name, first: s.at, last: s.at, count: 0 };
        e.count++;
        e.last = s.at;
        nameMap.set(k, e);
      }
      if (s.handle && s.handle.toLowerCase() !== ownHandle && /^[a-z0-9_.\-]{2,40}$/i.test(s.handle)) {
        const k = s.handle.toLowerCase();
        const e = handleMap.get(k) ?? { handle: s.handle, first: s.at, last: s.at, count: 0 };
        e.count++;
        e.last = s.at;
        handleMap.set(k, e);
      }
      if (s.bio) {
        const k = s.bio.slice(0, 80).toLowerCase();
        const e = bioMap.get(k) ?? { bio: s.bio, first: s.at, count: 0 };
        e.count++;
        bioMap.set(k, e);
      }
    }

    // صور الملف المتميّزة بصرياً (dHash) عبر الزمن
    const avatarMap = new Map<string, { url: string; at: string | null; count: number }>();
    for (const s of snaps) {
      if (!s.avatar) continue;
      const k = s.avatar.split("?")[0];
      const e = avatarMap.get(k) ?? { url: s.avatar, at: s.at, count: 0 };
      e.count++;
      avatarMap.set(k, e);
    }
    const avatarList = [...avatarMap.values()].sort((a, b) => (a.at ?? "").localeCompare(b.at ?? "")).slice(0, 8);
    const hashes = await pool(avatarList, 3, (a) => (Date.now() < deadline + 12_000 ? fetchAvatarDhash(a.url, ctx.signal) : Promise.resolve(null)));
    const clusters: { dhash: string; count: number; first: string | null; last: string | null; url: string }[] = [];
    avatarList.forEach((a, i) => {
      const h = hashes[i];
      if (!h) return;
      const c = clusters.find((x) => dHashDistance(x.dhash, h) <= 6);
      if (c) {
        c.count += a.count;
        c.last = a.at ?? c.last;
      } else {
        clusters.push({ dhash: h, count: a.count, first: a.at, last: a.at, url: a.url });
      }
    });

    const followerTrend = snaps.filter((s) => s.followers != null).map((s) => ({ at: s.at, followers: s.followers as number }));
    const names = [...nameMap.values()].filter((n) => !isPageTitleLike(n.name, ownHandle) && n.name.length <= 48);
    const handles = [...handleMap.values()];
    const bios = [...bioMap.values()];

    // المرشّحات
    const cands: Candidate[] = [];
    for (const n of names.slice(0, 6)) {
      cands.push({ type: "name", value: n.name, relation: "اسم تاريخي في الملف المؤرشف", confidence: isCorr ? 78 : 58, origin: selfOrArchive, corroborated: isCorr, data: { first: n.first, last: n.last } });
    }
    for (const h of handles.slice(0, 3)) {
      cands.push({ type: "username", value: h.handle, relation: "معرّف سابق/بديل في لقطات الأرشيف", confidence: isCorr ? 80 : 56, origin: selfOrArchive, corroborated: isCorr, data: { first: h.first, last: h.last } });
    }
    for (const b of bios.slice(0, 3)) {
      cands.push(...textCandidates(b.bio, isCorr ? 80 : 60, selfOrArchive, "سيرة تاريخية في الأرشيف"));
    }
    const emails = [...new Set(snaps.flatMap((s) => s.emails))];
    // بيانات الملف المؤرشف للحساب المؤكَّد تُعدّ من الحساب نفسه (origin link/self) لا من الأرشيف العام
    for (const e of emails.slice(0, 6)) cands.push({ type: "email", value: e, relation: "بريد في لقطة أرشيفية للملف", confidence: 60, origin: isCorr ? "link" : "archive", corroborated: isCorr });
    const socialSeen = new Set<string>();
    for (const s of snaps) {
      for (const sc of s.socials) {
        const k = `${sc.type}:${sc.value.toLowerCase()}`;
        if (socialSeen.has(k) || (sc.type === type && sc.value.toLowerCase() === ownHandle)) continue;
        socialSeen.add(k);
        cands.push({ type: sc.type, value: sc.value, label: sc.platform, relation: "حساب مذكور في لقطة أرشيفية", confidence: 60, origin: isCorr ? "link" : "archive", corroborated: isCorr, data: { platform: sc.platform, url: sc.url } });
        if (socialSeen.size >= 10) break;
      }
    }
    if (ctx.opts.scope.collect.media) {
      const mediaSeen = new Set<string>();
      for (const s of snaps) {
        for (const im of s.images) {
          if (mediaSeen.size >= 15) break;
          const k = im.split("?")[0];
          if (mediaSeen.has(k)) continue;
          mediaSeen.add(k);
          cands.push({ type: "image", value: im, label: `وسائط من لقطة ${s.at?.slice(0, 10) ?? ""}`, relation: "وسائط في لقطة أرشيفية للحساب", confidence: 60, origin: selfOrArchive, corroborated: isCorr, terminal: true, data: { kind: "media", archived: true, source: s.archive } });
        }
      }
    }
    for (const c of clusters.slice(0, 6)) {
      cands.push({
        type: "image",
        value: c.url,
        label: `صورة ملف تاريخية (${c.first?.slice(0, 10) ?? "?"} → ${c.last?.slice(0, 10) ?? "?"})`,
        relation: "صورة ملف في الأرشيف (بصمة dHash متميّزة)",
        confidence: isCorr ? 84 : 62,
        origin: selfOrArchive,
        corroborated: isCorr,
        terminal: true,
        data: { kind: "avatar", archived: true, dhash: c.dhash, count: c.count },
      });
    }

    const timeline = snaps.map((s) => ({
      at: s.at,
      archive: s.archive,
      name: s.name,
      handle: s.handle,
      followers: s.followers,
      following: s.following,
      posts: s.posts,
      avatar: s.avatar ? s.avatar.split("?")[0] : null,
      bio: s.bio.slice(0, 180),
    }));

    return ok(
      {
        platform,
        handle: ownHandle,
        url: ownUrl,
        snapshots_total: rows.length,
        sampled: snaps.length,
        first_seen: isoTs(rows[0].ts),
        last_seen: isoTs(rows[rows.length - 1].ts),
        names: names.map((n) => n.name),
        name_history: names,
        handles: handles.map((h) => h.handle),
        handle_history: handles,
        bios: bios.map((b) => b.bio),
        follower_trend: followerTrend,
        following_trend: snaps.filter((s) => s.following != null).map((s) => ({ at: s.at, following: s.following })),
        avatar_clusters: clusters,
        timeline: timeline.slice(-40),
        corroborated: isCorr,
        note: isCorr
          ? "اللقطات تخص المعرّف نفسه المؤكَّد؛ الأسماء والمعرّفات السابقة تُعدّ من سلسلة الهوية نفسها."
          : "اللقطات تخص معرّفاً غير مؤكّد بعد؛ البيانات مُعزولة كأدلة أرشيفية.",
      },
      dedupeCandidates(cands),
      { engine: "wayback-profile" },
    );
  },
};

/* =============================== 3. محوّل الاسم إلى معرّفات محتملة =============================== */

const namePivot: ModuleDef = {
  id: "name_pivot",
  name: "محوّل الاسم إلى معرّفات (بحث GitHub وBluesky + اشتقاق المعرّفات المحتملة)",
  category: "identity",
  accepts: ["name"],
  description:
    "يبحث عن الاسم الكامل في فهارس GitHub وBluesky (تطابق تام لاسم العرض) ويشتق معرّفات محتملة (firstlast، first.last …) ويتحقق من وجودها. النتائج مرشّحات تشابه أسماء لا تُعدّ تأكيداً.",
  async run(ctx) {
    const full = ctx.entity.value.trim().replace(/\s+/g, " ");
    if (full.split(" ").length < 2) return ok({ skipped: "يتطلب اسماً ثنائياً فأكثر" }, [], { engine: "name-pivot" });
    const parts = full.toLowerCase().split(" ");
    const latin = /^[a-z][a-z .'-]*$/i.test(full);
    const first = parts[0].replace(/[^a-z]/g, "");
    const last = parts[parts.length - 1].replace(/[^a-z]/g, "");
    const variants =
      latin && first.length >= 2 && last.length >= 2
        ? [...new Set([`${first}${last}`, `${first}.${last}`, `${first}_${last}`, `${first}-${last}`, `${first[0]}${last}`, `${first}${last[0]}`])].slice(0, 6)
        : [];

    const [gh, bsky] = await Promise.all([
      getJson<{ items?: { login: string }[] }>(`https://api.github.com/search/users?q=${encodeURIComponent(`fullname:"${full}"`)}&per_page=10`, {
        headers: ghHeaders(ctx.keys),
        signal: ctx.signal,
        trusted: true,
        timeout: 10000,
      }).catch(() => null),
      getJson<{ actors?: { handle: string; displayName?: string; avatar?: string }[] }>(
        `https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?q=${encodeURIComponent(full)}&limit=15`,
        { signal: ctx.signal, trusted: true, timeout: 10000 },
      ).catch(() => null),
    ]);

    const variantHits = await pool(variants.slice(0, 4), 2, async (v) => {
      const r = await getJson<{ login?: string; name?: string | null; avatar_url?: string }>(`https://api.github.com/users/${encodeURIComponent(v)}`, {
        headers: ghHeaders(ctx.keys),
        signal: ctx.signal,
        trusted: true,
        timeout: 8000,
      }).catch(() => null);
      if (r?.status !== 200 || !r.data?.login) return null;
      return { variant: v, login: r.data.login, name: r.data.name ?? "", avatar: r.data.avatar_url ?? "" };
    });
    const hits = variantHits.filter((x): x is NonNullable<typeof x> => x !== null);

    const cands: Candidate[] = [];
    for (const it of (gh?.data?.items ?? []).slice(0, 6)) {
      cands.push({ type: "github_account", value: it.login, relation: "اسم مطابق في بحث GitHub", confidence: 56, origin: "handle_match", data: { via: "fullname-search" } });
    }
    for (const a of bsky?.data?.actors ?? []) {
      if (a.displayName && normName(a.displayName) === normName(full) && a.handle && !a.handle.endsWith(".invalid")) {
        cands.push({
          type: "bluesky_account",
          value: a.handle.toLowerCase(),
          relation: "اسم عرض مطابق تماماً على Bluesky",
          confidence: 58,
          origin: "handle_match",
          data: { displayName: a.displayName, avatar: a.avatar ?? null },
        });
      }
    }
    for (const h of hits) {
      const exact = normName(h.name) === normName(full);
      cands.push({
        type: "github_account",
        value: h.login,
        relation: exact ? "معرّف مشتق من الاسم + اسم مطابق" : "معرّف مشتق من الاسم (دون تأكيد الاسم)",
        confidence: exact ? 66 : 44,
        origin: "handle_match",
        data: { variant: h.variant, displayName: h.name, avatar: h.avatar, name_exact: exact },
      });
    }

    return ok(
      {
        full_name: full,
        latin,
        variants,
        github_search_hits: (gh?.data?.items ?? []).map((i) => i.login),
        bluesky_exact: (bsky?.data?.actors ?? []).filter((a) => a.displayName && normName(a.displayName) === normName(full)).map((a) => a.handle),
        variant_hits: hits.map((h) => ({ variant: h.variant, login: h.login, name: h.name, name_exact: normName(h.name) === normName(full) })),
        note: "مطابقة الاسم وحدها لا تكفي للتأكيد؛ راجع القرائن المتقاطعة في تقرير الهوية.",
      },
      dedupeCandidates(cands),
      { engine: "github-search+bsky-search" },
    );
  },
};

export const NETWORK_MODULES: ModuleDef[] = [followersGraph, profileHistory, namePivot];
export { entityUrl, safeStr, looksLikeRealName };
