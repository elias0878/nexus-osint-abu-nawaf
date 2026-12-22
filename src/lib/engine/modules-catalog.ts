// وحدات الكتالوج — الدفعة 1 (هوية · بريد · هاتف · بحث · Reddit)
// #2/#11 WhatsMyName/Blackbird · #29 Holehe · #30 Mailcat · #37 PhoneInfoga · #57 ddgs · #27/#59 SearXNG · #72 Reddit JSON
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import * as cheerio from "cheerio";
import wmnBundled from "./data/wmn-data.json";
import { classifyUrl } from "@/lib/detect";
import { decodeEntities } from "@/lib/format";
import { dedupeCandidates, isNoiseValue, mineTextCandidates, textCandidates, urlToCandidate } from "./helpers";
import { fail, ok, type Candidate, type ModuleDef, type ModuleOutput } from "./types";
import { getJson, handleEntropy, hitRelevance, hostOf, http, pool } from "./util";
import { isEngineBlocked, tripEngine } from "./search-engines";

/* =============================== #2/#11 WhatsMyName (Blackbird engine) =============================== */

interface WmnSite {
  name: string;
  uri_check: string;
  uri_pretty?: string;
  e_code: number;
  e_string: string;
  m_code?: number;
  m_string?: string;
  cat: string;
  post_body?: string;
  headers?: Record<string, string>;
}

let wmnCache: { at: number; sites: WmnSite[]; source: string } | null = null;

async function loadWmn(signal?: AbortSignal): Promise<{ sites: WmnSite[]; source: string }> {
  if (wmnCache && Date.now() - wmnCache.at < 24 * 3600_000) return wmnCache;
  try {
    const r = await getJson<{ sites?: WmnSite[] }>("https://raw.githubusercontent.com/WebBreacher/WhatsMyName/main/wmn-data.json", {
      trusted: true,
      timeout: 15000,
      signal,
      maxBytes: 3_000_000,
    });
    if (r.data?.sites?.length) {
      wmnCache = { at: Date.now(), sites: r.data.sites, source: "live (GitHub WhatsMyName)" };
      return wmnCache;
    }
  } catch {
    /* fallback */
  }
  wmnCache = { at: Date.now(), sites: (wmnBundled as { sites: WmnSite[] }).sites, source: "bundled snapshot 2026-11-26" };
  return wmnCache;
}

/** فئات كل مستوى تركيز (P-02: المستوى المُعلن هو نفسه المنفَّذ) */
const WMN_FOCUS_CATS: Record<string, Set<string> | null> = {
  strict: new Set(["social", "coding", "tech", "blog", "video", "music", "art", "images", "business", "gaming", "finance"]),
  balanced: null, // الكل عدا NSFW
  wide: null,
};

