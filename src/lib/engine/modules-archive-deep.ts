import { gunzipSync } from "node:zlib";
import { classifyUrl } from "@/lib/detect";
import { dedupeCandidates, isSharedPlatformHost, profileUrlFor, textCandidates, urlToCandidate } from "./helpers";
import { archiveHttp, waybackLink } from "./modules-web";
import { fail, ok, type Candidate, type ModuleCtx, type ModuleDef } from "./types";
import {
  dHashDistance,
  extractCryptoAddresses,
  extractEmails,
  extractHandles,
  extractPhones,
  fetchAvatarDhash,
  getJson,
  hostOf,
  http,
  isBoilerplate,
  isValidExtractedEmail,
  looksLikeRealName,
  parsePage,
  pool,
  safeStr,
} from "./util";

function isUnverifiedCollision(ctx: ModuleCtx): boolean {
  if ((ctx.entity.confidence ?? 0) >= (ctx.opts.verifiedThreshold ?? 68)) return false;
  if ([...(ctx.seedHandles ?? [])].some((s) => s && String(ctx.entity.value ?? "").toLowerCase().includes(s.toLowerCase()))) return false;
  return ctx.entity.depth > 0 && ctx.entity.data?.origin === "handle_match" && ctx.entity.data?.corroborated === false && !ctx.entity.data?.manual_run;
}

const isoTs = (ts: string): string | null => {
  const d = new Date(`${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}T${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** استعلام CDX مع ترقيم الصفحات (يجلب حتى ~2000 رابط فريد) */
async function cdxPaged(target: string, signal: AbortSignal, maxPages = 2, perPage = 600, matchType?: string): Promise<{ ts: string; orig: string }[]> {
  const out: { ts: string; orig: string }[] = [];
  for (let page = 0; page < maxPages; page++) {
    const p = new URLSearchParams({
      url: target,
      output: "json",
      fl: "timestamp,original,statuscode,mimetype",
      // تجميع شهري: يحافظ على الخط الزمني للقطات بدل دمج كل لقطات الرابط الواحد في صف واحد
      collapse: "timestamp:6",
      limit: String(perPage),
      page: String(page),
    });
    if (matchType) p.set("matchType", matchType);
    p.append("filter", "statuscode:200");
    const r = await archiveHttp(`https://web.archive.org/cdx/search/cdx?${p}`, { timeout: 25000, signal, maxBytes: 4_000_000, retries: 2 }).catch(() => null);
    if (!r?.ok || !r.text || r.text.includes("Temporarily Offline")) break;
    let arr: string[][] = [];
    try {
      arr = JSON.parse(r.text);
    } catch {
      break;
    }
    const rows = arr.slice(1).map((x) => ({ ts: x[0], orig: x[1] }));
    out.push(...rows);
    if (rows.length < perPage) break;
  }
  return out;
}

/** جلب سجل WARC واحد من CommonCrawl عبر طلب Range وفك ضغطه واستخراج جسم HTTP */
async function fetchWarcBody(filename: string, offset: number, length: number, signal?: AbortSignal): Promise<string | null> {
  try {
    const r = await http(`https://data.commoncrawl.org/${filename}`, {
      timeout: 20000,
      signal,
      trusted: true,
      maxBytes: length + 2000,
      headers: { Range: `bytes=${offset}-${offset + length - 1}` },
    });
    if (!r.ok || !r.bytes?.length) return null;
    let raw: Buffer;
    try {
      raw = gunzipSync(Buffer.from(r.bytes));
    } catch {
      raw = Buffer.from(r.bytes);
    }
    const text = raw.toString("utf-8");
    const httpIdx = text.indexOf("HTTP/1.");
    if (httpIdx === -1) return null;
    const end = text.indexOf("\r\n\r\n", httpIdx);
    const altEnd = text.indexOf("\n\n", httpIdx);
    const bodyStart = end !== -1 ? end + 4 : altEnd !== -1 ? altEnd + 2 : -1;
    if (bodyStart === -1) return null;
    return text.slice(bodyStart);
  } catch {
    return null;
  }
}

