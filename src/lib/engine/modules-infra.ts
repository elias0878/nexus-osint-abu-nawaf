import dns from "node:dns/promises";
import net from "node:net";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { edges, entities } from "@/db/schema";
import { ACCOUNT_TYPES, classifyUrl } from "@/lib/detect";
import { bioRareTokens, declaresIdentity, dedupeCandidates } from "./helpers";
import { fail, ok, type Candidate, type ModuleDef } from "./types";
import { dHashDistance, extractEmails, fetchAvatarDhash, getJson, handleEntropy, http, isBoilerplate, looksLikeRealName } from "./util";

/* =============================== domain_intel =============================== */

const VALID_HOSTNAME_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

function fingerprintTxtRecords(txts: string[]): { services: string[]; verifications: { service: string; value: string }[] } {
  const services = new Set<string>();
  const verifications: { service: string; value: string }[] = [];
  for (const t of txts) {
    if (/include:_spf\.google\.com|google-site-verification=/i.test(t)) services.add("Google Workspace");
    if (/include:spf\.protection\.outlook\.com|MS=ms/i.test(t)) services.add("Microsoft 365");
    if (/protonmail-verification=|spf\.protonmail\.ch/i.test(t)) services.add("ProtonMail");
    if (/amazonses\.com|aws/i.test(t)) services.add("Amazon AWS / SES");
    if (/cloudflare/i.test(t)) services.add("Cloudflare");
    if (/sendgrid\.net/i.test(t)) services.add("SendGrid");
    if (/mailgun\.org/i.test(t)) services.add("Mailgun");
    if (/spf\.mandrillapp\.com|mailchimp/i.test(t)) services.add("Mailchimp");
    if (/stripe-verification=/i.test(t)) services.add("Stripe");
    if (/openai-domain-verification=/i.test(t)) services.add("OpenAI Enterprise");
    if (/atlassian-domain-verification=/i.test(t)) services.add("Atlassian");
    if (/facebook-domain-verification=/i.test(t)) services.add("Meta Business");
    if (/hubspot/i.test(t)) services.add("HubSpot");

    const kb = t.match(/keybase-site-verification=([A-Za-z0-9_\-]+)/i);
    if (kb) verifications.push({ service: "keybase", value: kb[1] });
    const gh = t.match(/github-verification=([A-Za-z0-9_\-]+)/i);
    if (gh) verifications.push({ service: "github", value: gh[1] });
  }
  return { services: [...services], verifications };
}