const wmnEnum: ModuleDef = {
  id: "wmn_enum",
  name: "WhatsMyName / Blackbird (600+ منصة بلا مفاتيح)",
  category: "username",
  accepts: ["username"],
  description:
    "يفحص اسم المستخدم عبر قائمة مجتمع WhatsMyName (نفس محرّك Blackbird) بشروط e_code/e_string/m_string الدقيقة، مع فلترة NSFW، واحترام مستوى التركيز، واشتقاق البريد المحتمل (نمط Mailcat).",
  async run(ctx) {
    const u = ctx.entity.value.replace(/^@/, "").trim();
    if (!/^[A-Za-z0-9._\-]{2,40}$/.test(u)) return fail("اسم مستخدم غير صالح لهذه الوحدة");
    const focus = ctx.opts.scope.focus;
    const { sites, source } = await loadWmn(ctx.signal);
    const cats = WMN_FOCUS_CATS[focus];
    const list = sites.filter((s) => !/nsfw/i.test(s.cat) && (!cats || cats.has(s.cat)) && s.uri_check?.includes("{account}"));
    ctx.log("info", `wmn_enum: بدء مسح ${list.length} منصة (تركيز ${focus}) — المصدر ${source}`);
    const entropy = handleEntropy(u);
    const hits: { site: string; cat: string; url: string }[] = [];
    let errors = 0;
    let checked = 0;
    await pool(list, 28, async (s) => {
      if (ctx.signal.aborted) return;
      const check = s.uri_check.replace(/\{account\}/g, encodeURIComponent(u));
      try {
        const r = await http(check, {
          method: s.post_body ? "POST" : "GET",
          body: s.post_body ? s.post_body.replace(/\{account\}/g, u) : undefined,
          headers: s.headers,
          timeout: 9000,
          trusted: true,
          maxBytes: 400_000,
          signal: ctx.signal,
        });
        checked++;
        const eOk = r.status === s.e_code && (!s.e_string || r.text.includes(s.e_string));
        const mHit = (s.m_code && r.status === s.m_code && s.m_code !== s.e_code) || (s.m_string && r.text.includes(s.m_string));
        if (eOk && !mHit) {
          hits.push({ site: s.name, cat: s.cat, url: (s.uri_pretty ?? s.uri_check).replace(/\{account\}/g, u) });
        }
      } catch {
        errors++;
      }
    });
    // ثقة متحفّظة: تطابق اسم فقط حتى تؤكّده أدلة متقاطعة
    const base = entropy >= 75 ? 68 : entropy >= 58 ? 58 : 44;
    const allowCands = entropy >= (focus === "strict" ? 72 : focus === "balanced" ? 58 : 45);
    const cands: Candidate[] = [];
    let dotFiltered: string[] | undefined;
    if (allowCands) {
      // صفحات البحث/الأرشفة («ذكر الاسم في…») ليست حسابات — تبقى في بيانات النتيجة فقط
      const isSearchHit = (u: string) => /(advancedsearch|\/search(\.php)?[/?]|[?&](q|query|search)=|wayback\/available|web\.archive\.org\/web\/)/i.test(u);
      // معرّف به نقطة: أغلب المنصات لا تسمح بالنقطة وتُرجع صفحة عامة تُقرأ «موجوداً» (calendly/bugcrowd…) —
      // نقبل فقط المنصات المعروفة بقبول النقطة في المعرّف
      const DOT_OK = /instagram|tiktok|snapchat|pinterest|soundcloud|twitch|threads|vsco|linktree|linktr|beacons|onlyfans|patreon|ko-?fi|medium|tumblr|flickr|spotify|telegram|lichess|chess/i;
      const dotHandle = u.includes(".");
      dotFiltered = dotHandle ? hits.filter((x) => !DOT_OK.test(x.site)).map((x) => x.site) : undefined;
      for (const h of hits.filter((x) => !isSearchHit(x.url) && (!dotHandle || DOT_OK.test(x.site))).slice(0, 40)) {
        const c = urlToCandidate(h.url, base, "handle_match", `WhatsMyName: ${h.site}`, { platform: h.site, category: h.cat, engine: "wmn" });
        // منصة غير معروفة لدى المصنّف: يبقى «حساباً» برابطه الكامل — لا يتحوّل أبداً إلى نطاق المنصة نفسها (streamelements.com…)
        if (c && c.type !== "domain" && c.type !== "url") cands.push(c);
        else if (!isNoiseValue("account", h.url)) cands.push({ type: "account", value: h.url, label: h.site, relation: `WhatsMyName: ${h.site}`, confidence: base, origin: "handle_match", data: { platform: h.site, category: h.cat, url: h.url, engine: "wmn" } });
      }
    }
    // Mailcat (#30): بريد محتمل من اسم المستخدم — للتحقق اليدوي فقط (لا يُضاف ككيان)
    const mailcat = ["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "proton.me", "protonmail.com", "icloud.com", "yandex.com", "mail.ru", "gmx.com", "tutanota.com"].map((d) => `${u.toLowerCase()}@${d}`);
    return ok(
      {
        username: u,
        focus,
        source,
        sites_total: sites.length,
        sites_checked: checked,
        nsfw_filtered: sites.filter((s) => /nsfw/i.test(s.cat)).length,
        found: hits.length,
        dot_handle_filtered: dotFiltered?.length ? { sites: dotFiltered, note: "منصات لا تقبل النقطة في المعرّف — نتيجتها صفحة عامة لا حساب" } : undefined,
        handle_entropy: entropy,
        candidates_emitted: allowCands,
        candidates_note: allowCands ? undefined : "المعرّف شائع لمستوى التركيز الحالي — النتائج بيانات فقط لا كيانات (منع الضجيج E-04)",
        hits,
        errors,
        mailcat_possible_emails: mailcat,
      },
      dedupeCandidates(cands),
      { engine: "whatsmyname" },
    );
  },
};

/* =============================== #29 Holehe-style (قراءة فقط) =============================== */

type Probe = { site: string; run: (email: string, signal: AbortSignal) => Promise<{ used: boolean | null; extra?: Record<string, unknown> }> };

const PROBES: Probe[] = [
  {
    site: "Duolingo",
    async run(e, signal) {
      const r = await getJson<{ users?: { username?: string; name?: string; picture?: string }[] }>(
        `https://www.duolingo.com/2017-06-30/users?email=${encodeURIComponent(e)}&fields=users%7Busername%2Cname%2Cpicture%7D`,
        { trusted: true, timeout: 9000, signal },
      );
      if (!r.data) return { used: null };
      const u = r.data.users?.[0];
      return { used: Boolean(u), extra: u ? { username: u.username, name: u.name } : undefined };
    },
  },
  {
    site: "Firefox Accounts",
    async run(e, signal) {
      const r = await http("https://api.accounts.firefox.com/v1/account/status", {
        method: "POST",
        body: JSON.stringify({ email: e }),
        headers: { "content-type": "application/json" },
        trusted: true,
        timeout: 9000,
        signal,
      });
      try {
        const j = JSON.parse(r.text) as { exists?: boolean };
        return { used: typeof j.exists === "boolean" ? j.exists : null };
      } catch {
        return { used: null };
      }
    },
  },
  {
    site: "Spotify",
    async run(e, signal) {
      const r = await getJson<{ status?: number }>(`https://spclient.wg.spotify.com/signup/public/v1/account?validate=1&email=${encodeURIComponent(e)}`, { trusted: true, timeout: 9000, signal });
      if (!r.data || r.data.status == null) return { used: null };
      return { used: r.data.status === 20 };
    },
  },
  {
    site: "Adobe",
    async run(e, signal) {
      const r = await http("https://auth.services.adobe.com/signin/v2/users/accounts", {
        method: "POST",
        body: JSON.stringify({ username: e, usernameType: "EMAIL" }),
        headers: { "content-type": "application/json", "x-ims-clientid": "adobedotcom2" },
        trusted: true,
        timeout: 9000,
        signal,
      });
      try {
        const j = JSON.parse(r.text) as unknown[];
        return { used: Array.isArray(j) ? j.length > 0 : null };
      } catch {
        return { used: null };
      }
    },
  },
  {
    site: "Microsoft",
    async run(e, signal) {
      const r = await http("https://login.microsoftonline.com/common/GetCredentialType", {
        method: "POST",
        body: JSON.stringify({ Username: e }),
        headers: { "content-type": "application/json" },
        trusted: true,
        timeout: 9000,
        signal,
      });
      try {
        const j = JSON.parse(r.text) as { IfExistsResult?: number; EstsProperties?: { DomainType?: number } };
        if (j.IfExistsResult == null) return { used: null };
        return { used: j.IfExistsResult === 0 || j.IfExistsResult === 6, extra: { result_code: j.IfExistsResult, domain_type: j.EstsProperties?.DomainType } };
      } catch {
        return { used: null };
      }
    },
  },
  {
    site: "WordPress.com",
    async run(e, signal) {
      const r = await http(`https://public-api.wordpress.com/rest/v1.1/users/${encodeURIComponent(e)}/auth-options`, { trusted: true, timeout: 9000, signal });
      if (r.status === 200) return { used: true };
      if (r.status === 404) return { used: false };
      return { used: null };
    },
  },
  {
    site: "Imgur",
    async run(e, signal) {
      const r = await http("https://imgur.com/signin/ajax_email_available", {
        method: "POST",
        body: `email=${encodeURIComponent(e)}`,
        headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", "x-requested-with": "XMLHttpRequest" },
        trusted: true,
        timeout: 9000,
        signal,
      });
      try {
        const j = JSON.parse(r.text) as { data?: { available?: boolean } };
        return { used: typeof j.data?.available === "boolean" ? !j.data.available : null };
      } catch {
        return { used: null };
      }
    },
  },
  {
    site: "Pinterest",
    async run(e, signal) {
      const data = encodeURIComponent(JSON.stringify({ options: { email: e }, context: {} }));
      const r = await getJson<{ resource_response?: { data?: boolean } }>(`https://www.pinterest.com/_ngjs/resource/EmailExistsResource/get/?source_url=%2F&data=${data}`, { trusted: true, timeout: 9000, signal });
      const v = r.data?.resource_response?.data;
      return { used: typeof v === "boolean" ? v : null };
    },
  },
  {
    site: "LastPass",
    async run(e, signal) {
      const r = await http(`https://lastpass.com/create_account.php?check=avail&skipcontent=1&mistype=1&username=${encodeURIComponent(e)}`, { trusted: true, timeout: 9000, signal });
      const t = r.text.trim();
      if (t === "no") return { used: true };
      if (t === "ok" || t === "emailinvalid") return { used: false };
      return { used: null };
    },
  },
];

const holeheEmail: ModuleDef = {
  id: "holehe_email",
  name: "Holehe-style: تسجيل البريد في الخدمات (قراءة فقط)",
  category: "email",
  accepts: ["email"],
  description:
    "يفحص تسجيل البريد في 9 خدمات عبر واجهات تحقق عامة للقراءة فقط (Duolingo · Firefox · Spotify · Adobe · Microsoft · WordPress · Imgur · Pinterest · LastPass) دون إرسال أي رسالة استعادة، + رابط Epieos للتحقق اليدوي. يُشغَّل Holehe الكامل (~120 موقع) عبر الجسر إن كان مثبّتاً.",
  async run(ctx) {
    const e = ctx.entity.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e)) return fail("بريد غير صالح");
    const results = await Promise.all(
      PROBES.map(async (p) => {
        try {
          const r = await p.run(e, ctx.signal);
          return { site: p.site, used: r.used, ...r.extra };
        } catch (err) {
          return { site: p.site, used: null, error: err instanceof Error ? err.message.slice(0, 80) : "error" };
        }
      }),
    );
    const cands: Candidate[] = [];
    const duo = results.find((r) => r.site === "Duolingo" && r.used) as { username?: string } | undefined;
    if (duo?.username) {
      cands.push({
        type: "account",
        value: `https://www.duolingo.com/profile/${duo.username}`,
        label: "duolingo",
        relation: "حساب مسجّل بنفس البريد (Duolingo)",
        confidence: 88,
        origin: "self",
        corroborated: true,
        data: { platform: "duolingo", url: `https://www.duolingo.com/profile/${duo.username}`, via_email: e },
      });
    }
    return ok(
      {
        email: e,
        used_on: results.filter((r) => r.used === true).map((r) => r.site),
        not_used: results.filter((r) => r.used === false).map((r) => r.site),
        unknown: results.filter((r) => r.used == null).map((r) => r.site),
        results,
        manual_checks: { epieos: `https://epieos.com/?q=${encodeURIComponent(e)}&t=email` },
        note: "فحص قراءة فقط — لا تُرسَل رسائل استعادة. النتيجة «unknown» = حدّ طلبات/تغيّر واجهة (خطأ مؤقت).",
      },
      cands,
      { engine: "holehe-style-native" },
    );
  },
};

