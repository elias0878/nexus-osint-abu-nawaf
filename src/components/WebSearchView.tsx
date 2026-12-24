"use client";
// عرض نتائج «البحث المتقدم»: حالة كل محرك + الخلاصة المقروءة + كل نتيجة مع ما قُرئ من صفحتها
// (مقاطع السياق حول ذكر الهدف، التاريخ والكاتب والصورة، البريد/الهواتف/الحسابات المجاورة)
import { useState } from "react";

type Obj = Record<string, unknown>;
interface PageRead {
  ok?: boolean;
  via?: string;
  status?: number;
  title?: string;
  description?: string;
  site?: string;
  author?: string;
  published?: string;
  image?: string;
  kind?: string;
  platform?: string;
  term_found?: boolean;
  term_count?: number;
  mentions?: string[];
  emails_near?: string[];
  phones_near?: string[];
  emails?: string[];
  phones?: string[];
  socials?: { platform: string; value: string; url: string; exact: boolean }[];
  error?: string;
}
interface Row {
  title: string;
  url: string;
  snippet: string;
  engine: string;
  found_by?: string[];
  relevant: boolean;
  verified_by?: "snippet" | "page";
  page?: PageRead;
}
interface EngineStat {
  engine: string;
  label: string;
  status: "ok" | "empty" | "blocked" | "error" | "skipped";
  total: number;
  ms: number;
  error?: string;
}

const STATUS: Record<string, [string, string]> = {
  ok: ["يعمل", "text-emerald-300 bg-emerald-500/10 ring-emerald-600/30"],
  empty: ["بلا نتائج", "text-slate-300 bg-slate-500/10 ring-slate-600/30"],
  blocked: ["محجوب مؤقتاً", "text-amber-300 bg-amber-500/10 ring-amber-600/30"],
  error: ["خطأ", "text-rose-300 bg-rose-500/10 ring-rose-600/30"],
  skipped: ["تخطٍّ", "text-slate-400 bg-slate-500/10 ring-slate-600/30"],
};

const ENGINE_SHORT: Record<string, string> = {
  x_realtime: "X·Realtime",
  yahoo_jp: "Yahoo!JP·Google",
  seznam: "Seznam",
  naver: "Naver",
  mwmbl: "Mwmbl",
  brave: "Brave",
  duckduckgo: "DDG",
  bing: "Bing",
  serpapi: "Google",
  google_cse: "Google CSE",
  searxng: "SearXNG",
};