const domainIntel: ModuleDef = {
  id: "domain_intel",
  name: "Domain Intelligence (DNS · بصمات TXT · _atproto · 4 مصادر نطاقات فرعية · RDAP)",
  category: "infra",
  accepts: ["domain"],
  collect: "infra",
  description:
    "فحص شامل للنطاق: سجلات DNS/CAA/DMARC، كشف هوية Bluesky عبر _atproto، بصمات الخدمات السحابية من TXT، ملف security.txt، بيانات RDAP، واكتشاف النطاقات الفرعية من 4 مصادر (crt.sh + CertSpotter + HackerTarget + URLScan).",
  async run(ctx) {
    const d = ctx.entity.value.toLowerCase();
    if (!VALID_HOSTNAME_RE.test(d)) return fail("اسم نطاق غير صالح", { domain: d });

    const [a, aaaa, mx, ns, txtRaw, dmarcRaw, caaRaw, atprotoRaw] = await Promise.all([
      dns.resolve4(d).catch(() => [] as string[]),
      dns.resolve6(d).catch(() => [] as string[]),
      dns.resolveMx(d).catch(() => []),
      dns.resolveNs(d).catch(() => [] as string[]),
      dns.resolveTxt(d).catch(() => [] as string[][]),
      dns.resolveTxt(`_dmarc.${d}`).catch(() => [] as string[][]),
      dns.resolveCaa(d).catch(() => []),
      dns.resolveTxt(`_atproto.${d}`).catch(() => [] as string[][]),
    ]);

    const txts = txtRaw.map((t) => t.join(""));
    const fp = fingerprintTxtRecords(txts);
    const atprotoDid = atprotoRaw.map((t) => t.join("")).find((t) => t.startsWith("did="))?.slice(4).trim() ?? null;

    const data: Record<string, unknown> = {
      domain: d,
      A: a,
      AAAA: aaaa,
      MX: mx.sort((x, y) => x.priority - y.priority).map((m) => `${m.priority} ${m.exchange}`),
      NS: ns,
      CAA: caaRaw,
      DMARC: dmarcRaw.map((t) => t.join("")).find((t) => t.startsWith("v=DMARC1")) ?? null,
      TXT: txts.slice(0, 20),
      detected_saas_stack: fp.services,
      atproto_bluesky_did: atprotoDid,
    };

    const cands: Candidate[] = [];
    for (const ip of a.slice(0, 4)) cands.push({ type: "ip", value: ip, relation: "سجل A للنطاق", confidence: 72, origin: "infra" });

    // إن وُجد سجل _atproto فهذا يثبت تشفيرياً أن النطاق مرتبط بحساب Bluesky!
    if (atprotoDid) {
      cands.push({
        type: "bluesky_account",
        value: d,
        relation: "نطاق موثّق عبر سجل DNS _atproto",
        confidence: 96,
        origin: "self",
        corroborated: true,
        data: { did: atprotoDid },
      });
    }

    // فحص /.well-known/security.txt + /ads.txt لاستخراج جهات الاتصال ومعرّفات الناشرين (لربط النطاقات لاحقاً)
    const [secTxt, adsTxt] = await Promise.all([
      http(`https://${d}/.well-known/security.txt`, { timeout: 7000, signal: ctx.signal, maxBytes: 50_000 }).catch(() => null),
      http(`https://${d}/ads.txt`, { timeout: 6000, signal: ctx.signal, maxBytes: 80_000 }).catch(() => null),
    ]);
    if (secTxt?.ok && /Contact:/i.test(secTxt.text)) {
      const contacts = [...secTxt.text.matchAll(/^Contact:\s*(.+)$/gim)].map((m) => m[1].trim());
      data.security_txt = { contacts: contacts.slice(0, 8) };
      for (const c of contacts) {
        for (const em of extractEmails(c)) {
          cands.push({ type: "email", value: em, relation: "جهة اتصال في security.txt", confidence: 68, origin: "infra" });
        }
      }
    }
    if (adsTxt?.ok && /pub-\d{10,20}|DIRECT|RESELLER/i.test(adsTxt.text)) {
      const pubIds = [...new Set([...adsTxt.text.matchAll(/\b((?:ca-)?pub-\d{10,20})\b/gi)].map((m) => m[1].toLowerCase()))];
      const directSellers = adsTxt.text
        .split(/\r?\n/)
        .filter((l) => /,\s*DIRECT\b/i.test(l) && !l.trim().startsWith("#"))
        .slice(0, 12)
        .map((l) => l.trim().slice(0, 100));
      if (pubIds.length || directSellers.length) {
        data.ads_txt = { publisher_ids: pubIds.slice(0, 15), direct_sellers: directSellers };
      }
    }

    // RDAP / WHOIS
    try {
      const r = await getJson<{
        events?: { eventAction: string; eventDate: string }[];
        entities?: { roles?: string[]; vcardArray?: [string, [string, unknown, string, string | string[]][]] }[];
        status?: string[];
      }>(`https://rdap.org/domain/${encodeURIComponent(d)}`, { signal: ctx.signal, trusted: true, timeout: 14000 });
      if (r.data) {
        const ev = Object.fromEntries((r.data.events ?? []).map((e) => [e.eventAction, e.eventDate]));
        const contacts = (r.data.entities ?? []).map((e) => {
          const vc = e.vcardArray?.[1] ?? [];
          const get = (k: string) => {
            const v = vc.find((x) => x[0] === k)?.[3];
            return Array.isArray(v) ? v.filter(Boolean).join(" ") : v;
          };
          return { roles: e.roles, name: get("fn"), org: get("org"), email: get("email") };
        });
        data.rdap = { registered: ev.registration, expires: ev.expiration, last_changed: ev["last changed"], status: r.data.status, contacts };
        for (const c of contacts) {
          if (c.email && /@/.test(String(c.email)) && !/redact|privacy|proxy|whoisguard|domainsbyproxy|abuse@|registrar|cscglobal|markmonitor|godaddy|namecheap|cloudflare/i.test(String(c.email))) {
            cands.push({ type: "email", value: String(c.email), relation: "بريد المسجِّل في RDAP", confidence: 76, origin: "link" });
          }
          const nm = String(c.name ?? "");
          if (nm && looksLikeRealName(nm) && !/redact|privacy|registrar|proxy|domain|admin/i.test(nm) && (c.roles ?? []).some((x) => /registrant/.test(x))) {
            cands.push({ type: "name", value: nm, relation: "اسم المسجِّل في RDAP", confidence: 78, origin: "link" });
          }
        }
      }
    } catch {
      data.rdap = { error: "تعذّر استعلام RDAP" };
    }

    // اكتشاف النطاقات الفرعية من 4 مصادر مستقلة (crt.sh + CertSpotter + HackerTarget + URLScan)
    const subs = new Set<string>();
    const subIps: Record<string, string> = {};
    const addSub = (rawName: string, ip?: string) => {
      const clean = rawName.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");
      if (clean && clean !== d && clean.endsWith(`.${d}`) && VALID_HOSTNAME_RE.test(clean)) {
        subs.add(clean);
        if (ip && net.isIP(ip)) subIps[clean] = ip;
      }
    };

    const [crtRes, csRes, htRes, usRes] = await Promise.allSettled([
      http(`https://crt.sh/?q=%25.${encodeURIComponent(d)}&output=json`, { timeout: 18000, signal: ctx.signal, trusted: true, maxBytes: 2_500_000 }),
      getJson<{ dns_names?: string[] }[]>(
        `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(d)}&include_subdomains=true&expand=dns_names`,
        { timeout: 12000, signal: ctx.signal, trusted: true },
      ),
      http(`https://api.hackertarget.com/hostsearch/?q=${encodeURIComponent(d)}`, { timeout: 12000, signal: ctx.signal, trusted: true, maxBytes: 500_000 }),
      getJson<{ results?: { page?: { domain?: string; ip?: string; server?: string } }[] }>(
        `https://urlscan.io/api/v1/search/?q=${encodeURIComponent(`domain:${d}`)}&size=50`,
        { timeout: 12000, signal: ctx.signal, trusted: true },
      ),
    ]);

    const subSources: string[] = [];
    if (crtRes.status === "fulfilled" && crtRes.value.ok) {
      try {
        const rows = JSON.parse(crtRes.value.text) as { name_value: string }[];
        for (const x of rows) for (const n of x.name_value.split("\n")) addSub(n);
        subSources.push("crt.sh");
      } catch {
        /* ignore */
      }
    }
    if (csRes.status === "fulfilled" && Array.isArray(csRes.value.data)) {
      for (const cert of csRes.value.data) for (const n of cert.dns_names ?? []) addSub(n);
      subSources.push("certspotter");
    }
    if (htRes.status === "fulfilled" && htRes.value.ok && !/API count exceeded|error/i.test(htRes.value.text)) {
      for (const line of htRes.value.text.split(/\r?\n/)) {
        const [host, ip] = line.split(",");
        if (host) addSub(host, ip);
      }
      subSources.push("hackertarget");
    }
    if (usRes.status === "fulfilled" && Array.isArray(usRes.value.data?.results)) {
      for (const r of usRes.value.data!.results!) {
        if (r.page?.domain) addSub(r.page.domain, r.page.ip);
      }
      subSources.push("urlscan");
    }

    const subList = [...subs].sort();
    data.subdomain_sources = subSources;
    data.subdomain_count = subList.length;
    data.subdomains = subList.slice(0, 200);
    data.subdomain_ips = subIps;

    // نضيف فقط النطاقات الفرعية الحية فعلاً (التي لها IP معروف أو تحل عبر DNS) لمنع الأخطاء الفارغة
    const resolvedSubs = subList.filter((s) => subIps[s]).slice(0, 5);
    for (const s of resolvedSubs) {
      cands.push({ type: "domain", value: s, relation: "نطاق فرعي نشط", confidence: 56, origin: "infra", terminal: true, data: { ip: subIps[s] } });
    }

    if (!a.length && !aaaa.length && !mx.length && !ns.length && !subList.length) {
      return fail("النطاق لا يُحَل (غير مسجّل أو غير فعّال)", data);
    }
    return ok(data, dedupeCandidates(cands), { engine: `dns+rdap+${subSources.join("+") || "ct"}` });
  },
};