/* =============================== #37 PhoneInfoga scanners =============================== */

const OVH_COUNTRIES = new Set(["FR", "BE", "CH", "ES", "GB", "DE", "IT", "PL", "PT", "NL", "IE", "CZ", "LT", "FI"]);

const phoneScan: ModuleDef = {
  id: "phone_scan",
  name: "PhoneInfoga Scanners (local · googlesearch dorks · OVH) + نوع الخط",
  category: "phone",
  accepts: ["phone"],
  description:
    "ماسحات PhoneInfoga بلا مفتاح: «local» (E.164، الصيغ، الدولة، نوع الخط بالبيانات الكاملة)، «googlesearch» (دوركات جاهزة تُنفَّذ عبر DuckDuckGo: مواقع اجتماعية، أدلة هاتف، تسريبات، إعلانات)، و«OVH» (هل الرقم ضمن نطاقات OVH Telecom للدول المدعومة).",
  async run(ctx) {
    const raw = ctx.entity.value;
    const pn = parsePhoneNumberFromString(raw.startsWith("+") ? raw : `+${raw.replace(/^00/, "")}`);
    if (!pn) return fail("رقم غير صالح");
    const e164 = pn.number;
    const intl = pn.formatInternational();
    const national = pn.formatNational();
    const digits = e164.replace(/\D/g, "");
    const nat = String(pn.nationalNumber);
    const local = {
      valid: pn.isValid(),
      possible: pn.isPossible(),
      e164,
      international: intl,
      national,
      country: pn.country ?? null,
      country_code: `+${pn.countryCallingCode}`,
      line_type: pn.getType() ?? "unknown",
      carrier_note: "اسم الحامل غير متاح بلا مفتاح بعد قابلية نقل الأرقام — نوع الخط من بيانات libphonenumber الكاملة",
    };
    const formats = Array.from(new Set([e164, intl, national, digits, nat, `0${nat}`, intl.replace(/\s/g, "-")]));
    const dorkGroups: Record<string, string[]> = {
      social: formats.slice(0, 3).map((f) => `site:facebook.com OR site:twitter.com OR site:instagram.com OR site:linkedin.com OR site:vk.com "${f}"`),
      reputation: formats.slice(0, 2).map((f) => `site:whosenumber.info OR site:tellows.com OR site:shouldianswer.com OR site:sync.me "${f}"`),
      individuals: formats.slice(0, 2).map((f) => `site:numinfo.net OR site:truecaller.com OR site:spytox.com "${f}"`),
      disposable: [`site:receive-sms-online.info OR site:receivesmsonline.net OR site:sms-online.co OR site:freephonenum.com "${nat}"`],
      general: formats.slice(0, 4).map((f) => `"${f}"`),
    };
    // تنفيذ عيّنة من الدوركات عبر DuckDuckGo HTML (بلا مفاتيح)
    const executed: { q: string; results: { title: string; url: string }[] }[] = [];
    for (const q of [...dorkGroups.general.slice(0, 2), dorkGroups.social[0]]) {
      if (ctx.signal.aborted) break;
      try {
        executed.push({ q, results: (await ddgHtml(q, ctx.signal)).slice(0, 8) });
      } catch {
        executed.push({ q, results: [] });
      }
    }
    // ماسح OVH
    let ovh: Record<string, unknown> | null = null;
    if (pn.country && OVH_COUNTRIES.has(pn.country)) {
      try {
        const r = await getJson<{ number?: string; zneList?: string[]; city?: string; zipCode?: string; askedCity?: string }[]>(
          `https://api.ovh.com/1.0/telephony/number/detailedZones?country=${pn.country.toLowerCase()}`,
          { trusted: true, timeout: 12000, signal: ctx.signal, maxBytes: 4_000_000 },
        );
        const zone = (r.data ?? []).find((z) => z.number && `0${nat}`.startsWith(z.number.replace(/\D/g, "").replace(/x+$/i, "")));
        ovh = { checked: true, found: Boolean(zone), zone: zone ? { prefix: zone.number, city: zone.city, zip: zone.zipCode } : null };
      } catch {
        ovh = { checked: false, error: "OVH API unreachable" };
      }
    } else ovh = { checked: false, reason: "الدولة خارج نطاق ماسح OVH" };

    const cands: Candidate[] = [];
    for (const ex of executed) {
      for (const r of ex.results) {
        const c = classifyUrl(r.url);
        if (c && /facebook|twitter|x\.com|instagram|linkedin|vk\.com|telegram|t\.me/i.test(r.url)) {
          const cc = urlToCandidate(r.url, 46, "search", `ظهر مع الرقم في نتائج البحث`, { dork: ex.q });
          if (cc) cands.push(cc);
        }
      }
    }
    return ok(
      {
        scanners: { local, googlesearch: { dorks: dorkGroups, executed }, ovh },
        formats,
        manual_links: {
          whatsapp: `https://wa.me/${digits}`,
          telegram: `https://t.me/+${digits}`,
          truecaller: `https://www.truecaller.com/search/${(pn.country ?? "").toLowerCase()}/${nat}`,
          sync_me: `https://sync.me/search/?number=${digits}`,
        },
      },
      dedupeCandidates(cands).slice(0, 10),
      { engine: "phoneinfoga-native" },
    );
  },
};

