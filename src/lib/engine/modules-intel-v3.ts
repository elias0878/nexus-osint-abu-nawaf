// وحدات الجيل الثالث (v3) — ذكاء المؤسسات والربط المتقاطع للمتتبّعات والتقييم المنهجي Admiralty
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { entities as entitiesT, results as resultsT } from "@/db/schema";
import { collectNegativeFindings, gradeEntity } from "./admiralty";
import { dedupeCandidates, urlToCandidate } from "./helpers";
import { fail, ok, type Candidate, type ModuleDef } from "./types";
import { getJson, hostOf, http, normAr } from "./util";

/* =============================== 1. org_registry (GLEIF LEI + OpenAlex + Wikipedia AR/EN) =============================== */

interface GleifRecord {
  id: string;
  attributes?: {
    entity?: {
      legalName?: { name?: string };
      otherNames?: { name?: string }[];
      legalAddress?: { addressLines?: string[]; city?: string; region?: string; country?: string; postalCode?: string };
      headquartersAddress?: { city?: string; country?: string };
      jurisdiction?: string;
      status?: string;
      category?: string;
      creationDate?: string;
      registeredAs?: string;
    };
    registration?: {
      status?: string;
      initialRegistrationDate?: string;
      lastUpdateDate?: string;
      managingLou?: string;
    };
  };
}

interface OpenAlexInst {
  id?: string;
  display_name?: string;
  country_code?: string;
  type?: string;
  homepage_url?: string;
  works_count?: number;
  cited_by_count?: number;
  associated_institutions?: { display_name?: string; relationship?: string; country_code?: string }[];
  ror?: string;
}

