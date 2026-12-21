import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { entities, investigations, results } from "@/db/schema";
import { ACCOUNT_TYPES, TYPE_LABELS, entityUrl } from "@/lib/detect";
import type {
  AliasRow,
  ArchiveProfileRow,
  ConnectionAccountRow,
  ConnectionItem,
  MutualRow,
  PlatformSummaryItem,
  SummaryDTO,
} from "@/lib/intel-types";
import { getKeys, isBoilerplate } from "./util";
import { isPlatformSuggestionDenied } from "./helpers";
import { loadConnections } from "./connections";
import { isVerifiedEntity, resolveOptions, type InvOptions } from "@/lib/types";

/**
 * فلتر ضجيج الخلاصة (واجهة «تبويب الخلاصة» في التدقيق + P-19):
 * - اقتراحات المنصة/حسابات المشاهير ليست هوية ولا جهات اتصال.
 * - بريد المنصات الآلي (noreply/notifications/users.noreply.github.com…) ليس بريد الهدف.
 * العناصر تبقى في الخريطة/التصدير؛ الفلتر يخص الخلاصة وحدها، ويُعلن عدد ما حُجب في «حدود».
 */
const PLATFORM_EMAIL_RE =
  /^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|postmaster|support|help|info|abuse|security|privacy|press|admin|webmaster|hello|contact|team|bounce[s]?)@|@(users\.noreply\.github\.com|noreply\.github\.com|github\.com|facebookmail\.com|twitter\.com|x\.com|tiktok\.com|instagram\.com|youtube\.com|google\.com|linkedin\.com|reddit\.com|discord\.com|medium\.com|substack\.com|example\.(com|org|net))$/i;
export function isSummaryNoise(e: { type: string; value: string; data?: Record<string, unknown> | null }): boolean {
  if (e.data?.suggested_by_platform === true) return true;
  if (isPlatformSuggestionDenied(e.type, e.value)) return true;
  if (e.type === "email" && PLATFORM_EMAIL_RE.test(e.value.trim())) return true;
  return false;
}

export type Summary = SummaryDTO;

/** وحدات تُقرأ نتائجها للملخص فقط (تجنّب تحميل كل البيانات الخام) */
const SUMMARY_MODULES = [
  "x_engagement",
  "tiktok_social",
  "snapchat_osint",
  "reddit_osint",
  "telegram_osint",
  "bluesky_osint",
  "fediverse_osint",
  "youtube_osint",
  "followers_graph",
  "wayback_profile_history",
  "name_pivot",
];

const num = (v: unknown): number | null => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));


const handleOf = (value: string) => {
  if (!value.includes("/")) return value;
  return value.replace(/\/+$/, "").split("/").pop() ?? value;
};

const KIND_RANK: Record<string, number> = { username: 0, platform: 1, historic: 2, variant: 3 };

interface WbData {
  platform?: string;
  handle?: string;
  url?: string;
  snapshots_total?: number;
  sampled?: number;
  first_seen?: string | null;
  last_seen?: string | null;
  names?: string[];
  handles?: string[];
  bios?: string[];
  follower_trend?: { at: string | null; followers: number }[];
  avatar_clusters?: { dhash: string; count: number; first: string | null; last: string | null; url: string }[];
  timeline?: {
    at: string | null;
    archive: string;
    name: string;
    handle: string | null;
    followers: number | null;
    following: number | null;
    posts: number | null;
    avatar: string | null;
    bio: string;
  }[];
}