/* =============================== #57 ddgs (نص/أخبار/صور/فيديو) + SearXNG =============================== */

export async function ddgHtml(q: string, signal: AbortSignal): Promise<{ title: string; url: string; snippet: string }[]> {
  if (await isEngineBlocked("duckduckgo")) return [];
  const r = await http(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, { timeout: 14000, signal, trusted: true });
  if (r.status === 202 || r.status === 403 || r.status === 429 || /anomaly-modal|Unfortunately, bots use DuckDuckGo|challenge-form/i.test(r.text.slice(0, 4000))) {
    tripEngine("duckduckgo", `HTTP ${r.status || "challenge"}`);
    return [];
  }
  const $ = cheerio.load(r.text);
  const out: { title: string; url: string; snippet: string }[] = [];
  $(".result").each((_, el) => {
    const a = $(el).find("a.result__a");
    let href = a.attr("href") ?? "";
    try {
      const u = new URL(href, "https://duckduckgo.com");
      if (u.searchParams.get("uddg")) href = decodeURIComponent(u.searchParams.get("uddg") as string);
    } catch {
      /* ignore */
    }
    if (!/^https?:/i.test(href) || /duckduckgo\.com\/y\.js/.test(href)) return;
    out.push({ title: decodeEntities(a.text().trim()), url: href, snippet: decodeEntities($(el).find(".result__snippet").text().trim()) });
  });
  return out;
}