interface CcRecord {
  url: string;
  timestamp: string;
  filename: string;
  offset: number;
  length: number;
  mime?: string;
}

async function ccQuery(target: string, signal: AbortSignal): Promise<CcRecord[]> {
  try {
    const info = await getJson<{ id?: string; "cdx-api"?: string }[]>("https://index.commoncrawl.org/collinfo.json", { signal, trusted: true, timeout: 9000 }).catch(() => null);
    const api = info?.data?.[0]?.["cdx-api"];
    if (!api) return [];
    const r = await http(`${api}?url=${encodeURIComponent(target)}*&output=json&matchType=domain&collapse=urlkey&limit=25&filter=status:200`, {
      timeout: 15000,
      signal,
      trusted: true,
      maxBytes: 600_000,
    });
    if (!r.ok || !r.text) return [];
    const out: CcRecord[] = [];
    for (const line of r.text.trim().split(/\r?\n/)) {
      if (!line) continue;
      try {
        const j = JSON.parse(line) as { url?: string; timestamp?: string; filename?: string; offset?: string; length?: string; mimetype?: string };
        if (!j.url || !j.filename) continue;
        out.push({ url: j.url, timestamp: j.timestamp ?? "", filename: j.filename, offset: Number(j.offset ?? 0), length: Number(j.length ?? 0), mime: j.mimetype });
      } catch {
        /* ignore */
      }
    }
    return out;
  } catch {
    return [];
  }
}

const HANDLE_PATH_RE = /\/(?:@|user\/|users\/|profile\/|u\/|member\/|people\/|channel\/|c\/)([A-Za-z0-9_.\-]{2,32})(?:\/|$)/gi;
const INTERESTING_RE = /(\/admin|\/login|\/api\/|\/\.git|\/\.env|\/wp-admin|\/wp-login|\/backup|\/config|\/debug|\/test|\/dev\/|\/staging|\/old\/|\/archive\/|\.sql$|\.zip$|\.bak$|\/sitemap|\/robots\.txt|\/security\.txt)/i;
const MEDIA_EXT_RE = /\.(?:jpe?g|png|gif|webp|avif|bmp)(?:\?|$)/i;

function mineUrls(urls: string[], ctx: ModuleCtx, cands: Candidate[], data: Record<string, unknown>) {
  const handles = new Set<string>();
  const emails = new Set<string>();
  const interesting: string[] = [];
  const media: string[] = [];
  const domains = new Set<string>();
  for (const u of urls) {
    for (const m of u.matchAll(HANDLE_PATH_RE)) {
      const h = m[1];
      if (/^(home|search|share|intent|i|hashtag|explore|settings|login|signup|messages|notifications|tos|privacy|status|compose|about|en|ar|account|oauth|download|jobs|help|rules|p|reel|reels|explore|stories|about|developer|legal|direct|tv|web|data|popular|directory|em|challenge|api|graphql|static|scontent|watch|results|feed|playlist|shorts|live|gaming|music|premium|t|howyoutubeworks|creators|ads|sharer|dialog|plugins|tr|policies|pages|groups|events|marketplace|photo|photos|hashtag|public|business|privacy|friends|bookmarks|memories|joinchat|addstickers|proxy|socks|iv|c|s|blog|apps|faq|contact|features|pricing|join|topics|orgs|sponsors|marketplace|collections|trending|enterprise|security|site|apps|readme|team|pulls|issues|new|events|codespaces|copilot|solutions|resources|partners|pin|search|ideas|today|directory|videos|settings|downloads|turbo|subs|wallet|login|register|pricing|brand|portals|terms|tariffs|auth|en|ru|home|top|latest|videos|podcasts|tags|enter|t|explore|users|groups|projects|help|about|sales|solutions|topics|org|repo|docs|assets|models|datasets|spaces|tasks|organizations|posts|papers|collections|chat|enterprise|settings|features|pro|try|build|admin|support|open|substack)$/i.test(h)) continue;
      handles.add(h);
    }
    for (const e of extractEmails(u)) emails.add(e);
    if (INTERESTING_RE.test(u)) interesting.push(u);
    if (MEDIA_EXT_RE.test(u)) media.push(u);
    const h = hostOf(u);
    if (h) domains.add(h);
  }
  data.mined = {
    unique_urls: urls.length,
    handles_found: [...handles].slice(0, 40),
    interesting_paths: interesting.slice(0, 30),
    media_urls: media.slice(0, 40),
    domains_seen: [...domains].slice(0, 30),
  };
  const isCorr = ctx.entity.depth === 0 || ctx.entity.data?.corroborated === true;
  for (const h of [...handles].slice(0, 12)) {
    cands.push({ type: "username", value: h, relation: "معرّف مستخرج من مسار مؤرشف", confidence: isCorr ? 62 : 46, origin: isCorr ? "link" : "archive", corroborated: isCorr });
  }
  for (const e of [...emails].slice(0, 8)) {
    cands.push({ type: "email", value: e, relation: "بريد في رابط مؤرشف", confidence: 56, origin: "archive" });
  }
  for (const u of interesting.slice(0, 10)) {
    cands.push({ type: "url", value: u, label: "مسار حساس مؤرشف", relation: "مسار حساس في الأرشيف", confidence: 50, origin: "archive", terminal: true, data: { archived: true } });
  }
  for (const d of [...domains].slice(0, 8)) {
    if (d !== hostOf(ctx.entity.value) && !d.endsWith(`.${hostOf(ctx.entity.value)}`)) {
      cands.push({ type: "domain", value: d, relation: "نطاق ظهر في أرشيف الهدف", confidence: 40, origin: "archive", terminal: true });
    }
  }
  return { handles, emails, interesting, media };
}