export async function buildSummary(id: number): Promise<SummaryDTO | null> {
  const inv = await db.select().from(investigations).where(eq(investigations.id, id)).limit(1);
  if (!inv.length) return null;
  // حد الإثبات قابل للتخصيص من إعدادات التحقيق (verifiedThreshold): ما يبلغه «مثبت»، وما دونه «غير مثبت»
  const verifiedThreshold = resolveOptions(inv[0].options as Partial<InvOptions>).verifiedThreshold;
  const isConfirmedEntity = (e: { depth: number; data: Record<string, unknown>; confidence: number }) => isVerifiedEntity(e, verifiedThreshold);
  const ents = await db.select().from(entities).where(and(eq(entities.investigationId, id), eq(entities.ignored, false)));
  const res = await db
    .select({ entityId: results.entityId, module: results.module, data: results.data, ok: results.ok })
    .from(results)
    .where(and(eq(results.investigationId, id), inArray(results.module, SUMMARY_MODULES)));

  const byId = new Map(ents.map((e) => [e.id, e]));
  const rel = (e: (typeof ents)[number]) => Number(e.data?.relevance ?? e.confidence);
  const isFriend = (e: (typeof ents)[number]) => e.data?.origin === "friend";
  // البذرة لا تُعدّ ضجيجاً أبداً (قد يكون الهدف نفسه بريد دعم/حساباً عاماً)
  const noisy = (e: (typeof ents)[number]) => e.value !== inv[0].seed && isSummaryNoise(e);
  const noiseCount = ents.filter((e) => !isFriend(e) && noisy(e)).length;
  const identityEnts = ents.filter((e) => !isFriend(e) && !noisy(e));

  // ---------- الهوية المؤكّدة (لا تُلوَّث بتشابه الأسماء) ----------
  const byConfirmed = (t: string) =>
    identityEnts.filter((e) => e.type === t && isConfirmedEntity(e)).sort((a, b) => rel(b) - rel(a));
  const pick = (t: string, n = 12) => byConfirmed(t).slice(0, n).map((e) => ({ value: e.value, relevance: rel(e) }));

  // ---------- الحسابات ----------
  const accts = identityEnts.filter((e) => ACCOUNT_TYPES.has(e.type));
  const platforms: PlatformSummaryItem[] = accts
    .map((e) => {
      const corr = isConfirmedEntity(e);
      const displayHandle = e.type === "account" ? handleOf(e.value.replace(/^https?:\/\/(?:www\.)?/i, "")) : e.value;
      return {
        id: e.id,
        type: e.type,
        platform: String(e.data.platform ?? e.label ?? TYPE_LABELS[e.type] ?? e.type),
        handle: displayHandle,
        url: (e.data.url as string) ?? entityUrl(e.type, e.value),
        name: String(e.data.displayName ?? ""),
        followers: num(e.data.followers),
        following: num(e.data.following),
        posts: num(e.data.posts),
        created: (e.data.created as string) ?? null,
        lastActive: (e.data.lastActive as string) ?? null,
        avatar: (e.data.avatar as string) ?? null,
        relevance: rel(e),
        corroborated: corr,
        reasons: Array.isArray(e.data.corroboration_reasons) ? (e.data.corroboration_reasons as string[]) : [],
        collisionWarning: typeof e.data.collision_warning === "string" ? e.data.collision_warning : null,
      };
    })
    .sort((a, b) => Number(b.corroborated) - Number(a.corroborated) || b.relevance - a.relevance);

  const bios = accts
    .filter((e) => typeof e.data.bio === "string" && e.data.bio.trim() && !isBoilerplate(String(e.data.bio)) && isConfirmedEntity(e))
    .map((e) => ({
      platform: String(e.data.platform ?? e.label ?? e.type),
      handle: e.value,
      bio: String(e.data.bio).slice(0, 400),
      corroborated: true,
    }));

  const friends = ents
    .filter((e) => e.data.origin === "engage")
    .sort((a, b) => rel(b) - rel(a))
    .slice(0, 60)
    .map((e) => ({
      id: e.id,
      type: e.type,
      value: e.value,
      relation: String(e.data.relevance_reason ?? "").split(":")[1]?.split("(")[0]?.trim() || "تفاعل",
      relevance: rel(e),
    }));

  // ---------- الصلات (المتابعون والمتابَعون) — جداول داخل نتائج الحساب، لا عقد في الخريطة ----------
  const conn = await loadConnections(id);
  const connItems: ConnectionItem[] = conn.rows;
  const byLinks = (a: ConnectionItem, b: ConnectionItem) => b.parents.length - a.parents.length || b.relevance - a.relevance;
  const followersList = connItems.filter((c) => c.kind === "follower").sort(byLinks).slice(0, 1500);
  const followingList = connItems.filter((c) => c.kind === "following").sort(byLinks).slice(0, 1500);
  const othersList = connItems.filter((c) => c.kind === "connection").sort(byLinks).slice(0, 1500);
  // المشترك: نفس الحساب في قوائم حسابين أو أكثر (بغضّ النظر عن الاتجاه)
  const byValue = new Map<string, ConnectionItem & { all: Set<string> }>();
  for (const c of connItems) {
    const k = `${c.type}:${c.value.toLowerCase()}`;
    const ex = byValue.get(k);
    if (!ex) byValue.set(k, { ...c, all: new Set(c.parents.map((p) => `${p.platform}:${p.handle}`)) });
    else for (const p of c.parents) ex.all.add(`${p.platform}:${p.handle}`);
  }
  const mutual: MutualRow[] = [...byValue.values()]
    .filter((c) => c.all.size >= 2)
    .sort((a, b) => b.all.size - a.all.size)
    .slice(0, 300)
    .map((c) => ({
      key: c.key,
      entityId: c.entityId,
      url: c.url,
      type: c.type,
      value: c.value,
      name: c.name,
      avatar: c.avatar,
      links: c.all.size,
      accounts: [...c.all],
    }));

  const graphData = new Map<number, Record<string, unknown>>();
  for (const r of res) if (r.ok && r.module === "followers_graph") graphData.set(r.entityId, r.data as Record<string, unknown>);
  const accountRows: ConnectionAccountRow[] = accts
    .filter((a) => graphData.has(a.id) || conn.perAccount.has(a.id) || a.data.followers != null)
    .map((a) => {
      const g = graphData.get(a.id);
      return {
        id: a.id,
        platform: String(a.data.platform ?? (a.type === "account" ? a.value.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0] : a.label ?? a.type)),
        handle: handleOf(a.value),
        url: (a.data.url as string) ?? entityUrl(a.type, a.value),
        corroborated: isConfirmedEntity(a),
        followersListed: conn.perAccount.get(a.id)?.followers ?? Number(g?.followers_listed ?? 0),
        followingListed: conn.perAccount.get(a.id)?.following ?? Number(g?.following_listed ?? 0),
        followersTotal: num(a.data.followers),
        followingTotal: num(a.data.following),
      };
    });

  // ---------- الأسماء المستعارة والمعرّفات عبر المنصات والأرشيف ----------
  const aliasMap = new Map<string, AliasRow>();
  const addAlias = (value: string, kind: AliasRow["kind"], platform: string | null, corroborated: boolean, source: string) => {
    const v = value.trim();
    if (!v || v.length > 80 || /\s/.test(v)) return;
    const k = v.toLowerCase();
    const ex = aliasMap.get(k);
    if (ex) {
      if (corroborated && !ex.corroborated) ex.corroborated = true;
      return;
    }
    aliasMap.set(k, { value: v, kind, platform, corroborated, source });
  };
  for (const e of identityEnts) {
    if (e.type === "username") addAlias(e.value, "username", null, isConfirmedEntity(e), e.sourceModule);
  }
  // المعرّفات المكتوبة كقيمة مباشرة فقط (الروابط العامة لا تُستخرج منها معرّفات موثوقة)
  for (const a of accts) {
    if (a.type === "account" || a.value.includes("/")) continue;
    addAlias(a.value.replace(/^@/, ""), "platform", String(a.data.platform ?? a.label ?? a.type), isConfirmedEntity(a), "platform");
  }

  // ---------- ذاكرة الأرشيف + الوسائط + المعرّفات السابقة ----------
  const archive: ArchiveProfileRow[] = [];
  for (const r of res) {
    if (!r.ok) continue;
    const ent = byId.get(r.entityId);
    if (!ent) continue;
    const d = r.data as Record<string, unknown>;
    if (r.module === "wayback_profile_history") {
      const w = d as WbData;
      const corr = isConfirmedEntity(ent);
      for (const h of w.handles ?? []) addAlias(String(h), "historic", w.platform ?? null, corr, "archive");
      archive.push({
        entityId: ent.id,
        platform: String(w.platform ?? ent.label ?? ent.type),
        handle: String(w.handle ?? handleOf(ent.value)),
        url: w.url ?? entityUrl(ent.type, ent.value),
        snapshots: Number(w.snapshots_total ?? 0),
        sampled: Number(w.sampled ?? 0),
        first: w.first_seen ?? null,
        last: w.last_seen ?? null,
        names: (w.names ?? []).slice(0, 12),
        handles: (w.handles ?? []).slice(0, 12),
        bios: (w.bios ?? []).slice(0, 6),
        followerTrend: (w.follower_trend ?? []).slice(-60),
        avatarClusters: (w.avatar_clusters ?? []).slice(0, 8),
        timeline: (w.timeline ?? []).slice(-40),
        corroborated: corr,
      });
    } else if (r.module === "name_pivot") {
      const vh = (d.variant_hits as { login: string }[] | undefined) ?? [];
      for (const v of vh) addAlias(v.login, "variant", "github", false, "name-pivot");
    }
  }
  const aliases = [...aliasMap.values()]
    .sort((a, b) => Number(b.corroborated) - Number(a.corroborated) || (KIND_RANK[a.kind] ?? 9) - (KIND_RANK[b.kind] ?? 9))
    .slice(0, 250);

  // ---------- المحتوى ----------
  let tweets = 0;
  let replies = 0;
  let comments = 0;
  const arr = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  for (const r of res) {
    if (!r.ok) continue;
    const d = r.data as Record<string, unknown>;
    if (r.module === "x_engagement") {
      tweets += Number(d.sampled ?? 0);
      replies += Number((d.totals as { replies?: number } | undefined)?.replies ?? 0);
    } else if (r.module === "telegram_osint") {
      tweets += Number(d.sampled_messages ?? 0);
    } else if (r.module === "bluesky_osint") {
      tweets += Array.isArray(d.sampled_posts) ? d.sampled_posts.length : 0;
    } else if (r.module === "fediverse_osint") {
      tweets += Array.isArray(d.recent_statuses) ? d.recent_statuses.length : 0;
    } else if (r.module === "youtube_osint") {
      tweets += Array.isArray(d.recent_videos) ? d.recent_videos.length : 0;
    } else if (r.module === "tiktok_social") {
      tweets += arr(d.videos);
    } else if (r.module === "snapchat_osint") {
      tweets += arr(d.spotlight) + arr((d.story as { snaps?: unknown[] } | undefined)?.snaps);
      comments += arr(d.comments);
    } else if (r.module === "reddit_osint") {
      tweets += typeof d.posts === "number" ? d.posts : arr(d.posts);
      comments += typeof d.comments === "number" ? d.comments : arr(d.comments);
    }
  }

  const unverifiedCount = platforms.filter((p) => !p.corroborated).length;
  const quality = {
    total: ents.length,
    confirmed: ents.filter(isConfirmedEntity).length,
    unverifiedHandles: unverifiedCount,
    high: ents.filter((e) => !isFriend(e) && rel(e) >= 70).length,
    medium: ents.filter((e) => !isFriend(e) && rel(e) >= 50 && rel(e) < 70).length,
    low: ents.filter((e) => !isFriend(e) && rel(e) < 50).length,
    dropped: Number(inv[0].stats?._dropped ?? 0),
  };

  const keys = await getKeys();
  const limits: string[] = [
    "تعتمد المنصة على مصادر عامة مفتوحة وبروتوكولات تحقق تشفيرية وبصرية (SSH/PGP/ATProto/dHash) دون أي اختراق أو بيانات دخول.",
  ];
  if (unverifiedCount > 0) {
    limits.push(`فُصلت ${unverifiedCount} حسابات موسومة بـ «تشابه معرّف غير مؤكّد» عن هوية الهدف لمنع خلط بيانات غرباء يحملون نفس الاسم.`);
  }
  if (connItems.length) {
    limits.push(`الصلات (${followersList.length} متابِع · ${followingList.length} يتابَع) طبقة مستقلة: الوجود في قائمة متابعين لا يثبت صلة شخصية، لكن المتابَعين المشتركين بين عدّة حسابات مؤكّدة مؤشر قوي.`);
  }
  if (!platforms.length) limits.push("لم يُعثر على حسابات منصّية مرتبطة — جرّب المستوى «متوازن» أو «واسع».");
  if (!keys.SERPAPI_KEY && !keys.GOOGLE_CSE_KEY) limits.push("البحث يستخدم Bing وDuckDuckGo المحليين؛ أضف SerpAPI أو Google CSE لنتائج أوسع.");
  if (!keys.GITHUB_TOKEN) limits.push("GitHub API بلا توكن محدود؛ قوائم المتابعين تُقرأ من صفحات الملف العامة كبديل.");
  if (archive.length) limits.push("بيانات الأرشيف مأخوذة من لقطات Wayback الشهرية؛ قد تكون قديمة أو ناقصة بحسب تغطية الأرشيف.");
  if (noiseCount) limits.push(`حُجب ${noiseCount} عنصراً من الخلاصة كضجيج (اقتراحات منصة/حسابات مشاهير/بريد منصّات آلي) — ما زالت ظاهرة في الخريطة والتصدير.`);
  if (quality.dropped) limits.push(`أُسقط ${quality.dropped} مرشّحاً تلقائياً لوقوعه دون عتبة الصلة والتركيز.`);

  const byDom = (t: string) => ents.filter((e) => e.type === t).sort((a, b) => rel(b) - rel(a));
  return {
    target: {
      seed: inv[0].seed,
      type: inv[0].seedType,
      names: pick("name"),
      locations: pick("location"),
      emails: pick("email"),
      phones: pick("phone"),
      cryptos: byConfirmed("crypto")
        .slice(0, 10)
        .map((e) => ({ value: e.value, label: e.label, relevance: rel(e) })),
      bios: bios.slice(0, 12),
    },
    platforms,
    friends,
    content: {
      tweets,
      replies,
      comments,
      media: ents.filter((e) => e.type === "image" && !isFriend(e)).length,
      archived: ents.filter((e) => e.data.origin === "archive").length,
    },
    links: {
      domains: byDom("domain").slice(0, 30).map((e) => e.value),
      ips: byDom("ip").slice(0, 20).map((e) => e.value),
      urls: byDom("url").length,
    },
    verifiedThreshold,
    unverified: identityEnts
      .filter((e) => e.type !== "image" && !isConfirmedEntity(e))
      .sort((a, b) => rel(b) - rel(a))
      .slice(0, 300)
      .map((e) => ({ id: e.id, type: e.type, value: e.value, relevance: rel(e), source: e.sourceModule })),
    quality: { ...quality, confirmed: quality.confirmed },
    connections: {
      accounts: accountRows,
      followers: followersList,
      following: followingList,
      others: othersList,
      mutual,
      totals: { followers: followersList.length, following: followingList.length, others: othersList.length, mutual: mutual.length },
    },
    aliases,
    archive,
    limits,
    generatedAt: new Date().toISOString(),
  };
}