async function ddgVqd(q: string, signal: AbortSignal): Promise<string | null> {
  const r = await http(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&ia=web`, { timeout: 12000, signal, trusted: true });
  const m = r.text.match(/vqd=["']?([\d-]+)["']?/) ?? r.text.match(/vqd\\?["']?:\s*\\?["']([\d-]+)/);
  return m?.[1] ?? null;
}

async function ddgVertical(kind: "i" | "news" | "v", q: string, vqd: string, signal: AbortSignal) {
  const ep = kind === "i" ? "i.js" : kind === "news" ? "news.js" : "v.js";
  const url = `https://duckduckgo.com/${ep}?l=wt-wt&o=json&q=${encodeURIComponent(q)}&vqd=${encodeURIComponent(vqd)}&p=1${kind === "i" ? "&f=,,,,,," : ""}`;
  const r = await getJson<{ results?: Record<string, unknown>[] }>(url, { trusted: true, timeout: 12000, signal, headers: { referer: "https://duckduckgo.com/" } });
  return r.data?.results ?? [];
}

async function searx(base: string, q: string, signal: AbortSignal) {
  const u = `${base.replace(/\/+$/, "")}/search?q=${encodeURIComponent(q)}&format=json`;
  const r = await getJson<{ results?: { title?: string; url?: string; content?: string; engine?: string }[] }>(u, { timeout: 15000, signal });
  return (r.data?.results ?? []).map((x) => ({ title: decodeEntities(x.title ?? ""), url: x.url ?? "", snippet: decodeEntities(x.content ?? ""), engine: `searxng:${x.engine ?? ""}` }));
}

function queryFor(type: string, v: string): string {
  if (type === "phone") return `"${v}"`;
  if (type === "username") return `"${v.replace(/^@/, "")}"`;
  return `"${v}"`;
}

const ddgSearch: ModuleDef = {
  id: "ddg_search",
  name: "ddgs: بحث DuckDuckGo بلا حصص (نص · أخبار · صور · فيديو) + SearXNG",
  category: "search",
  accepts: ["name", "username", "email", "phone", "keyword"],
  collect: "search",
  description:
    "بديل مجاني غير محدود لوحدة البحث المعتمدة على الحصص: نتائج نصية وأخبار وصور وفيديو من DuckDuckGo (نهج ddgs)، ومثيل SearXNG ذاتي الاستضافة إن ضُبط SEARXNG_URL. الصور تغذّي تحليل الصور.",
  async run(ctx) {
    const q = queryFor(ctx.entity.type, ctx.entity.value);
    const data: Record<string, unknown> = { query: q };
    let text = await ddgHtml(q, ctx.signal).catch(() => []);
    if (!text.length) {
      // DuckDuckGo يعيد 202 (تحدي آلي) لعناوين السحابة كثيراً — بديل Brave بنفس الاستعلام
      // DuckDuckGo يعيد 202 لعناوين السحابة كثيراً — بدائل تعمل من الخوادم: Yahoo! Japan (فهرس Google) ثم Seznam
      const { yahooJpSearch, seznamSearch } = await import("./search-engines");
      const alt = [...(await yahooJpSearch(q, 1, ctx.signal).catch(() => [])), ...(await seznamSearch(q, 1, ctx.signal).catch(() => []))];
      text = alt.map((h) => ({ title: h.title, url: h.url, snippet: h.snippet }));
      data.fallback = text.length ? "Yahoo! Japan + Seznam (DuckDuckGo محجوب مؤقتاً)" : "DuckDuckGo وYahoo! Japan وSeznam بلا نتائج";
    }
    // فقط ما يحوي المصطلح حرفياً يُعرض/يُحفظ
    const needleF = ctx.entity.value.replace(/^@/, "").toLowerCase();
    const digitsF = ctx.entity.type === "phone" ? needleF.replace(/\D/g, "").slice(-9) : "";
    const textAll = text.length;
    const kindF: "phone" | "handle" | "text" = digitsF ? "phone" : ctx.entity.type === "username" || ctx.entity.type.endsWith("_account") ? "handle" : "text";
    text = text.filter((r) => hitRelevance(r, needleF, kindF).ok);
    data.text = text.slice(0, 25);
    data.discarded_irrelevant = textAll - text.length;
    const vqd = await ddgVqd(q, ctx.signal).catch(() => null);
    if (vqd) {
      const [imgs, news, vids] = await Promise.all([
        ddgVertical("i", q, vqd, ctx.signal).catch(() => []),
        ddgVertical("news", q, vqd, ctx.signal).catch(() => []),
        ddgVertical("v", q, vqd, ctx.signal).catch(() => []),
      ]);
      data.images = imgs.slice(0, 30).map((x) => ({ title: decodeEntities(String(x.title ?? "")), image: x.image, thumbnail: x.thumbnail, source: x.url, width: x.width, height: x.height }));
      data.news = news.slice(0, 15).map((x) => ({ title: decodeEntities(String(x.title ?? "")), url: x.url, source: x.source, date: x.date ? new Date(Number(x.date) * 1000).toISOString() : null, excerpt: decodeEntities(String(x.excerpt ?? "")) }));
      data.videos = vids.slice(0, 15).map((x) => ({ title: decodeEntities(String(x.title ?? "")), url: x.content, publisher: x.publisher, published: x.published, duration: x.duration, uploader: x.uploader }));
      // الصور/الأخبار/الفيديو: فقط ما يحوي المصطلح (كانت تُعرض صور «OXVT» لاستعلام o2xvt)
      const hasNeedle = (title: unknown, ...xs: unknown[]) => hitRelevance({ title: String(title ?? ""), snippet: "", url: xs.map((x) => String(x ?? "")).join(" ") }, needleF, kindF).ok;
      const before = (data.images as unknown[]).length + (data.news as unknown[]).length + (data.videos as unknown[]).length;
      data.images = (data.images as { title?: string; source?: string; image?: string }[]).filter((x) => hasNeedle(x.title, x.source, x.image));
      data.news = (data.news as { title?: string; excerpt?: string; url?: string }[]).filter((x) => hasNeedle(x.title, x.excerpt, x.url));
      data.videos = (data.videos as { title?: string; url?: string; uploader?: string }[]).filter((x) => hasNeedle(x.title, x.url, x.uploader));
      data.discarded_irrelevant = Number(data.discarded_irrelevant ?? 0) + before - (data.images as unknown[]).length - (data.news as unknown[]).length - (data.videos as unknown[]).length;
    } else data.verticals_note = "تعذّر الحصول على رمز vqd (حدّ مؤقت)";
    if (!text.length && !(data.images as unknown[] | undefined)?.length && !(data.news as unknown[] | undefined)?.length && !(data.videos as unknown[] | undefined)?.length) {
      data.empty = true;
      data.empty_reason = "لا نتيجة تحوي المصطلح حرفياً في DuckDuckGo/Brave";
    }
    const sx = ctx.keys.SEARXNG_URL;
    if (sx) data.searxng = (await searx(sx, q, ctx.signal).catch(() => [])).slice(0, 25);

    const needle = ctx.entity.value.replace(/^@/, "").toLowerCase();
    const cands: Candidate[] = [];
    const all = [...text, ...((data.searxng as typeof text) ?? [])];
    for (const r of all) {
      const c = classifyUrl(r.url);
      if (c && ctx.entity.type === "username" && c.handle.toLowerCase() === needle) {
        const cc = urlToCandidate(r.url, 54, "search", "حساب بنفس المعرّف في نتائج DuckDuckGo");
        if (cc) cands.push(cc);
      }
      if (ctx.entity.type === "email" || ctx.entity.type === "phone") {
        if (`${r.title} ${r.snippet}`.toLowerCase().includes(needle.replace(/\s/g, ""))) {
          cands.push(...textCandidates(r.snippet, 42, "search", "ظهر في مقتطف بحث").filter((x) => x.type !== "keyword").slice(0, 3));
        }
      }
    }
    for (const im of ((data.images as { image?: string; source?: string; title?: string }[]) ?? []).slice(0, 8)) {
      if (im.image && /^https?:/i.test(im.image) && `${im.title} ${im.source}`.toLowerCase().includes(needle.split(" ")[0])) {
        cands.push({ type: "image", value: im.image, relation: "صورة من بحث DuckDuckGo", confidence: 38, origin: "search", data: { kind: "search_image", source: im.source, host: hostOf(im.source ?? "") } });
      }
    }
    return ok(data, dedupeCandidates(cands).slice(0, 20), { engine: sx ? "ddgs+searxng" : "ddgs" });
  },
};

/* =============================== #72 Reddit JSON =============================== */

interface RedditThing {
  kind: string;
  data: { subreddit?: string; created_utc?: number; title?: string; body?: string; selftext?: string; url?: string; permalink?: string; score?: number; link_title?: string };
}

interface ArcticItem {
  subreddit?: string;
  created_utc?: number;
  title?: string;
  selftext?: string;
  body?: string;
  url?: string;
  author?: string;
  author_fullname?: string;
}

async function redditViaArcticShift(u: string, signal: AbortSignal, blockedStatus: number): Promise<ModuleOutput> {
  const base = "https://arctic-shift.photon-reddit.com/api";
  const q = (kind: "posts" | "comments", fields: string) =>
    getJson<{ data?: ArcticItem[]; error?: string }>(`${base}/${kind}/search?author=${encodeURIComponent(u)}&limit=100&sort=desc&fields=${fields}`, { trusted: true, timeout: 20000, signal }).catch(() => null);
  // إصلاح v3: طلب selftext للمنشورات وbody للتعليقات لتعدينها فعلاً بدل العناوين فقط
  const [posts, comments] = await Promise.all([
    q("posts", "subreddit,created_utc,title,selftext,url,author_fullname"),
    q("comments", "subreddit,created_utc,body,author_fullname"),
  ]);
  if (!posts && !comments) return fail(`Reddit محجوب عن الخادم (${blockedStatus || "network"}) وتعذّر بديل Arctic Shift — مهلة/شبكة`);
  const postItems = posts?.data?.data ?? [];
  const commentItems = comments?.data?.data ?? [];
  const items = [...postItems, ...commentItems];
  if (!items.length) return ok({ username: u, exists: null, source: "arctic-shift", note: "لا نشاط عام مؤرشف لهذا المعرّف على Reddit (أو الحساب غير موجود)", empty: true, empty_reason: "لا نتائج على Reddit (أرشيف Arctic Shift)" });
  const subs: Record<string, number> = {};
  const hours = new Array(24).fill(0) as number[];
  let first = Infinity;
  let last = 0;
  const links = new Set<string>();
  const urlRe = /https?:\/\/[^\s"'<>()\]\[]+/g;
  for (const d of items) {
    if (d.subreddit) subs[d.subreddit] = (subs[d.subreddit] ?? 0) + 1;
    if (d.created_utc) {
      hours[new Date(d.created_utc * 1000).getUTCHours()]++;
      first = Math.min(first, d.created_utc);
      last = Math.max(last, d.created_utc);
    }
    if (d.url && /^https?:/.test(d.url) && !/reddit\.com|redd\.it/.test(d.url)) links.add(d.url);
    const bodyText = `${d.selftext ?? ""}\n${d.body ?? ""}`;
    for (const uMatch of bodyText.match(urlRe) ?? []) {
      const clean = uMatch.replace(/[.,;:!?)'"`]+$/, "");
      if (!/reddit\.com|redd\.it/.test(clean)) links.add(clean);
    }
  }
  const peak = hours.indexOf(Math.max(...hours));
  const mineBlob = [
    ...postItems.slice(0, 80).map((p) => `${decodeEntities(p.title ?? "")}\n${decodeEntities(p.selftext ?? "").slice(0, 2000)}`),
    ...commentItems.slice(0, 100).map((c) => decodeEntities(c.body ?? "").slice(0, 1200)),
  ].join("\n");
  return ok(
    {
      username: u,
      exists: true,
      source: "arctic-shift (Reddit محجوب عن خادم السحابة)",
      url: `https://www.reddit.com/user/${u}`,
      account_id: items.find((i) => i.author_fullname)?.author_fullname ?? null,
      items_analyzed: items.length,
      posts: postItems.length,
      comments: commentItems.length,
      top_subreddits: Object.entries(subs).sort((x, y) => y[1] - x[1]).slice(0, 15).map(([s2, n]) => ({ subreddit: s2, count: n })),
      activity_hours_utc: hours,
      peak_hour_utc: peak,
      first_activity: Number.isFinite(first) ? new Date(first * 1000).toISOString() : null,
      last_activity: last ? new Date(last * 1000).toISOString() : null,
      external_links: Array.from(links).slice(0, 40),
      recent_titles: postItems.slice(0, 12).map((p) => decodeEntities(p.title ?? "")),
      recent_comments: commentItems.slice(0, 10).map((c) => ({ subreddit: c.subreddit, text: decodeEntities(c.body ?? "").slice(0, 240) })),
    },
    (() => {
      const cands: Candidate[] = [];
      for (const lk of Array.from(links).slice(0, 20)) {
        const c = urlToCandidate(lk, 48, "engage", "رابط خارجي في منشور/تعليق Reddit (أرشيف)");
        if (c) cands.push({ ...c, corroborated: false });
      }
      cands.push(
        ...mineTextCandidates(
          mineBlob,
          52,
          "engage",
          "نصوص منشورات وتعليقات Reddit (أرشيف)",
          { platformType: "username", maxHandles: 10, skipUrls: true },
        ),
      );
      return dedupeCandidates(cands);
    })(),
    { engine: "arctic-shift", entityPatch: last ? { lastActive: new Date(last * 1000).toISOString().slice(0, 10) } : undefined },
  );
}

const redditOsint: ModuleDef = {
  id: "reddit_osint",
  name: "Reddit العام عبر .json (الحساب · المجتمعات · ساعات النشاط)",
  category: "social",
  accepts: ["username"],
  description: "يقرأ about.json وآخر 100 منشور وتعليق عبر واجهة Reddit العامة بلا مفتاح: تاريخ الإنشاء، الكارما، المجتمعات الأنشط، توزيع ساعات النشاط UTC (مؤشر المنطقة الزمنية)، والروابط المنشورة.",
  async run(ctx) {
    const u = ctx.entity.value.replace(/^@/, "").replace(/^u\//i, "");
    if (!/^[A-Za-z0-9_\-]{3,20}$/.test(u)) return ok({ skipped: "صيغة غير متوافقة مع معرّفات Reddit" });
    const h = { "user-agent": "nexus-osint/2.0 (research)" };
    const about = await getJson<{ data?: { name?: string; created_utc?: number; link_karma?: number; comment_karma?: number; total_karma?: number; verified?: boolean; has_verified_email?: boolean; icon_img?: string; is_suspended?: boolean; subreddit?: { public_description?: string; title?: string } } }>(
      `https://www.reddit.com/user/${u}/about.json`,
      { trusted: true, timeout: 12000, signal: ctx.signal, headers: h },
    );
    if (about.status === 404) return ok({ username: u, exists: false });
    if (!about.data?.data) {
      // Reddit يحجب عناوين مراكز البيانات (Vercel/AWS) — بديل بلا مفتاح: أرشيف Arctic Shift للمنشورات والتعليقات العامة
      return redditViaArcticShift(u, ctx.signal, about.status);
    }
    const a = about.data.data;
    const [sub, com] = await Promise.all([
      getJson<{ data?: { children?: RedditThing[] } }>(`https://www.reddit.com/user/${u}/submitted.json?limit=100`, { trusted: true, timeout: 12000, signal: ctx.signal, headers: h }).catch(() => null),
      getJson<{ data?: { children?: RedditThing[] } }>(`https://www.reddit.com/user/${u}/comments.json?limit=100`, { trusted: true, timeout: 12000, signal: ctx.signal, headers: h }).catch(() => null),
    ]);
    const items = [...(sub?.data?.data?.children ?? []), ...(com?.data?.data?.children ?? [])];
    const subs: Record<string, number> = {};
    const hours = new Array(24).fill(0) as number[];
    let first = Infinity;
    let last = 0;
    const links = new Set<string>();
    for (const it of items) {
      const d = it.data;
      if (d.subreddit) subs[d.subreddit] = (subs[d.subreddit] ?? 0) + 1;
      if (d.created_utc) {
        hours[new Date(d.created_utc * 1000).getUTCHours()]++;
        first = Math.min(first, d.created_utc);
        last = Math.max(last, d.created_utc);
      }
      if (d.url && /^https?:/.test(d.url) && !/reddit\.com|redd\.it/.test(d.url)) links.add(d.url);
    }
    const peak = hours.indexOf(Math.max(...hours));
    const cands: Candidate[] = [];
    const desc = decodeEntities(a.subreddit?.public_description ?? "");
    if (desc && ctx.entity.data?.corroborated) cands.push(...textCandidates(desc, 70, "link", "رابط في وصف حساب Reddit"));
    // ترقية 2026-12-21: الروابط الخارجية المنشورة تصبح كيانات + تعدين نصوص المنشورات والتعليقات
    for (const lk of Array.from(links).slice(0, 12)) {
      const c = urlToCandidate(lk, 50, "engage", "رابط خارجي في منشور Reddit");
      if (c) cands.push({ ...c, corroborated: false });
    }
    const redditCorpus = items
      .slice(0, 60)
      .map((it) => `${it.data.title ?? ""} ${it.data.selftext ?? ""} ${it.data.body ?? ""}`)
      .join("\n");
    cands.push(...mineTextCandidates(redditCorpus, 54, "engage", "نص منشورات وتعليقات Reddit", { platformType: "username", maxHandles: 8, skipUrls: true }));
    return ok(
      {
        username: a.name ?? u,
        exists: true,
        url: `https://www.reddit.com/user/${a.name ?? u}`,
        created: a.created_utc ? new Date(a.created_utc * 1000).toISOString() : null,
        karma: { link: a.link_karma, comment: a.comment_karma, total: a.total_karma },
        verified: a.verified,
        has_verified_email: a.has_verified_email,
        suspended: a.is_suspended ?? false,
        title: decodeEntities(a.subreddit?.title ?? ""),
        description: desc,
        avatar: a.icon_img ? decodeEntities(a.icon_img) : null,
        items_analyzed: items.length,
        top_subreddits: Object.entries(subs).sort((x, y) => y[1] - x[1]).slice(0, 15).map(([s, n]) => ({ subreddit: s, count: n })),
        activity_hours_utc: hours,
        peak_hour_utc: items.length ? peak : null,
        first_activity: Number.isFinite(first) ? new Date(first * 1000).toISOString() : null,
        last_activity: last ? new Date(last * 1000).toISOString() : null,
        external_links: Array.from(links).slice(0, 30),
      },
      dedupeCandidates(cands),
      { engine: "reddit-json", entityPatch: undefined },
    );
  },
};

export const CATALOG_MODULES_1: ModuleDef[] = [wmnEnum, holeheEmail, phoneScan, ddgSearch, redditOsint];
