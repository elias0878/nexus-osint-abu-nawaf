// المواقع المحجوبة جغرافياً عن منطقة الدوال: Yahoo! JAPAN يحجب الاتحاد الأوروبي/بريطانيا (EEA)،
// ودوال المشروع تعمل في dub1 (قرب قاعدة البيانات). عند الحجب يُعاد الطلب عبر قارئ r.jina.ai
// (يجلب من خارج الاتحاد الأوروبي): وضع النص يعيد JSON الخام، ووضع HTML يعيد الصفحة المرسومة.
import { http, type HttpOpts } from "./util";

export const GEO_BLOCKED_HOSTS = new Set(["search.yahoo.co.jp"]);
const EEA_BLOCK_RE = /欧州経済領域|European Economic Area|（EEA）/;
const EEA_REGIONS = /^(fra1|ams1|cdg1|dub1|lhr1|arn1|bru1)/i;
const geoDirectBlocked = new Map<string, number>();

export async function geoHttp(url: string, o: HttpOpts = {}): Promise<{ status: number; text: string; url: string; via: "direct" | "reader" }> {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    /* */
  }
  const knownBlocked = GEO_BLOCKED_HOSTS.has(host) && (EEA_REGIONS.test(process.env.VERCEL_REGION ?? "") || (geoDirectBlocked.get(host) ?? 0) > Date.now());
  const r = knownBlocked ? null : await http(url, o).catch(() => null);
  // 429 لمحرك يملك بديل القارئ: ننتقل إليه ربع ساعة بدل خسارة أفضل فهرس
  if (r && !(r.status === 403 || r.status === 451 || (r.status === 429 && GEO_BLOCKED_HOSTS.has(host)) || (r.status === 200 && EEA_BLOCK_RE.test(r.text.slice(0, 3000)) && GEO_BLOCKED_HOSTS.has(host)))) {
    return { status: r.status, text: r.text, url: r.url, via: "direct" };
  }
  if (!GEO_BLOCKED_HOSTS.has(host)) return { status: r?.status ?? 0, text: r?.text ?? "", url: r?.url ?? url, via: "direct" };
  if (!knownBlocked) geoDirectBlocked.set(host, Date.now() + (r?.status === 429 ? 15 * 60_000 : 6 * 3600_000));
  const isApi = /\/api\//.test(url);
  const rr = await http(`https://r.jina.ai/${url}`, {
    timeout: Math.max(20000, o.timeout ?? 0),
    signal: o.signal,
    trusted: true,
    gatePriority: true,
    maxBytes: o.maxBytes ?? 3_000_000,
    headers: { "X-Return-Format": isApi ? "text" : "html", ...(o.headers?.["accept-language"] ? { "accept-language": o.headers["accept-language"] } : {}) },
  }).catch(() => null);
  if (!rr || rr.status !== 200 || EEA_BLOCK_RE.test(rr.text.slice(0, 2000))) return { status: r?.status ?? rr?.status ?? 0, text: r?.text ?? "", url, via: "direct" };
  let text = rr.text;
  // وضع HTML لـ JSON: يُلفّ داخل <pre>
  if (isApi && !text.trimStart().startsWith("{")) {
    const m = text.match(/<pre[^>]*>([\s\S]*?)<\/pre>/);
    if (m) text = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  }
  return { status: 200, text, url, via: "reader" };
}