function Highlight({ text, term }: { text: string; term: string }) {
  if (!term || term.length < 2) return <>{text}</>;
  const isPhone = /^\+?\d[\d\s-]{6,}$/.test(term);
  let re: RegExp;
  try {
    re = isPhone
      ? new RegExp(`(${term.replace(/\D/g, "").slice(-9).split("").join("[\\s\\-.()]{0,2}")})`, "g")
      : new RegExp(`(${term.replace(/^@/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "giu");
  } catch {
    return <>{text}</>;
  }
  const parts = text.split(re);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded bg-amber-400/25 px-0.5 text-amber-100">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function Chips({ label, items, tone }: { label: string; items?: string[]; tone: string }) {
  if (!items?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-[10px] text-slate-500">{label}:</span>
      {items.map((x) => (
        <span key={x} className={`mono rounded px-1.5 py-0.5 text-[10px] ring-1 ${tone}`} dir="ltr">
          {x}
        </span>
      ))}
    </div>
  );
}

interface XPost {
  id: string;
  url: string;
  text: string;
  at: string | null;
  by: string;
  name: string;
  likes: number;
  reposts: number;
  replies: number;
  media: string[];
  hashtags: string[];
  relation: "by_target" | "mentions_target" | "contains_term";
}
interface XRt {
  profile: { screen_name: string; name: string; user_id: string; avatar?: string; url: string; posts_indexed: number; first_at: string | null; last_at: string | null } | null;
  posts: XPost[];
  interactions: { handle: string; name?: string; count: number; kinds: string[] }[];
  hashtags: { tag: string; count: number }[];
  queries: { q: string; total: number; returned: number; status: number }[];
}
const REL: Record<XPost["relation"], [string, string]> = {
  by_target: ["منشور الحساب", "bg-sky-500/15 text-sky-300"],
  mentions_target: ["يذكر الهدف", "bg-violet-500/15 text-violet-300"],
  contains_term: ["يذكر المصطلح", "bg-amber-500/15 text-amber-300"],
};

function XSection({ x, term, compact }: { x: XRt; term: string; compact?: boolean }) {
  const [filter, setFilter] = useState<"all" | XPost["relation"]>("all");
  const [more, setMore] = useState(false);
  const posts = x.posts.filter((p) => filter === "all" || p.relation === filter);
  const shown = posts.slice(0, compact ? 3 : more ? 80 : 12);
  const counts = { by_target: 0, mentions_target: 0, contains_term: 0 } as Record<XPost["relation"], number>;
  x.posts.forEach((p) => counts[p.relation]++);
  return (
    <div className="space-y-2 rounded-lg border border-sky-900/50 bg-sky-500/5 p-2 text-[11px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-sky-300">𝕏 منشورات X العامة (Yahoo Realtime)</span>
        <span className="text-slate-500">{x.queries.map((q) => `${q.q}: ${q.total}`).join(" · ")}</span>
      </div>
      {x.profile && (
        <div className="flex items-center gap-2 rounded-lg bg-slate-950/60 p-2">
          {x.profile.avatar && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={x.profile.avatar} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <a href={x.profile.url} target="_blank" rel="noreferrer noopener" className="font-bold text-slate-100 hover:underline">
              {x.profile.name || x.profile.screen_name} <span className="mono text-sky-300" dir="ltr">@{x.profile.screen_name}</span>
            </a>
            <div className="text-[10px] text-slate-400">
              {x.profile.posts_indexed} منشوراً مفهرساً · آخر نشاط {x.profile.last_at?.slice(0, 10) ?? "—"} · معرّف X الرقمي <span className="mono">{x.profile.user_id}</span>
            </div>
            <div className="text-[10px] text-amber-300/80">⚠ تطابق المعرّف وحده لا يثبت أنه الشخص نفسه — قارن المحتوى واللغة والصورة.</div>
          </div>
        </div>
      )}
      {!compact && (x.interactions.length > 0 || x.hashtags.length > 0) && (
        <div className="grid gap-2 md:grid-cols-2">
          {x.interactions.length > 0 && (
            <div className="rounded-lg bg-slate-950/50 p-2">
              <div className="mb-1 font-bold text-slate-300">الحسابات المتفاعلة</div>
              <table className="w-full text-[10px]">
                <tbody>
                  {x.interactions.slice(0, 12).map((i) => (
                    <tr key={i.handle} className="border-t border-slate-800/60">
                      <td className="py-0.5">
                        <a href={`https://x.com/${i.handle}`} target="_blank" rel="noreferrer noopener" className="mono text-sky-300 hover:underline" dir="ltr">@{i.handle}</a>
                        {i.name && <span className="mr-1 text-slate-400">{i.name}</span>}
                      </td>
                      <td className="text-slate-400">{i.kinds.join("، ")}</td>
                      <td className="mono text-left text-slate-200">{i.count}×</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {x.hashtags.length > 0 && (
            <div className="rounded-lg bg-slate-950/50 p-2">
              <div className="mb-1 font-bold text-slate-300">الوسوم</div>
              <div className="flex flex-wrap gap-1">
                {x.hashtags.map((h) => (
                  <span key={h.tag} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">#{h.tag} <span className="text-slate-500">{h.count}</span></span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {!compact && (
        <div className="flex flex-wrap gap-1">
          {(["all", "by_target", "mentions_target", "contains_term"] as const).map((k) =>
            k === "all" || counts[k] ? (
              <button key={k} onClick={() => setFilter(k)} className={`rounded px-2 py-0.5 text-[10px] ring-1 ${filter === k ? "bg-sky-600 text-white ring-sky-500" : "text-slate-300 ring-slate-700"}`}>
                {k === "all" ? `الكل ${x.posts.length}` : `${REL[k][0]} ${counts[k]}`}
              </button>
            ) : null,
          )}
        </div>
      )}
      <div className="space-y-1">
        {shown.map((p) => (
          <div key={p.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className={`rounded px-1 ${REL[p.relation][1]}`}>{REL[p.relation][0]}</span>
              <span className="font-bold text-slate-200">{p.name}</span>
              <span className="mono text-sky-300" dir="ltr">@{p.by}</span>
              {p.at && <span className="text-slate-500">📅 {p.at.slice(0, 16).replace("T", " ")}</span>}
              <span className="text-slate-500">♥ {p.likes} · 🔁 {p.reposts} · 💬 {p.replies}</span>
              <a href={p.url} target="_blank" rel="noreferrer noopener" className="mr-auto text-cyan-400 hover:underline">فتح ↗</a>
            </div>
            <div className="mt-1 whitespace-pre-wrap break-words text-slate-200" dir="auto">
              <Highlight text={p.text} term={term} />
            </div>
            {p.media.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {p.media.map((m) => (
                  <a key={m} href={m} target="_blank" rel="noreferrer noopener">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-20 w-20 rounded object-cover" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {!compact && posts.length > 12 && (
        <button onClick={() => setMore((v) => !v)} className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:border-sky-600">
          {more ? "عرض أقل" : `عرض كل ${posts.length} منشوراً`}
        </button>
      )}
    </div>
  );
}

export default function WebSearchView({ d, term, compact }: { d: Obj; term: string; compact?: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const rows = (Array.isArray(d.results) ? d.results : []) as Row[];
  const stats = (Array.isArray(d.engine_stats) ? d.engine_stats : []) as EngineStat[];
  const insights = (Array.isArray(d.insights) ? d.insights : []) as string[];
  const relevant = rows.filter((r) => r.relevant);
  const others = rows.filter((r) => !r.relevant);
  const list = showAll ? [...relevant, ...others] : relevant;
  const limit = compact ? 6 : 60;
  const xrt = d.x_realtime && typeof d.x_realtime === "object" ? (d.x_realtime as XRt) : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
        <span>🔎 {String(d.total ?? rows.length)} نتيجة فريدة</span>
        <span>· ✓ ذات صلة {String(d.relevant ?? relevant.length)}</span>
        {d.pages_attempted != null && <span title="كل محاولة فتح صفحة نتيجة، بما فيها المحجوبة أو الفاشلة">· ⏱ محاولات القراءة {String(d.pages_attempted)}</span>}
        {d.pages_read != null && <span title="فقط الصفحات التي عاد منها محتوى صالح للقراءة">· 📖 محتوى مقروء {String(d.pages_read)}</span>}
        {d.pages_verified != null ? (
          <span title="صفحات مقروءة ظهر فيها الهدف داخل المحتوى لا في مقتطف المحرك فقط">· 🎯 تحقّق داخل المحتوى {String(d.pages_verified)}</span>
        ) : d.pages_with_term != null ? (
          <span>· 🎯 صفحات تذكر الهدف {String(d.pages_with_term)}</span>
        ) : null}
      </div>

      {stats.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {stats.map((s) => (
            <span key={s.engine} title={s.error ?? `${s.total} نتيجة · ${s.ms}ms`} className={`rounded px-1.5 py-0.5 text-[10px] ring-1 ${STATUS[s.status]?.[1] ?? ""}`}>
              {s.label} · {STATUS[s.status]?.[0] ?? s.status}
              {s.total ? ` · ${s.total}` : ""}
            </span>
          ))}
        </div>
      )}

      {insights.length > 0 && (
        <div className="space-y-0.5 rounded-lg border border-cyan-900/50 bg-cyan-500/5 p-2 text-[11px] text-slate-300">
          <div className="font-bold text-cyan-300">🧠 ما التقطه البحث وقرأه</div>
          {insights.map((x, i) => (
            <div key={i}>• {x}</div>
          ))}
        </div>
      )}

      {xrt && xrt.posts.length > 0 && <XSection x={xrt} term={term} compact={compact} />}

      {typeof d.empty_reason === "string" && <div className="text-[11px] text-amber-300">{d.empty_reason}</div>}
      {typeof d.web_empty_reason === "string" && <div className="text-[11px] text-amber-300/80">{d.web_empty_reason}</div>}

      {list.slice(0, limit).map((r) => {
        const p = r.page;
        return (
          <div key={r.url} className={`rounded-lg border p-2 text-[11px] ${r.relevant ? "border-emerald-900/60 bg-emerald-500/5" : "border-slate-800 bg-slate-900/40"}`}>
            <div className="flex gap-2">
              {p?.image && p.term_found && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-14 w-14 shrink-0 rounded object-cover" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
              )}
              <div className="min-w-0 flex-1">
                <a href={r.url} target="_blank" rel="noreferrer noopener" className="font-bold text-cyan-300 hover:underline">
                  <Highlight text={r.title || r.url} term={term} />
                </a>
                <div className="mono truncate text-[10px] text-slate-500" dir="ltr">
                  {r.url}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-1 text-[10px]">
                  {(r.found_by ?? [r.engine]).map((e) => (
                    <span key={e} className="rounded bg-slate-800 px-1 text-slate-300">
                      {ENGINE_SHORT[e] ?? e}
                    </span>
                  ))}
                  {r.verified_by === "page" && <span className="rounded bg-emerald-500/15 px-1 text-emerald-300">✓ أُكّد بقراءة الصفحة</span>}
                  {r.verified_by === "snippet" && <span className="rounded bg-emerald-500/10 px-1 text-emerald-300/80">✓ مطابق في المقتطف</span>}
                  {p?.ok && <span className="rounded bg-cyan-500/10 px-1 text-cyan-300">📖 قُرئت ({p.via === "reader" ? "عبر القارئ" : "مباشرة"})</span>}
                  {p && !p.ok && <span className="rounded bg-slate-700/50 px-1 text-slate-400" title={p.error}>تعذّرت القراءة</span>}
                  {p?.term_found && <span className="rounded bg-amber-500/10 px-1 text-amber-300">🎯 ذُكر {p.term_count}×</span>}
                  {p?.published && <span className="rounded bg-slate-800 px-1 text-slate-300">📅 {p.published.slice(0, 10)}</span>}
                  {p?.author && <span className="rounded bg-slate-800 px-1 text-slate-300">✍ {p.author.slice(0, 40)}</span>}
                  {p?.site && <span className="rounded bg-slate-800 px-1 text-slate-400">{p.site.slice(0, 40)}</span>}
                </div>
                {r.snippet && !p?.mentions?.length && (
                  <div className="mt-1 text-slate-400">
                    <Highlight text={r.snippet} term={term} />
                  </div>
                )}
                {p?.mentions?.length ? (
                  <div className="mt-1 space-y-1">
                    {p.mentions.slice(0, compact ? 1 : 4).map((m, i) => (
                      <blockquote key={i} className="border-r-2 border-amber-500/40 pr-2 text-slate-300">
                        <Highlight text={m} term={term} />
                      </blockquote>
                    ))}
                  </div>
                ) : null}
                {!compact && p?.ok && (
                  <div className="mt-1 space-y-0.5">
                    <Chips label="بريد بجوار الذكر" items={p.emails_near} tone="text-emerald-300 ring-emerald-700/40" />
                    <Chips label="هواتف بجوار الذكر" items={p.phones_near} tone="text-emerald-300 ring-emerald-700/40" />
                    <Chips label="حسابات بنفس المعرّف" items={p.socials?.filter((s) => s.exact).map((s) => `${s.platform}: ${s.value}`)} tone="text-cyan-300 ring-cyan-700/40" />
                    <Chips label="بريد في الصفحة" items={p.emails?.filter((e) => !p.emails_near?.includes(e))} tone="text-slate-300 ring-slate-700" />
                    <Chips label="حسابات أخرى في الصفحة" items={p.socials?.filter((s) => !s.exact).slice(0, 8).map((s) => `${s.platform}: ${s.value}`)} tone="text-slate-400 ring-slate-700" />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {others.length > 0 && !compact && (
        <button onClick={() => setShowAll((v) => !v)} className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-600">
          {showAll ? "إخفاء النتائج غير المطابقة" : `عرض ${others.length} نتيجة غير مطابقة قُرئت للتحقق`}
        </button>
      )}
    </div>
  );
}