const archiveDeep: ModuleDef = {
  id: "archive_deep",
  name: "التنقيب العميق في الأرشيف (Wayback · URLScan · CommonCrawl WARC · robots.txt · Archive.today)",
  category: "archive",
  accepts: ["domain", "url", "x_account", "tiktok_account", "username", "github_account", "account"],
  collect: "archive",
  description:
    "تنقيب متعدد المصادر في أرشيفات الويب: تعداد كل الروابط المؤرشفة (Wayback CDX بترقيم)، استخراج المعرّفات والبريد والمسارات الحساسة من المسارات، تحليل robots.txt التاريخي، جلب سجلات WARC من CommonCrawl، بيانات URLScan الكاملة، والتحقق من Archive.today — مع استخراج نصوص ووسائط من اللقطات.",
  async run(ctx) {
    if (isUnverifiedCollision(ctx)) return ok({ skipped: "حساب غير مؤكّد الارتباط" }, [], { engine: "archive-deep" });
    const { type, value } = ctx.entity;
    // ضمن مهلة الوحدة (90ث على Vercel) مع هامش للحفظ — تجاوزها يُضيّع كل ما جُمع
    const deadline = Date.now() + Math.max(20_000, Math.min(110_000, (ctx.opts.moduleTimeoutSec - 15) * 1000));
    const isCorr = ctx.entity.depth === 0 || ctx.entity.data?.corroborated === true;
    const cands: Candidate[] = [];
    const data: Record<string, any> = { target: value, type };

    // أهداف الاستعلام
    // رابط على منصة مشتركة (soundcloud.com/x): الهدف هو الصفحة لا نطاق المنصة كله.
    // جذر موقع مستقل على استضافة مشتركة (x.vercel.app) يبقى هدفاً كاملاً.
    const urlHost = type === "url" ? hostOf(value) : "";
    const hasPath = /^https?:\/\/[^/?#]+\/[^?#]/i.test(value);
    const sharedHost = Boolean(urlHost && hasPath && isSharedPlatformHost(urlHost));
    const host = type === "domain" ? value : sharedHost ? "" : urlHost;
    const profileUrl = profileUrlFor(type, value) ?? (type === "url" ? value : null);
    const cdxTargets: string[] = [];
    if (type === "domain") cdxTargets.push(value);
    else if (type === "url" && host) cdxTargets.push(host);
    else if (profileUrl) cdxTargets.push(profileUrl.replace(/^https?:\/\//, "").replace(/\/+$/, ""));
    if (type === "x_account") cdxTargets.push(`twitter.com/${value}`);
    if (type === "username") cdxTargets.push(`twitter.com/${value}`, `github.com/${value}`);

    // 1) Wayback CDX بترقيم (متوازٍ) — النطاقات تُعدَّد بكل روابطها الفرعية
    const cdxResults = await Promise.all(
      cdxTargets.map(async (t) => {
        try {
          const isDomainTarget = type === "domain" || (type === "url" && !t.includes("/"));
          return { t, rows: await cdxPaged(t, ctx.signal, 2, 600, isDomainTarget ? "domain" : undefined) };
        } catch (e) {
          return { t, rows: [] as { ts: string; orig: string }[], err: e instanceof Error ? e.message : "فشل" };
        }
      }),
    );
    const allRows = cdxResults.flatMap((r) => r.rows);
    const uniqueUrls = [...new Set(allRows.map((r) => r.orig))];
    data.wayback = {
      targets: cdxResults.map((r) => ({ target: r.t, count: r.rows.length, error: "err" in r ? r.err : undefined })),
      total_snapshots: allRows.length,
      unique_urls: uniqueUrls.length,
      first_seen: allRows.length ? isoTs(allRows.sort((a, b) => a.ts.localeCompare(b.ts))[0].ts) : null,
      last_seen: allRows.length ? isoTs(allRows.sort((a, b) => b.ts.localeCompare(a.ts))[0].ts) : null,
    };
    const mined = mineUrls(uniqueUrls, ctx, cands, data);

    // 2) التنقيب في robots.txt التاريخي
    if (host && Date.now() < deadline) {
      try {
        const rbRows = await cdxPaged(`${host}/robots.txt`, ctx.signal, 1, 10);
        if (rbRows.length) {
          const earliest = rbRows.sort((a, b) => a.ts.localeCompare(b.ts))[0];
          const snap = await archiveHttp(waybackLink(earliest.ts, earliest.orig, "id_"), { timeout: 12000, signal: ctx.signal, maxBytes: 120_000, retries: 1 }).catch(() => null);
          if (snap?.ok) {
            const disallows = [...snap.text.matchAll(/^Disallow:\s*(\/\S*)/gim)].map((m) => m[1]).filter((p) => p !== "/");
            const sitemaps = [...snap.text.matchAll(/^Sitemap:\s*(\S+)/gim)].map((m) => m[1]);
            data.robots_txt = { snapshot: waybackLink(earliest.ts, earliest.orig), at: isoTs(earliest.ts), disallow_paths: disallows.slice(0, 25), sitemaps: sitemaps.slice(0, 5) };
            // التحقق من أرشفة المسارات المحظورة
            const archivedPaths: string[] = [];
            await pool(disallows.slice(0, 8), 3, async (p) => {
              const chk = await cdxPaged(`${host}${p}`, ctx.signal, 1, 1).catch(() => []);
              if (chk.length) archivedPaths.push(p);
            });
            data.robots_txt.archived_hidden_paths = archivedPaths;
            for (const p of archivedPaths.slice(0, 6)) {
              cands.push({ type: "url", value: `https://${host}${p}`, label: "مسار محظور في robots.txt ومؤرشف", relation: "مسار مخفي مؤرشف", confidence: 54, origin: "archive", terminal: true, data: { archived: true } });
            }
          }
        }
      } catch {
        /* ignore */
      }
    }

    // 3) URLScan: بحث + محاولة النتيجة الكاملة
    if (host && Date.now() < deadline) {
      try {
        const us = await getJson<{
          results?: {
            result?: string;
            task?: { url?: string; time?: string };
            page?: { url?: string; ip?: string; asnname?: string; server?: string; title?: string; domain?: string };
            screenshot?: string;
          }[];
        }>(`https://urlscan.io/api/v1/search/?q=${encodeURIComponent(`domain:${host}`)}&size=10`, { signal: ctx.signal, trusted: true, timeout: 12000 });
        const usResults = us.data?.results ?? [];
        if (usResults.length) {
          data.urlscan = {
            scans: usResults.map((r) => ({ at: r.task?.time ?? null, url: r.page?.url ?? r.task?.url ?? "", ip: r.page?.ip ?? null, asn: r.page?.asnname ?? null, server: r.page?.server ?? null, title: r.page?.title ?? "" })),
          };
          for (const r of usResults.slice(0, 3)) {
            if (r.page?.ip) cands.push({ type: "ip", value: r.page.ip, relation: "IP ظهر في فحص URLScan", confidence: 52, origin: "infra", terminal: true });
            if (r.page?.domain && r.page.domain !== host && !r.page.domain.endsWith(`.${host}`)) {
              cands.push({ type: "domain", value: r.page.domain, relation: "نطاق في فحص URLScan", confidence: 42, origin: "archive", terminal: true });
            }
          }
          // النتيجة الكاملة (DOM + روابط + طلبات) إن توفرت
          const first = usResults[0];
          if (first?.result && Date.now() < deadline) {
            const full = await getJson<{
              data?: { dom?: string; links?: { url?: string; href?: string }[]; requests?: { request?: { url?: string } }[] };
              page?: { ip?: string; asnname?: string };
            }>(first.result, { signal: ctx.signal, trusted: true, timeout: 15000 }).catch(() => null);
            const fullData = full?.data?.data;
            if (fullData?.dom) {
              const pg = parsePage(fullData.dom, first.page?.url ?? `https://${host}`);
              data.urlscan.full = {
                dom_chars: fullData.dom.length,
                links: (fullData.links ?? []).length,
                requests: (fullData.requests ?? []).length,
                emails: pg.emails.slice(0, 8),
                socials: pg.socials.slice(0, 10),
              };
              for (const e of pg.emails.slice(0, 5)) cands.push({ type: "email", value: e, relation: "بريد في DOM فحص URLScan", confidence: 56, origin: "archive" });
              for (const s of pg.socials.slice(0, 8)) {
                cands.push({ type: s.type, value: s.value, label: s.platform, relation: "حساب في فحص URLScan", confidence: 56, origin: "archive", data: { platform: s.platform, url: s.url } });
              }
            }
          }
        }
      } catch {
        /* ignore */
      }
    }

    // 4) CommonCrawl: فهرس + سجلات WARC (مصدر مستقل تماماً عن Wayback)
    if (host && Date.now() < deadline) {
      const ccRecords = await ccQuery(host, ctx.signal);
      if (ccRecords.length) {
        data.commoncrawl = { records: ccRecords.length, sample_urls: ccRecords.slice(0, 10).map((r) => r.url) };
        const htmlRecs = ccRecords.filter((r) => /html/.test(r.mime ?? "") || /\.html?$/.test(r.url)).slice(0, 3);
        const bodies = await pool(htmlRecs, 2, async (r) => {
          if (Date.now() > deadline) return null;
          const body = await fetchWarcBody(r.filename, r.offset, r.length, ctx.signal);
          if (!body) return null;
          const pg = parsePage(body, r.url);
          return { url: r.url, at: r.timestamp, title: pg.title, emails: pg.emails, phones: pg.phones, socials: pg.socials, images: pg.images.slice(0, 6), text: pg.text.slice(0, 1500) };
        });
        const good = bodies.filter(Boolean) as NonNullable<(typeof bodies)[number]>[];
        if (good.length) {
          data.commoncrawl.pages = good.map((g) => ({ url: g.url, at: g.at, title: g.title, emails: g.emails, socials: g.socials.map((s) => `${s.platform}:${s.value}`) }));
          for (const g of good) {
            for (const e of g.emails.slice(0, 4)) cands.push({ type: "email", value: e, relation: "بريد في صفحة CommonCrawl", confidence: 58, origin: "archive" });
            for (const p of g.phones.slice(0, 3)) cands.push({ type: "phone", value: p, relation: "هاتف في صفحة CommonCrawl", confidence: 54, origin: "archive" });
            for (const s of g.socials.slice(0, 6)) {
              cands.push({ type: s.type, value: s.value, label: s.platform, relation: "حساب في صفحة CommonCrawl", confidence: 58, origin: "archive", data: { platform: s.platform, url: s.url } });
            }
            if (ctx.opts.scope.collect.media) {
              for (const im of g.images.slice(0, 4)) {
                cands.push({ type: "image", value: im, label: "وسائط CommonCrawl", relation: "وسائط في أرشيف CommonCrawl", confidence: 56, origin: "archive", terminal: true, data: { kind: "media", archived: true } });
              }
            }
          }
        }
      }
    }

    // 5) Archive.today (تحقق سريع)
    if (profileUrl && Date.now() < deadline) {
      try {
        const at = await http(`https://archive.ph/newest/${profileUrl}`, { timeout: 10000, signal: ctx.signal, trusted: true, maxBytes: 50_000 }).catch(() => null);
        if (at?.ok && /archive\.(ph|today|md|vn|fo|li)\/[a-z0-9]{5,}$/i.test(at.url)) {
          data.archive_today = { latest: at.url };
          cands.push({ type: "url", value: at.url, label: "أحدث لقطة في Archive.today", relation: "لقطة Archive.today", confidence: 58, origin: "archive", terminal: true, data: { archived: true } });
        }
      } catch {
        /* ignore */
      }
    }

    // 6) التنقيب العميق في اللقطات: نصوص كاملة + مقارنة الأقدم بالأحدث
    if (allRows.length && Date.now() < deadline) {
      const sorted = [...allRows].sort((a, b) => a.ts.localeCompare(b.ts));
      const n = ctx.entity.depth === 0 ? (ctx.opts.deepArchive ? 7 : 4) : 3;
      const pickIdx = new Set<number>([0, sorted.length - 1, Math.floor(sorted.length / 2)]);
      for (let i = 0; i < n; i++) pickIdx.add(Math.floor((i * (sorted.length - 1)) / Math.max(1, n - 1)));
      const picks = [...pickIdx].map((i) => sorted[i]).filter(Boolean);
      const pages = await pool(picks, 3, async (r) => {
        if (Date.now() > deadline) return null;
        const snap = await archiveHttp(waybackLink(r.ts, r.orig, "id_"), { timeout: 15000, signal: ctx.signal, maxBytes: 1_200_000, retries: 1 }).catch(() => null);
        if (!snap?.ok || !snap.text) return null;
        const pg = parsePage(snap.text, r.orig);
        return {
          at: isoTs(r.ts),
          archive: waybackLink(r.ts, r.orig),
          title: pg.title,
          text: pg.text,
          emails: pg.emails,
          phones: pg.phones,
          socials: pg.socials,
          images: pg.images.slice(0, 8),
          links: pg.links.slice(0, 40),
        };
      });
      const good = pages.filter(Boolean) as NonNullable<(typeof pages)[number]>[];
      good.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
      if (good.length) {
        data.deep_harvest = {
          pages: good.map((g) => ({ at: g.at, archive: g.archive, title: g.title, text_chars: g.text.length, emails: g.emails, images: g.images.length, links: g.links.length })),
        };
        // مقارنة الأقدم بالأحدث: ما أُضيف وما أُزيل
        const first = good[0];
        const last = good[good.length - 1];
        if (first !== last) {
          const emailsAdded = last.emails.filter((e) => !first.emails.includes(e));
          const emailsRemoved = first.emails.filter((e) => !last.emails.includes(e));
          const phonesAdded = last.phones.filter((p) => !first.phones.includes(p));
          const handlesAdded = last.socials.filter((s) => !first.socials.some((x) => x.value.toLowerCase() === s.value.toLowerCase()));
          data.deep_harvest.diff = { emails_added: emailsAdded, emails_removed: emailsRemoved, phones_added: phonesAdded, accounts_added: handlesAdded.map((s) => `${s.platform}:${s.value}`) };
          for (const e of emailsAdded.slice(0, 4)) cands.push({ type: "email", value: e, relation: "بريد أُضيف لاحقاً في الأرشيف", confidence: 60, origin: "archive" });
          for (const s of handlesAdded.slice(0, 6)) {
            cands.push({ type: s.type, value: s.value, label: s.platform, relation: "حساب أُضيف لاحقاً في الأرشيف", confidence: 60, origin: "archive", data: { platform: s.platform, url: s.url } });
          }
        }
        for (const g of good) {
          for (const e of g.emails.slice(0, 4)) cands.push({ type: "email", value: e, relation: "بريد في لقطة عميقة", confidence: 56, origin: "archive" });
          for (const p of g.phones.slice(0, 3)) cands.push({ type: "phone", value: p, relation: "هاتف في لقطة عميقة", confidence: 52, origin: "archive" });
          if (ctx.opts.scope.collect.media) {
            for (const im of g.images.slice(0, 5)) {
              cands.push({ type: "image", value: im, label: `وسائط لقطة ${g.at?.slice(0, 10) ?? ""}`, relation: "وسائط في لقطة عميقة", confidence: 56, origin: "archive", terminal: true, data: { kind: "media", archived: true, source: g.archive } });
            }
          }
        }
      }
    }

    // 7) تنقيب الوسائط في CDX (صور النطاق) + مطابقة بصرية
    if (host && ctx.opts.scope.collect.media && Date.now() < deadline) {
      try {
        const p = new URLSearchParams({
          url: `${host}/*`,
          output: "json",
          fl: "timestamp,original",
          limit: "60",
          collapse: "urlkey",
        });
        p.set("matchType", "domain");
        p.append("filter", "mimetype:image/jpeg");
        p.append("filter", "mimetype:image/png");
        p.append("filter", "mimetype:image/gif");
        p.append("filter", "mimetype:image/webp");
        const r = await archiveHttp(`https://web.archive.org/cdx/search/cdx?${p}`, { timeout: 20000, signal: ctx.signal, maxBytes: 1_000_000, retries: 1 }).catch(() => null);
        if (r?.ok && r.text && !r.text.includes("Temporarily Offline")) {
          let arr: string[][] = [];
          try {
            arr = JSON.parse(r.text);
          } catch {
            arr = [];
          }
          const imgUrls = arr.slice(1).map((x) => x[1]).filter((u) => MEDIA_EXT_RE.test(u) && !/logo|icon|sprite|pixel|tracking|badge/i.test(u)).slice(0, 12);
          data.media_mining = { archived_images: imgUrls.length, sample: imgUrls.slice(0, 10) };
          const hashes = await pool(imgUrls.slice(0, 6), 2, (u) => fetchAvatarDhash(u, ctx.signal));
          imgUrls.slice(0, 6).forEach((u, i) => {
            cands.push({
              type: "image",
              value: u,
              label: "صورة مؤرشفة من النطاق",
              relation: "وسائط النطاق في الأرشيف",
              confidence: 56,
              origin: "archive",
              terminal: true,
              data: { kind: "media", archived: true, dhash: hashes[i] ?? undefined },
            });
          });
        }
      } catch {
        /* ignore */
      }
    }

    if (!allRows.length && !data.urlscan && !data.commoncrawl && !data.archive_today) {
      return fail("لم تُعثر على أي أثر أرشيفي لهذا الهدف في أي مصدر", data);
    }

    return ok(
      {
        ...data,
        corroborated: isCorr,
        note: "التنقيب العميق: تعداد شامل للروابط المؤرشفة + استخراج المعرّفات والبريد والمسارات الحساسة + robots.txt التاريخي + مصادر مستقلة (URLScan/CommonCrawl/Archive.today).",
      },
      dedupeCandidates(cands),
      { engine: "wayback-cdx+urlscan+commoncrawl+archive.today" },
    );
  },
};

export const ARCHIVE_DEEP_MODULES: ModuleDef[] = [archiveDeep];
export { classifyUrl, extractCryptoAddresses, extractHandles, extractPhones, isValidExtractedEmail, looksLikeRealName, safeStr, textCandidates, urlToCandidate, dHashDistance };