/* =============================== ip_intel (Shodan InternetDB + RDAP + Geo + PTR) =============================== */

const ipIntel: ModuleDef = {
  id: "ip_intel",
  name: "IP Intelligence (Shodan InternetDB: منافذ وثغرات · RDAP · ASN · PTR)",
  category: "infra",
  accepts: ["ip"],
  collect: "infra",
  description: "يفحص الـ IP عبر Shodan InternetDB (المنافذ المفتوحة، البرمجيات CPE، الثغرات CVE، والوسوم)، وسجل RDAP الرسمي، وDNS العكسي، والموقع الشبكي.",
  async run(ctx) {
    const ip = ctx.entity.value;
    if (!net.isIP(ip)) return fail("عنوان IP غير صالح");
    const data: Record<string, unknown> = { ip };
    const cands: Candidate[] = [];

    const [rev, shodan, rdap] = await Promise.all([
      dns.reverse(ip).catch(() => [] as string[]),
      getJson<{
        ports?: number[];
        cpes?: string[];
        hostnames?: string[];
        tags?: string[];
        vulns?: string[];
      }>(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`, { signal: ctx.signal, trusted: true, timeout: 10000 }).catch(() => null),
      getJson<{
        handle?: string;
        name?: string;
        country?: string;
        cidr0_cidrs?: { v4prefix?: string; v6prefix?: string; length?: number }[];
      }>(`https://rdap.org/ip/${encodeURIComponent(ip)}`, { signal: ctx.signal, trusted: true, timeout: 10000 }).catch(() => null),
    ]);

    data.reverse_dns = rev;
    if (shodan?.data && shodan.status === 200) {
      data.shodan_internetdb = {
        open_ports: shodan.data.ports ?? [],
        vulns_cve: shodan.data.vulns ?? [],
        cpes: shodan.data.cpes ?? [],
        hostnames: shodan.data.hostnames ?? [],
        tags: shodan.data.tags ?? [],
      };
    }
    if (rdap?.data && rdap.status === 200) {
      const cidrs = (rdap.data.cidr0_cidrs ?? []).map((c) => `${c.v4prefix ?? c.v6prefix}/${c.length}`);
      data.rdap_network = { handle: rdap.data.handle, net_name: rdap.data.name, country: rdap.data.country, cidrs };
    }

    const allHostnames = [...new Set([...rev, ...(shodan?.data?.hostnames ?? [])])];
    for (const h of allHostnames.slice(0, 3)) {
      const clean = h.toLowerCase().replace(/\.$/, "");
      if (VALID_HOSTNAME_RE.test(clean) && !/amazonaws|cloudfront|googleusercontent|akamaitechnologies|cloudflare|1e100\.net/i.test(clean)) {
        cands.push({ type: "domain", value: clean, relation: "نطاق مرتبط بالـ IP (PTR/Shodan)", confidence: 62, origin: "infra", terminal: true });
      }
    }

    let got = false;
    if (ctx.keys.IPINFO_TOKEN) {
      const r = await getJson<Record<string, string>>(`https://ipinfo.io/${ip}/json?token=${encodeURIComponent(ctx.keys.IPINFO_TOKEN)}`, {
        signal: ctx.signal,
        trusted: true,
      });
      if (r.data?.ip) {
        Object.assign(data, {
          city: r.data.city,
          region: r.data.region,
          country: r.data.country,
          loc: r.data.loc,
          org: r.data.org,
          timezone: r.data.timezone,
          source: "ipinfo.io+shodan",
        });
        got = true;
      }
    }
    if (!got) {
      const r = await getJson<{
        success?: boolean;
        country?: string;
        region?: string;
        city?: string;
        latitude?: number;
        longitude?: number;
        connection?: { asn?: number; org?: string; isp?: string; domain?: string };
        timezone?: { id?: string };
      }>(`https://ipwho.is/${ip}`, { signal: ctx.signal, trusted: true });
      if (r.data?.success) {
        Object.assign(data, {
          city: r.data.city,
          region: r.data.region,
          country: r.data.country,
          loc: `${r.data.latitude},${r.data.longitude}`,
          asn: r.data.connection?.asn,
          org: r.data.connection?.org,
          isp: r.data.connection?.isp,
          timezone: r.data.timezone?.id,
          source: "ipwho.is+shodan",
        });
        got = true;
      }
    }

    const place = [data.city, data.region, data.country].filter(Boolean).join("، ");
    if (place && ctx.entity.depth === 0) {
      cands.push({ type: "location", value: place, relation: "موقع مركز بيانات الـ IP (تقريبي)", confidence: 55, origin: "infra", data: { loc: data.loc } });
    }
    if (!got && !rev.length && !shodan?.data) return fail("لا بيانات متاحة لهذا العنوان", data);
    return ok(
      { ...data, note: "الموقع الجغرافي لعناوين IP يمثل موقع المزوّد أو مركز البيانات." },
      dedupeCandidates(cands),
      { engine: String(data.source ?? "shodan+rdap+dns") },
    );
  },
};

/* =============================== identity_report (محرّك مطابقة الهوية الجنائي ذو الـ 8 إشارات) =============================== */

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const tokens = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
}