export function summaryToMarkdown(s: SummaryDTO): string {
  const L: string[] = [];
  L.push(
    `# تقرير NEXUS OSINT الاستخباراتي`,
    ``,
    `- **الهدف:** \`${s.target.seed}\` (${TYPE_LABELS[s.target.type] ?? s.target.type})`,
    `- **تاريخ التقرير:** ${s.generatedAt}`,
    ``,
  );
  const sec = (title: string, rows: string[]) => {
    if (rows.length) L.push(`## ${title}`, ``, ...rows, ``);
  };
  L.push(`> حد الإثبات: ما يبلغ ${s.verifiedThreshold ?? 68}% فأعلى يُدرج «بيانات مثبتة»، وما دونه في قسم «غير مثبت».`, ``);
  sec(`البيانات المثبتة (≥ ${s.verifiedThreshold ?? 68}%)`, [
    ...s.target.names.map((n) => `- 🪪 اسم: ${n.value} _(صلة ${n.relevance})_`),
    ...s.target.locations.map((n) => `- 📍 موقع: ${n.value} _(صلة ${n.relevance})_`),
    ...s.target.emails.map((n) => `- ✉ بريد: ${n.value} _(صلة ${n.relevance})_`),
    ...s.target.phones.map((n) => `- ☎ هاتف: ${n.value} _(صلة ${n.relevance})_`),
    ...s.target.cryptos.map((c) => `- ₿ محفظة/Web3: \`${c.value}\` ${c.label ? `(${c.label})` : ""}`),
  ]);

  const confirmed = s.platforms.filter((p) => p.corroborated);
  const unverified = s.platforms.filter((p) => !p.corroborated);
  if (confirmed.length) {
    sec(`الحسابات المثبتة (≥ ${s.verifiedThreshold ?? 68}%)`, [
      `| المنصة | المعرّف | الاسم | المتابعون | المنشورات | الإنشاء | القرائن |`,
      `|---|---|---|---|---|---|---|`,
      ...confirmed.map(
        (p) =>
          `| ${p.platform} | ${p.url ? `[${p.handle}](${p.url})` : p.handle} | ${p.name || "—"} | ${p.followers ?? "—"} | ${p.posts ?? "—"} | ${p.created?.slice(0, 10) ?? "—"} | ${p.reasons.join(" + ") || "هدف/ربط مباشر"} |`,
      ),
    ]);
  }
  if (unverified.length) {
    sec(`حسابات غير مثبتة — دون ${s.verifiedThreshold ?? 68}% (قد تخص أشخاصاً آخرين)`, [
      `| المنصة | المعرّف | الاسم الظاهر | ملاحظة |`,
      `|---|---|---|---|`,
      ...unverified.map((p) => `| ${p.platform} | ${p.url ? `[${p.handle}](${p.url})` : p.handle} | ${p.name || "—"} | ${p.collisionWarning || "تشابه معرّف فقط"} |`),
    ]);
  }

  const c = s.connections;
  if (c.totals.followers || c.totals.following) {
    sec("الصلات والمتابعون", [
      `- متابِعون مجمّعون: ${c.totals.followers} · متابَعون مجمّعون: ${c.totals.following} · صلات مشتركة بين حسابين أو أكثر: ${c.totals.mutual}`,
      ...c.mutual.slice(0, 25).map((m) => `- 🔗 \`${m.value}\` (${m.links}×) ← ${m.accounts.join("، ")}`),
    ]);
  }
  if (s.aliases.length) {
    sec("الأسماء المستعارة والمعرّفات", s.aliases.slice(0, 60).map((a) => `- \`${a.value}\` — ${a.kind}${a.platform ? ` @${a.platform}` : ""}${a.corroborated ? " ✓" : ""}`));
  }
  if (s.archive.length) {
    sec(
      "ذاكرة الملف الشخصي في الأرشيف",
      s.archive.flatMap((a) => [
        `- **${a.platform}:${a.handle}** — ${a.snapshots} لقطة (${a.first?.slice(0, 10) ?? "?"} → ${a.last?.slice(0, 10) ?? "?"})`,
        ...(a.names.length ? [`  - أسماء: ${a.names.join("، ")}`] : []),
        ...(a.handles.length ? [`  - معرّفات سابقة: ${a.handles.join("، ")}`] : []),
        ...(a.followerTrend.length ? [`  - المتابعون: ${a.followerTrend[0].followers} → ${a.followerTrend[a.followerTrend.length - 1].followers}`] : []),
        ...(a.avatarClusters.length ? [`  - صور ملف متميّزة: ${a.avatarClusters.length}`] : []),
      ]),
    );
  }
  sec("السِّيَر المؤكّدة (Bio)", s.target.bios.map((b) => `- **${b.platform}** @${b.handle}: ${b.bio.replace(/\n/g, " ")}`));
  sec("التفاعل والأصدقاء", s.friends.slice(0, 40).map((f) => `- ${f.value} — ${f.relation} _(${f.relevance})_`));
  if (s.unverified?.length) {
    sec(`بيانات غير مثبتة (دون ${s.verifiedThreshold}%)`, [
      `| النوع | القيمة | الثقة | المصدر |`,
      `|---|---|---|---|`,
      ...s.unverified.slice(0, 150).map((u) => `| ${TYPE_LABELS[u.type] ?? u.type} | ${u.value.replace(/\|/g, "/")} | ${u.relevance}% | ${u.source} |`),
    ]);
  }
  sec("النطاقات وعناوين IP", [...s.links.domains.map((d) => `- 🌐 ${d}`), ...s.links.ips.map((d) => `- 📡 ${d}`)]);
  L.push(`## المحتوى والوسائط`, ``, `- منشورات مرصودة: ${s.content.tweets} · ردود: ${s.content.replies} · وسائط: ${s.content.media} · أدلة مؤرشفة: ${s.content.archived}`, ``);
  L.push(`## الجودة والتحقق`, ``, `- إجمالي الكيانات ${s.quality.total} · مؤكّدة ${s.quality.confirmed} · عالية الصلة ${s.quality.high} · متوسطة ${s.quality.medium} · منخفضة ${s.quality.low} · مُسقطة ${s.quality.dropped}`, ``);
  sec("حدود وملاحظات منهجية", s.limits.map((l) => `- ${l}`));
  return L.join("\n");
}