const orgRegistry: ModuleDef = {
  id: "org_registry",
  name: "سجل المؤسسات والأكاديميا (GLEIF LEI · OpenAlex · Wikipedia)",
  category: "identity",
  accepts: ["name", "domain"],
  collect: "contacts",
  description:
    "يفحص الكيان في السجل القانوني العالمي للمؤسسات GLEIF (LEI)، وقاعدة OpenAlex للمؤسسات الأكاديمية والبحثية، وملخصات Wikipedia العربية والإنجليزية لاستخراج المقر والاختصاص القضائي والموقع الرسمي والكيانات التابعة.",
  async run(ctx) {
    const raw = ctx.entity.value.trim();
    const query =
      ctx.entity.type === "domain"
        ? raw.replace(/^www\./i, "").split(".")[0].replace(/[-_]+/g, " ").trim()
        : raw;
    if (query.length < 3) {
      return ok({ skipped: "اسم قصير جداً للبحث في السجلات المؤسسية" }, [], { engine: "gleif+openalex+wiki" });
    }

    const qNorm = normAr(query);
    const hasAr = /[\u0600-\u06FF]/.test(query);
    const wikiLang = hasAr ? "ar" : "en";

    const [gleifRes, oaRes, wikiRes] = await Promise.all([
      getJson<{ data?: GleifRecord[] }>(
        `https://api.gleif.org/api/v1/lei-records?filter[fulltext]=${encodeURIComponent(query)}&page[size]=5`,
        { signal: ctx.signal, trusted: true, timeout: 11000, headers: { accept: "application/vnd.api+json" } },
      ).catch(() => null),
      getJson<{ results?: OpenAlexInst[] }>(
        `https://api.openalex.org/institutions?search=${encodeURIComponent(query)}&per-page=3`,
        { signal: ctx.signal, trusted: true, timeout: 10000 },
      ).catch(() => null),
      http(
        `https://${wikiLang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.replace(/\s+/g, "_"))}`,
        { signal: ctx.signal, trusted: true, timeout: 9000, headers: { accept: "application/json" } },
      ).catch(() => null),
    ]);

    const cands: Candidate[] = [];
    const gleifMatches = (gleifRes?.data?.data ?? [])
      .map((r) => {
        const ent = r.attributes?.entity;
        const legalName = ent?.legalName?.name ?? "";
        const reg = r.attributes?.registration;
        const matchExact = normAr(legalName) === qNorm || (ent?.otherNames ?? []).some((o) => normAr(o.name ?? "") === qNorm);
        const matchContains = normAr(legalName).includes(qNorm) || qNorm.includes(normAr(legalName));
        if (!legalName || (!matchExact && !matchContains)) return null;
        return {
          lei: r.id,
          legal_name: legalName,
          exact: matchExact,
          status: ent?.status ?? reg?.status ?? null,
          jurisdiction: ent?.jurisdiction ?? null,
          registered_as: ent?.registeredAs ?? null,
          hq_city: ent?.headquartersAddress?.city ?? ent?.legalAddress?.city ?? null,
          hq_country: ent?.headquartersAddress?.country ?? ent?.legalAddress?.country ?? null,
          created_at: ent?.creationDate ?? reg?.initialRegistrationDate ?? null,
          last_updated: reg?.lastUpdateDate ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const institutions = (oaRes?.data?.results ?? [])
      .filter((x) => {
        const dn = normAr(x.display_name ?? "");
        return dn && (dn === qNorm || dn.includes(qNorm) || (qNorm.length >= 5 && qNorm.includes(dn)));
      })
      .map((x) => ({
        name: x.display_name,
        type: x.type ?? null,
        country: x.country_code ?? null,
        homepage: x.homepage_url ?? null,
        ror: x.ror ?? null,
        works_count: x.works_count ?? 0,
        cited_by_count: x.cited_by_count ?? 0,
        associated: (x.associated_institutions ?? []).slice(0, 8).map((a) => ({
          name: a.display_name,
          rel: a.relationship,
          country: a.country_code,
        })),
      }));

    let wiki: { title: string; description?: string; extract?: string; url?: string; type?: string; lang: string } | null = null;
    if (wikiRes?.ok) {
      try {
        const w = JSON.parse(wikiRes.text) as {
          type?: string;
          title?: string;
          description?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
        };
        if (w.title && w.type !== "disambiguation" && w.extract) {
          wiki = {
            title: w.title,
            description: w.description,
            extract: w.extract.slice(0, 700),
            url: w.content_urls?.desktop?.page,
            type: w.type,
            lang: wikiLang,
          };
        }
      } catch {
        /* ignore bad json */
      }
    }

    if (!gleifMatches.length && !institutions.length && !wiki) {
      return ok(
        {
          query,
          empty: true,
          empty_reason: "لا مطابقة في GLEIF أو OpenAlex أو Wikipedia",
        },
        [],
        { engine: "gleif+openalex+wiki" },
      );
    }

    // استخراج مرشحين فقط عند المطابقة الدقيقة أو عند عمق 0
    for (const g of gleifMatches) {
      if (g.exact && g.hq_country) {
        const loc = [g.hq_city, g.hq_country].filter(Boolean).join(", ");
        cands.push({
          type: "location",
          value: loc,
          relation: `مقر قانوني في سجل GLEIF (${g.lei})`,
          confidence: ctx.entity.depth === 0 ? 84 : 74,
          origin: "infra",
          corroborated: g.exact,
        });
      }
    }
    for (const inst of institutions) {
      if (inst.homepage && /^https?:\/\//i.test(inst.homepage)) {
        const c = urlToCandidate(inst.homepage, 78, "infra", `الموقع الرسمي في OpenAlex (${inst.name})`);
        if (c) cands.push(c);
      }
      if (inst.country && ctx.entity.depth === 0) {
        cands.push({
          type: "location",
          value: inst.country,
          relation: `دولة المؤسسة في OpenAlex (${inst.name})`,
          confidence: 70,
          origin: "infra",
        });
      }
    }

    return ok(
      {
        query,
        gleif_records: gleifMatches,
        openalex_institutions: institutions,
        wikipedia_summary: wiki,
      },
      dedupeCandidates(cands),
      { engine: "gleif+openalex+wiki" },
    );
  },
};

/* =============================== 2. tracker_correlator (ربط المتتبّعات + تقييم Admiralty + النتائج السلبية) =============================== */

const GENERIC_TRACKER_NOISE = new Set([
  "ca-pub-0000000000000000",
  "GTM-XXXX",
  "UA-XXXX-Y",
  "G-XXXXXXXXXX",
]);

function extractTrackersFromBlob(raw: unknown): { kind: string; id: string }[] {
  const out: { kind: string; id: string }[] = [];
  const seen = new Set<string>();
  const add = (kind: string, id: string) => {
    const clean = id.trim();
    if (!clean || GENERIC_TRACKER_NOISE.has(clean)) return;
    const key = `${kind}:${clean.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ kind, id: clean });
  };

  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    if (Array.isArray(rec.trackers)) {
      for (const t of rec.trackers) {
        if (t && typeof t === "object") {
          const obj = t as Record<string, unknown>;
          const id = String(obj.id ?? obj.value ?? "");
          const kind = String(obj.kind ?? obj.type ?? obj.name ?? "tracker");
          if (id) add(kind, id);
        } else if (typeof t === "string") {
          add("tracker", t);
        }
      }
    }
    if (Array.isArray(rec.verifications)) {
      for (const v of rec.verifications) {
        if (v && typeof v === "object") {
          const obj = v as Record<string, unknown>;
          const id = String(obj.token ?? obj.value ?? obj.id ?? "");
          const kind = String(obj.provider ?? obj.name ?? "site-verification");
          if (id) add(`verify:${kind}`, id);
        }
      }
    }
    const adsTxt = rec.ads_txt as { publisher_ids?: string[] } | undefined;
    if (adsTxt && Array.isArray(adsTxt.publisher_ids)) {
      for (const pid of adsTxt.publisher_ids) add("AdSense/ads.txt", pid);
    }
  }

  let text = "";
  try {
    text = JSON.stringify(raw ?? "");
  } catch {
    return out;
  }
  if (text.length > 200_000) text = text.slice(0, 200_000);
  for (const m of text.matchAll(/\b(G-[A-Z0-9]{7,12}|UA-\d{4,10}-\d{1,3}|GTM-[A-Z0-9]{4,9}|ca-pub-\d{10,20}|pub-\d{10,20})\b/g)) {
    const tok = m[1];
    const kind = tok.startsWith("GTM-")
      ? "Google Tag Manager"
      : tok.startsWith("G-")
        ? "Google Analytics 4"
        : tok.startsWith("UA-")
          ? "Universal Analytics"
          : "Google AdSense";
    add(kind, tok);
  }
  return out;
}

const trackerCorrelator: ModuleDef = {
  id: "tracker_correlator",
  name: "الربط المتقاطع للمتتبّعات · مصفوفة Admiralty · النتائج السلبية",
  category: "analytics",
  accepts: ["username", "email", "phone", "name", "domain", "url", "keyword", "ip", "crypto"],
  post: true,
  description:
    "يُشغَّل تلقائياً في ختام التحقيق: يطابق معرّفات التتبع والإعلانات والتحقق (GA4 / GTM / AdSense / ads.txt / site-verification) بين النطاقات لكشف المشغّل المشترك، ويحسب مصفوفة Admiralty (A–F / 1–6) للكيانات، ويوثّق النتائج السلبية والفحوص غير المدعومة بأمانة استخبارية.",
  async run(ctx) {
    try {
      const ents = await ctx.allEntities();
      const entById = new Map(ents.map((e) => [e.id, e]));

      // 1. جمع المتتبّعات وربطها بالنطاقات
      const [webContentRows, pageScrapeRows, domainRows, archiveContentRows] = await Promise.all([
        ctx.resultsOf("web_content").catch(() => []),
        ctx.resultsOf("page_scrape").catch(() => []),
        ctx.resultsOf("domain_intel").catch(() => []),
        ctx.resultsOf("archive_content").catch(() => []),
      ]);

      const trackerIndex = new Map<string, { kind: string; id: string; hosts: Set<string>; entityIds: Set<number> }>();
      const registerTrackers = (rows: { entityId: number; data: unknown }[]) => {
        for (const r of rows) {
          const ent = entById.get(r.entityId);
          if (!ent) continue;
          const host = ent.type === "domain" ? ent.value.toLowerCase() : hostOf(ent.value);
          if (!host) continue;
          for (const tr of extractTrackersFromBlob(r.data)) {
            const k = `${tr.kind.toLowerCase()}|${tr.id.toLowerCase()}`;
            let entry = trackerIndex.get(k);
            if (!entry) {
              entry = { kind: tr.kind, id: tr.id, hosts: new Set(), entityIds: new Set() };
              trackerIndex.set(k, entry);
            }
            entry.hosts.add(host);
            entry.entityIds.add(r.entityId);
          }
        }
      };

      registerTrackers(webContentRows);
      registerTrackers(pageScrapeRows);
      registerTrackers(domainRows);
      registerTrackers(archiveContentRows);

      const allTrackers = [...trackerIndex.values()].map((t) => ({
        kind: t.kind,
        id: t.id,
        hosts: [...t.hosts].sort(),
        host_count: t.hosts.size,
      }));
      const sharedClusters = allTrackers
        .filter((t) => t.host_count >= 2)
        .sort((a, b) => b.host_count - a.host_count);

      // 2. مصفوفة التقييم المنهجي NATO / Admiralty
      const byGrade = new Map<string, number>();
      const byRel = new Map<string, number>();
      const byCred = new Map<string, number>();
      let verifiedHighCount = 0;

      for (const e of ents) {
        const storedGrade = typeof e.data?.admiralty === "string" ? e.data.admiralty : null;
        const g =
          storedGrade && /^[A-F][1-6]$/.test(storedGrade)
            ? { code: storedGrade, reliability: storedGrade[0], credibility: storedGrade[1] }
            : (() => {
                const gr = gradeEntity({
                  depth: e.depth,
                  origin: typeof e.data?.origin === "string" ? e.data.origin : "search",
                  sourceModule: e.sourceModule,
                  corroborated: e.data?.corroborated === true,
                  provisional: e.data?.provisional === true,
                  conflict: e.data?.conflict === true,
                  confidence: e.confidence ?? 50,
                  corroborationReasons: Array.isArray(e.data?.corroboration_reasons) ? e.data.corroboration_reasons : [],
                });
                return { code: gr.code, reliability: gr.reliability, credibility: String(gr.credibility) };
              })();
        byGrade.set(g.code, (byGrade.get(g.code) ?? 0) + 1);
        byRel.set(g.reliability, (byRel.get(g.reliability) ?? 0) + 1);
        byCred.set(g.credibility, (byCred.get(g.credibility) ?? 0) + 1);
        if ((g.reliability === "A" || g.reliability === "B") && (g.credibility === "1" || g.credibility === "2")) {
          verifiedHighCount++;
        }
      }

      // 3. توثيق النتائج السلبية والفحوص غير المدعومة من جدول results الفعلي
      const invIdRow = await db
        .select({ investigationId: entitiesT.investigationId })
        .from(entitiesT)
        .where(eq(entitiesT.id, ctx.entity.id))
        .limit(1);
      const invId = invIdRow[0]?.investigationId;
      const resultRows = invId
        ? await db
            .select({
              entityId: resultsT.entityId,
              module: resultsT.module,
              engine: resultsT.engine,
              data: resultsT.data,
              createdAt: resultsT.createdAt,
            })
            .from(resultsT)
            .where(eq(resultsT.investigationId, invId))
            .orderBy(desc(resultsT.id))
            .limit(800)
        : [];
      const negativeFindings = collectNegativeFindings(
        resultRows.map((r) => ({
          module: r.module,
          engine: r.engine,
          entityValue: entById.get(r.entityId)?.value ?? String(r.entityId),
          data: r.data,
          createdAt: r.createdAt,
        })),
      );

      // 4. مرشّحون للـ Pivot عند وجود نفس المعرّف الإعلاني/التحليلي عبر عدة نطاقات
      const cands: Candidate[] = [];
      for (const sc of sharedClusters.slice(0, 6)) {
        cands.push({
          type: "keyword",
          value: sc.id,
          label: `${sc.kind} مشترك (${sc.host_count} نطاقات)`,
          relation: `معرّف تتبع مشترك يربط: ${sc.hosts.slice(0, 4).join(" · ")}`,
          confidence: 88,
          origin: "infra",
          corroborated: true,
          terminal: true,
          data: { kind: sc.kind, shared_hosts: sc.hosts },
        });
      }

      return ok(
        {
          total_trackers_found: allTrackers.length,
          shared_tracker_clusters: sharedClusters,
          trackers: allTrackers.slice(0, 60),
          admiralty_matrix: {
            total_entities: ents.length,
            high_confidence_ab12: verifiedHighCount,
            by_code: Object.fromEntries([...byGrade.entries()].sort()),
            by_reliability: Object.fromEntries([...byRel.entries()].sort()),
            by_credibility: Object.fromEntries([...byCred.entries()].sort()),
          },
          negative_findings: negativeFindings,
        },
        dedupeCandidates(cands),
        { engine: "intel-v3-correlator" },
      );
    } catch (e) {
      return fail(e instanceof Error ? e.message : "فشل تحليل الارتباط v3");
    }
  },
};

export const INTEL_V3_MODULES: ModuleDef[] = [orgRegistry, trackerCorrelator];