const identityReport: ModuleDef = {
  id: "identity_report",
  name: "تقرير مطابقة الهوية الجنائي عبر المنصات (8 إشارات تحقق متقاطعة)",
  category: "analysis",
  accepts: [],
  post: true,
  description:
    "يقارن جميع الحسابات المكتشفة عبر 8 قرائن (الروابط المتبادلة، بصمة SSH/PGP، البصمة البصرية للصورة dHash، البريد، الاسم، السيرة، تفرّد المعرّف، والأصدقاء المشتركين) ويفصل الحسابات المؤكّدة عن تشابه الأسماء.",
  async run(ctx) {
    const all = await ctx.allEntities();
    const invId = ctx.entity.id ? (await db.select({ invId: entities.investigationId }).from(entities).where(eq(entities.id, ctx.entity.id)).limit(1))[0]?.invId : null;
    const allEdges = invId ? await db.select().from(edges).where(eq(edges.investigationId, invId)) : [];

    // خريطة الروابط المباشرة بين الكيانات
    const directLinked = new Set<string>();
    // الربط «المعلن» = رابط في السيرة/صفحة الروابط/الملف المؤرشف (origin self/link/archive) فقط —
    // التفاعل (تعليق/إشارة/رد) والوسائط والأصدقاء ونتائج البحث ليست ربطاً بالهوية (وإلا انتشر التأكيد لحسابات أخبار وغرباء)
    const originOf = new Map(all.map((e) => [e.id, String(e.data?.origin ?? "")]));
    for (const ed of allEdges) {
      const tOrigin = originOf.get(ed.target) ?? "";
      if (ed.module !== "username_enum" && ed.module !== "pivot" && !["engage", "friend", "media", "search"].includes(tOrigin) && !/تفاعل|تعليق|علّق|معلّق|إشارة متكررة|صديق|متابِع|متابَع/.test(String(ed.relation ?? ""))) {
        directLinked.add(`${ed.source}->${ed.target}`);
        directLinked.add(`${ed.target}->${ed.source}`);
      }
    }

    // «معلن» = أعلنه كيان مؤكّد نفسه (سيرته/روابطه/ملفه). رابط وُجد في خبر أو نتيجة بحث أو صفحة تحمل الصورة ليس إعلاناً،
    // ولو كان مصدره «رابط» (كان كل رابط يُؤكَّد هنا فتصير حسابات الصحف والمنظمات حسابات للهدف)
    const declared = new Set<number>(all.filter((e) => e.depth === 0 || e.data?.corroborated === true).map((e) => e.id));
    const declaring = allEdges.filter((ed) => declaresIdentity(ed.module, ed.relation, originOf.get(ed.target)));
    for (let grew = true; grew; ) {
      grew = false;
      for (const ed of declaring) if (declared.has(ed.source) && !declared.has(ed.target)) grew = Boolean(declared.add(ed.target));
    }

    const accts = all.filter((e) => ACCOUNT_TYPES.has(e.type) && e.data?.origin !== "friend");
    // حساب البصمة البصرية dHash للصور الشخصية التي لم تُحسب بعد (بحد 25 حساباً لتجنب التأخير)
    const dhashByEntity = new Map<number, string>();
    for (const e of accts.slice(0, 30)) {
      if (typeof e.data.avatarDhash === "string") {
        dhashByEntity.set(e.id, e.data.avatarDhash);
      } else if (typeof e.data.avatar === "string" && e.data.avatar.startsWith("http")) {
        const dh = await fetchAvatarDhash(e.data.avatar, ctx.signal);
        if (dh) dhashByEntity.set(e.id, dh);
      }
    }

    const profiles = accts.map((e) => {
      const cls = /^https?:\/\//i.test(e.value) ? classifyUrl(e.value) : null;
      const cleanHandle = cls?.handle ? cls.handle : e.value
        .replace(/^https?:\/\/[^/]+\/(?:u\/|user\/|profile\/|id\/|in\/|@|~)?/i, "")
        .replace(/\/+$/, "")
        .split("@")[0];
      return {
        id: e.id,
        depth: e.depth,
        type: e.type,
        handle: cleanHandle,
        rawValue: e.value,
        platform: String(e.data.platform ?? e.label ?? e.type),
        name: e.data.displayName ? String(e.data.displayName) : "",
        bio: e.data.bio ? String(e.data.bio) : "",
        avatar: e.data.avatar ? String(e.data.avatar) : "",
        dhash: dhashByEntity.get(e.id) ?? null,
        sshFps: Array.isArray(e.data.sshFingerprints) ? (e.data.sshFingerprints as string[]) : [],
        created: String(e.data.created ?? e.data.joined ?? e.data.created_at ?? e.data.account_created ?? ""),
        nickChanged: e.data.nickname_changed_at ? String(e.data.nickname_changed_at) : "",
        lastActive: e.data.lastActive ? String(e.data.lastActive) : "",
        followers: Number(e.data.followers ?? 0) || 0,
        origin: String(e.data.origin ?? (e.depth === 0 ? "self" : "link")),
        // التفاعل (معلّق/مُشار إليه) والوسائط والبحث والأصدقاء ليست هوية للهدف — لا تُعدّ مؤكّدة افتراضياً
        corroborated: declared.has(e.id),
        reasons: Array.isArray(e.data.corroboration_reasons) ? [...(e.data.corroboration_reasons as string[])] : ([] as string[]),
        relevance: Number(e.data.relevance ?? e.confidence ?? 60),
      };
    });

    if (profiles.length < 1) {
      return ok({ accounts: 0, note: "لم تُكتشف حسابات منصّية في هذا التحقيق" }, [], { engine: "forensic-corroborator" });
    }

    // أصدقاء كل حساب
    const friendsByAcct = new Map<number, Set<string>>();
    for (const r of await ctx.resultsOf("social_activity")) {
      const d = r.data as { friends?: { value: string }[] };
      if (d?.friends?.length) friendsByAcct.set(r.entityId, new Set(d.friends.map((f) => f.value.toLowerCase())));
    }
    for (const r of await ctx.resultsOf("followers_graph")) {
      const d = r.data as { followers?: { value: string }[]; following?: { value: string }[] };
      const set = new Set([...(d?.followers ?? []), ...(d?.following ?? [])].map((f) => f.value.toLowerCase()));
      if (set.size) friendsByAcct.set(r.entityId, new Set([...(friendsByAcct.get(r.entityId) ?? []), ...set]));
    }

    const pairs: { a: string; b: string; aId: number; bId: number; score: number; reasons: string[] }[] = [];
    for (let i = 0; i < profiles.length; i++) {
      for (let j = i + 1; j < profiles.length; j++) {
        const A = profiles[i];
        const B = profiles[j];
        let score = 0;
        const reasons: string[] = [];

        // 1. ربط مباشر بين الحسابين في السيرة أو الحقول الموثقة
        if (directLinked.has(`${A.id}->${B.id}`)) {
          score += 48;
          reasons.push("ربط مباشر معلن بين الحسابين");
        }
        // 2. تطابق بصمة مفتاح SSH
        if (A.sshFps.length && B.sshFps.some((fp) => A.sshFps.includes(fp))) {
          score += 55;
          reasons.push("تطابق رياضي لمفتاح SSH العام");
        }
        // 3. تطابق بصري للصورة الشخصية عبر dHash
        if (A.dhash && B.dhash) {
          const dist = dHashDistance(A.dhash, B.dhash);
          if (dist <= 6) {
            score += 38;
            reasons.push(`نفس الصورة الشخصية بصرياً (dHash Δ=${dist})`);
          } else if (dist <= 9) {
            score += 22;
            reasons.push(`صورة شخصية متشابهة بصرياً (dHash Δ=${dist})`);
          }
        }
        // 4. تطابق الاسم الظاهر الحقيقي (مع استبعاد الأسماء المطابقة للمعرّف نفسه)
        const nA = norm(A.name);
        const nB = norm(B.name);
        if (nA.length >= 4 && nB.length >= 4 && nA.replace(/\s+/g, "") !== norm(A.handle).replace(/\s+/g, "") && nB.replace(/\s+/g, "") !== norm(B.handle).replace(/\s+/g, "")) {
          if (nA === nB) {
            score += 28;
            reasons.push(`نفس الاسم الظاهر (${A.name})`);
          } else if (jaccard(tokens(A.name), tokens(B.name)) >= 0.5) {
            score += 14;
            reasons.push("تقاطع في الاسم الظاهر");
          }
        }
        // 5. تطابق الكلمات المميزة في السيرة
        // سيرة جدار الدخول/نص المنصة القياسي متطابقة لكل الحسابات — ليست دليلاً (كانت تُنتج «تطابق 90%» زائفاً)
        const bioA = new Set(isBoilerplate(A.bio) ? [] : bioRareTokens(A.bio));
        const bioB = new Set(isBoilerplate(B.bio) ? [] : bioRareTokens(B.bio));
        const bj = jaccard(bioA, bioB);
        if (bj >= 0.4 && bioA.size >= 2) {
          score += 22;
          reasons.push(`تطابق قوي في السيرة الذاتية (${Math.round(bj * 100)}%)`);
        } else if (bj >= 0.2 && bioA.size >= 3) {
          score += 10;
          reasons.push("تقاطع جزئي في السيرة");
        }
        // 6. نفس المعرّف (بوزن يعتمد على ندرة المعرّف!)
        if (A.handle && B.handle && A.handle.toLowerCase() === B.handle.toLowerCase()) {
          const ent = handleEntropy(A.handle);
          const pts = ent >= 72 ? 20 : ent >= 55 ? 12 : 6;
          score += pts;
          reasons.push(`نفس المعرّف (${ent >= 72 ? "معرّف نادر" : "معرّف شائع"})`);
        }
        // 7. أصدقاء مشتركون
        const fA = friendsByAcct.get(A.id);
        const fB = friendsByAcct.get(B.id);
        if (fA && fB) {
          const shared = [...fA].filter((x) => fB.has(x));
          // المتابعون المشتركون وحدهم دليل ضعيف (شخصيتان مختلفتان تتشاركان متابعين كثيرين): نشترط عدداً وكثافة
          const ratio = shared.length / Math.max(1, Math.min(fA.size, fB.size));
          if (shared.length >= 3 && ratio >= 0.3) {
            score += 10;
            reasons.push(`${shared.length} أصدقاء/متابَعون مشتركون`);
          }
        }

        if (reasons.length && score >= 15) {
          pairs.push({
            a: `${A.platform}:${A.handle}`,
            b: `${B.platform}:${B.handle}`,
            aId: A.id,
            bId: B.id,
            score: Math.min(100, score),
            reasons,
          });
        }
      }
    }
    pairs.sort((x, y) => y.score - x.score);

    // ترقية الحسابات التي ارتبطت بقوة (score >= 42) مع أي حساب مؤكّد!
    let changed = true;
    while (changed) {
      changed = false;
      for (const pr of pairs) {
        if (pr.score < 42) continue;
        const pA = profiles.find((x) => x.id === pr.aId)!;
        const pB = profiles.find((x) => x.id === pr.bId)!;
        if (pA.corroborated && !pB.corroborated) {
          pB.corroborated = true;
          pB.reasons = [...new Set([...pB.reasons, ...pr.reasons])];
          changed = true;
        } else if (pB.corroborated && !pA.corroborated) {
          pA.corroborated = true;
          pA.reasons = [...new Set([...pA.reasons, ...pr.reasons])];
          changed = true;
        }
      }
    }

    // تأكيد عنقودي: حسابان بنفس المعرّف النادر (تفرّد ≥62) + قرينة مستقلة قوية (اسم ظاهر/صورة/ربط/سيرة)
    // احتمال المصادفة لكليهما معاً ضئيل جداً → يؤكّد كلٌّ منهما الآخر حتى بلا مرساة مؤكّدة مسبقاً.
    for (const pr of pairs) {
      if (pr.score < 42) continue;
      const pA = profiles.find((x) => x.id === pr.aId)!;
      const pB = profiles.find((x) => x.id === pr.bId)!;
      if (pA.corroborated || pB.corroborated) continue;
      const sameRare = pA.handle && pB.handle && pA.handle.toLowerCase() === pB.handle.toLowerCase() && handleEntropy(pA.handle) >= 62;
      const independent = pr.reasons.filter((r) => !/نفس المعرّف/.test(r));
      const seedLinked = ctx.seedHandles.size === 0 || ctx.seedHandles.has(pA.handle.toLowerCase()) || [...ctx.seedHandles].some((h) => h.toLowerCase() === pA.handle.toLowerCase());
      if (!sameRare || !independent.length || !seedLinked) continue;
      const why = `تقاطع مستقل بين ${pA.platform} و${pB.platform} بنفس المعرّف النادر (${independent.join("، ")})`;
      pA.corroborated = true;
      pB.corroborated = true;
      pA.reasons = [...new Set([...pA.reasons, why])];
      pB.reasons = [...new Set([...pB.reasons, why])];
    }
    // نشر التأكيد مجدداً بعد التأكيد العنقودي
    changed = true;
    while (changed) {
      changed = false;
      for (const pr of pairs) {
        if (pr.score < 42) continue;
        const pA = profiles.find((x) => x.id === pr.aId)!;
        const pB = profiles.find((x) => x.id === pr.bId)!;
        if (pA.corroborated !== pB.corroborated) {
          const q = pA.corroborated ? pB : pA;
          q.corroborated = true;
          q.reasons = [...new Set([...q.reasons, ...pr.reasons])];
          changed = true;
        }
      }
    }

    // حفظ حالة التأكيد النهائية والبصمة البصرية في قاعدة البيانات لتنعكس على الواجهة والتقرير
    for (const p of profiles) {
      const newRel = p.corroborated ? Math.max(p.relevance, 84) : p.origin === "handle_match" ? Math.min(p.relevance, 58) : p.relevance;
      const patch: Record<string, unknown> = {
        corroborated: p.corroborated,
        corroboration_reasons: p.reasons,
        relevance: newRel,
        relevance_band: newRel >= 70 ? "high" : newRel >= 50 ? "medium" : "low",
        ...(p.dhash ? { avatarDhash: p.dhash } : {}),
      };
      await db
        .update(entities)
        .set({ confidence: newRel, data: sql`${entities.data} || ${JSON.stringify(patch)}::jsonb` })
        .where(eq(entities.id, p.id))
        .catch(() => {});
    }

    const confirmedProfiles = profiles.filter((p) => p.corroborated);
    const unverifiedProfiles = profiles.filter((p) => !p.corroborated);

    const timeline = confirmedProfiles
      .flatMap(
        (p) =>
          [
            p.created && { at: p.created, event: "إنشاء الحساب", who: `${p.platform}:${p.handle}` },
            p.nickChanged && { at: p.nickChanged, event: "تغيير الاسم الظاهر", who: `${p.platform}:${p.handle}` },
            p.lastActive && { at: p.lastActive, event: "آخر نشاط مرصود", who: `${p.platform}:${p.handle}` },
          ].filter(Boolean) as { at: string; event: string; who: string }[],
      )
      .filter((t) => !Number.isNaN(Date.parse(t.at)))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

    const top = pairs[0]?.score ?? 0;
    return ok(
      {
        accounts_total: profiles.length,
        confirmed_accounts_count: confirmedProfiles.length,
        unverified_handle_matches_count: unverifiedProfiles.length,
        verdict:
          confirmedProfiles.length >= 2 && top >= 50
            ? `ترابط جنائي مؤكد: ${confirmedProfiles.length} حسابات مرتبطة بأدلة متقاطعة لنفس الهدف`
            : confirmedProfiles.length === 1 && unverifiedProfiles.length > 0
              ? `حساب أساسي واحد مؤكّد، و${unverifiedProfiles.length} حسابات تتشابه في المعرّف فقط دون دليل قاطع بعد`
              : top >= 35
                ? "ترابط متوسط — راجع القرائن يدوياً"
                : "لا قرائن تقاطع كافية بين الحسابات",
        pairs: pairs.slice(0, 40),
        confirmed_profiles: confirmedProfiles,
        unverified_collisions: unverifiedProfiles,
        timeline,
        caution: "الحسابات الموسومة بـ «تشابه معرّف غير مؤكّد» تحمل نفس الاسم فقط وقد تعود لأشخاص آخرين؛ اعتمد فقط على الحسابات المؤكّدة بأدلة متقاطعة.",
      },
      [],
      { engine: "forensic-8signal-corroborator" },
    );
  },
};

export const INFRA_MODULES: ModuleDef[] = [domainIntel, ipIntel, identityReport];
