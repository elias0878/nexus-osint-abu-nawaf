"use client";

import { useState } from "react";
import { TYPE_COLORS, TYPE_ICONS, TYPE_LABELS, entityUrl } from "@/lib/detect";

type Obj = Record<string, unknown>;

interface FindingRow {
  type: string;
  value: string;
  label?: string;
  how: string;
  quote: string;
  url?: string;
  at?: string;
  times: number;
  from: string;
  certainty: number;
  accepted: boolean;
  related_as?: string;
}
interface FactRow {
  kind: string;
  label: string;
  value: string;
  quote?: string;
  url?: string;
}
interface Intel {
  texts?: number;
  own_texts?: number;
  chars?: number;
  findings?: FindingRow[];
  facts?: FactRow[];
  hashtags?: { tag: string; count: number }[];
  short_links?: { url: string; resolved?: string }[];
}

const FROM_AR: Record<string, string> = { bio: "السيرة", own_post: "منشور الهدف", other: "نص غيره", page: "صفحة", ocr: "داخل صورة", search: "بحث الويب" };
const EXT = { target: "_blank", rel: "noreferrer noopener" } as const;

/** ما استُخرج من النصوص، ولكل معلومة المقطع الذي وردت فيه ومصدره */
export function TextIntelView({ intel, compact }: { intel: unknown; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const t = intel as Intel | null | undefined;
  const findings = Array.isArray(t?.findings) ? t.findings : [];
  const facts = Array.isArray(t?.facts) ? t.facts : [];
  const tags = Array.isArray(t?.hashtags) ? t.hashtags : [];
  if (!t || (!findings.length && !facts.length)) return null;
  const accepted = findings.filter((f) => f.accepted);
  const rest = findings.filter((f) => !f.accepted);
  const shown = (all ? [...accepted, ...rest] : accepted).slice(0, all ? 80 : compact ? 8 : 25);
  return (
    <section className="space-y-1.5 rounded-lg border border-emerald-900/50 bg-emerald-500/5 p-2 text-[11px]">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <b className="text-emerald-300">مستخرج من النصوص</b>
        <span className="text-slate-500">
          فُحص {t.texts ?? 0} نصاً، وصار {accepted.length} منها فروعاً
        </span>
      </div>
      {facts.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {facts.map((f, i) => (
            <span key={i} title={f.quote} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
              <span className="text-slate-500">{f.label}:</span> <bdi>{f.value}</bdi>
            </span>
          ))}
        </div>
      )}
      <ul className="space-y-1">
        {shown.map((f) => {
          const href = entityUrl(f.type, f.value);
          return (
            <li key={`${f.type}:${f.value}`} className={`rounded border p-1.5 ${f.accepted ? "border-slate-700/70 bg-slate-950/50" : "border-slate-800/60 opacity-60"}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span style={{ color: TYPE_COLORS[f.type] }} title={TYPE_LABELS[f.type]}>
                  {TYPE_ICONS[f.type]}
                </span>
                {href ? (
                  <a href={href} {...EXT} dir="ltr" className="mono break-all font-bold text-cyan-300 hover:underline">
                    {f.value}
                  </a>
                ) : (
                  <bdi className="mono break-all font-bold text-slate-100">{f.value}</bdi>
                )}
                {f.related_as && <span className="rounded bg-violet-500/15 px-1 text-violet-300">شخص مرتبط: {f.related_as}</span>}
                {f.times > 1 && <span className="text-slate-500">تكرر {f.times} مرات</span>}
                {!f.accepted && <span className="text-slate-500">لم يتفرع: القرينة ضعيفة</span>}
              </div>
              <div className="text-slate-500">
                {f.how} · {FROM_AR[f.from] ?? f.from}
                {f.at ? ` · ${f.at.slice(0, 10)}` : ""}
                {f.url && (
                  <>
                    {" · "}
                    <a href={f.url} {...EXT} className="text-cyan-400 hover:underline">
                      المصدر
                    </a>
                  </>
                )}
              </div>
              {f.quote && (
                <div dir="auto" className="mt-0.5 break-words text-slate-300">
                  «{f.quote}»
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!compact && tags.length > 0 && <div className="text-slate-500">الوسوم: {tags.slice(0, 15).map((x) => `#${x.tag}${x.count > 1 ? ` (${x.count})` : ""}`).join(" ")}</div>}
      {(rest.length > 0 || accepted.length > shown.length) && (
        <button onClick={() => setAll((v) => !v)} className="text-cyan-300 hover:underline">
          {all ? "إظهار الفروع فقط" : `إظهار الكل (${findings.length})`}
        </button>
      )}
    </section>
  );
}

interface Hit {
  title: string;
  url: string;
  domain: string;
  thumb?: string;
  image?: string;
  size?: string;
  verdict: string;
  similarity?: number;
  cropped?: boolean;
  account?: { platform: string; handle: string; is_post: boolean; type: string; value: string };
  page?: { title?: string; description?: string; author?: string; published?: string; alt?: string; caption?: string; emails?: string[]; phones?: string[]; socials?: { platform: string; value: string; url: string }[] };
  description?: string;
}

function HitCard({ h }: { h: Hit }) {
  const p = h.page;
  const contacts = [...(p?.emails ?? []), ...(p?.phones ?? [])];
  return (
    <li className="flex gap-2 rounded border border-slate-800 bg-slate-950/50 p-1.5">
      {(h.thumb || h.image) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={h.thumb || h.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-14 w-14 shrink-0 rounded object-cover" />
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {h.similarity != null && <b className={h.verdict === "exact" ? "text-emerald-300" : "text-amber-300"}>{h.similarity}%</b>}
          {h.account ? (
            <span className="rounded bg-cyan-500/15 px-1 text-cyan-300">
              {h.account.is_post ? "منشور على" : "حساب"} {h.account.platform}: <bdi>{h.account.handle}</bdi>
            </span>
          ) : (
            <span className="text-slate-400">{h.domain}</span>
          )}
          {h.cropped && <span className="text-slate-500">مقصوصة</span>}
          {h.size && <span className="mono text-slate-600">{h.size}</span>}
        </div>
        <a href={h.url} {...EXT} dir="auto" className="block truncate text-slate-200 hover:text-cyan-300 hover:underline">
          {p?.title || h.title || h.url}
        </a>
        {(p?.author || p?.published) && (
          <div className="text-slate-500">
            {p.author}
            {p.author && p.published ? " · " : ""}
            {p.published?.slice(0, 10)}
          </div>
        )}
        {(p?.caption || p?.alt) && (
          <div dir="auto" className="line-clamp-3 text-slate-400">
            بجوار الصورة: «{(p.caption || p.alt || "").slice(0, 260)}»
          </div>
        )}
        {contacts.length > 0 && (
          <div className="mono break-all text-slate-300" dir="ltr">
            {contacts.slice(0, 6).join(" · ")}
          </div>
        )}
        {(p?.socials?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-x-2">
            {p!.socials!.slice(0, 8).map((s) => (
              <a key={s.url} href={s.url} {...EXT} className="text-cyan-400 hover:underline">
                {s.platform}
              </a>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

/** نتيجة البحث بالصورة نفسها: التطابقات المتحقق منها أولاً، ثم ما لم يُتحقق منه، ثم الشبيه */
export function ReverseImageView({ d, compact }: { d: Obj; compact?: boolean }) {
  const [more, setMore] = useState(false);
  const list = (k: string) => (Array.isArray(d[k]) ? d[k] : []) as Hit[];
  const matches = list("matches");
  const unverified = list("unverified");
  const alike = list("look_alike");
  const insights = (Array.isArray(d.insights) ? d.insights : []) as string[];
  const tags = (Array.isArray(d.tags) ? d.tags : []) as string[];
  const cap = more ? 40 : compact ? 5 : 12;
  if (typeof d.skipped === "string") return <div className="text-[11px] text-slate-500">{d.skipped}</div>;
  return (
    <div className="space-y-2 text-[11px]">
      {insights.length > 0 && (
        <ul className="space-y-0.5 rounded-lg border border-cyan-900/50 bg-cyan-500/5 p-2 text-slate-300">
          {insights.map((x, i) => (
            <li key={i} dir="auto">
              {x}
            </li>
          ))}
        </ul>
      )}
      {matches.length > 0 ? (
        <>
          <b className="text-emerald-300">صفحات وحسابات تستخدم الصورة نفسها ({matches.length})</b>
          <ul className="grid gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
            {matches.slice(0, cap).map((h) => (
              <HitCard key={h.url} h={h} />
            ))}
          </ul>
        </>
      ) : (
        d.total != null && <div className="text-slate-400">لا صفحة مفهرسة تستخدم هذه الصورة نفسها.</div>
      )}
      {(matches.length > cap || unverified.length > 0 || alike.length > 0) && (
        <button onClick={() => setMore((v) => !v)} className="text-cyan-300 hover:underline">
          {more ? "إظهار أقل" : `إظهار البقية: ${Math.max(0, matches.length - cap)} تطابق، ${unverified.length} تعذّر التحقق منها، ${alike.length} شبيهة`}
        </button>
      )}
      {more && unverified.length > 0 && (
        <>
          <b className="text-amber-300">أعادها محرك الصور وتعذّر تنزيل صورتها للمقارنة</b>
          <ul className="grid gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
            {unverified.map((h) => (
              <HitCard key={h.url} h={h} />
            ))}
          </ul>
        </>
      )}
      {more && alike.length > 0 && (
        <>
          <b className="text-slate-400">صور شبيهة وليست نفسها (لا تتفرع)</b>
          <ul className="grid gap-1.5 opacity-70 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
            {alike.map((h) => (
              <HitCard key={h.url} h={h} />
            ))}
          </ul>
        </>
      )}
      {typeof d.ocr_text === "string" && d.ocr_text && (
        <div className="rounded border border-slate-800 bg-slate-950/60 p-2">
          <b className="text-slate-300">النص المكتوب داخل الصورة</b>
          <div dir="auto" className="mt-0.5 whitespace-pre-wrap break-words text-slate-300">
            {d.ocr_text}
          </div>
        </div>
      )}
      {tags.length > 0 && <div className="text-slate-500">ما تعرضه الصورة حسب المحرك: {tags.slice(0, 8).join("، ")}</div>}
    </div>
  );
}

/** لماذا أُضيف هذا الكيان: المقطع النصي الذي ورد فيه، أو الصورة المطابقة بجانب الأصل */
export function EvidenceBox({ data }: { data: Obj }) {
  const ev = data.evidence as { quote?: string; url?: string; at?: string; from?: string; times?: number } | undefined;
  const im = data.image_match as { similarity?: number; image?: string; thumb?: string; source_image?: string; found_on?: string; cropped?: boolean } | undefined;
  const facts = (Array.isArray(data.text_facts) ? data.text_facts : []) as FactRow[];
  if (!ev?.quote && !im && !facts.length) return null;
  return (
    <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2 text-[11px]">
      {im && (
        <div className="flex items-center gap-2">
          {[im.source_image, im.thumb || im.image].filter(Boolean).map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={src} alt={i ? "الصورة المطابقة" : "الصورة الأصلية"} referrerPolicy="no-referrer" className="h-14 w-14 rounded object-cover" />
          ))}
          <div className="text-emerald-300">
            الصورة نفسها، تطابق {im.similarity}%{im.cropped ? " بعد القص" : ""}
            {im.found_on && (
              <a href={im.found_on} {...EXT} className="block text-cyan-400 hover:underline">
                مكان الصورة
              </a>
            )}
          </div>
        </div>
      )}
      {ev?.quote && (
        <div>
          <span className="text-slate-500">
            ورد في {ev.from ?? "نص"}
            {ev.at ? ` بتاريخ ${ev.at.slice(0, 10)}` : ""}
            {(ev.times ?? 1) > 1 ? ` (${ev.times} مرات)` : ""}:
          </span>{" "}
          <bdi className="break-words text-slate-200">«{ev.quote}»</bdi>{" "}
          {ev.url && (
            <a href={ev.url} {...EXT} className="text-cyan-400 hover:underline">
              المصدر
            </a>
          )}
        </div>
      )}
      {facts.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {facts.map((f, i) => (
            <span key={i} title={f.quote} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
              <span className="text-slate-500">{f.label}:</span> <bdi>{f.value}</bdi>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
