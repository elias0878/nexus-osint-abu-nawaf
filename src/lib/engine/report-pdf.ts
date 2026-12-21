import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ReportSpec } from "@/lib/report-spec";
import { IMAGE_WIDTH } from "@/lib/report-spec";
import { buildReportForPdf, PDF_MEDIA_PREFIX } from "./report-full";
import { loadMediaMap, resizedMedia, warmMedia, type MediaBlob } from "./media-cache";

/**
 * توليد التقرير PDF داخل الخادم (Chromium بلا واجهة):
 * 1) بناء HTML للأقسام المختارة فقط  2) تجهيز الصور المستخدمة من ذاكرة الوسائط (وجلب الناقص ضمن ميزانية)
 * 3) طباعة PDF بخطوط عربية مضمّنة مع فهرس إشارات (Bookmarks) وترقيم صفحات.
 * الصور تُخدم للمتصفح الداخلي عبر اعتراض الطلبات — الصورة المكرّرة تُحمَّل مرة واحدة فيبقى الملف أصغر.
 */

const PERMANENT = /^https?:\/\/([a-z0-9-]+\.)*(archive\.org|arquivo\.pt|archive\.ph|wikimedia\.org|wikipedia\.org)\//i;

export interface PdfResult {
  pdf: Buffer;
  ref: string;
  pages: number;
  sections: number;
  images: { used: number; embedded: number; missing: number };
  ms: { build: number; media: number; render: number; total: number };
}

function installFonts() {
  const dst = path.join(process.env.FONTCONFIG_PATH || path.join(/* turbopackIgnore: true */ os.tmpdir(), "fonts"), "nexus");
  const src = [
    path.join(/* turbopackIgnore: true */ process.cwd(), ["assets", "fonts"].join(path.sep)),
    path.join(/* turbopackIgnore: true */ __dirname, ["assets", "fonts"].join(path.sep)),
  ].find((d) => fs.existsSync(d));
  if (!src) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    const t = path.join(dst, f);
    if (!fs.existsSync(t)) fs.copyFileSync(path.join(src, f), t);
  }
}

const missingSvg = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" fill="#f1f5f9" stroke="#cbd5e1"/><text x="160" y="96" font-size="15" text-anchor="middle" fill="#64748b" font-family="Noto Sans Arabic, sans-serif">الصورة غير متاحة من المصدر</text><text x="160" y="126" font-size="13" text-anchor="middle" fill="#94a3b8" font-family="Noto Sans Arabic, sans-serif">الرابط مذكور أسفلها</text></svg>`,
);

export async function renderReportPdf(id: number, spec: ReportSpec, o: { deadline: number }): Promise<PdfResult | null> {
  const t0 = Date.now();
  const built = await buildReportForPdf(id, spec);
  if (!built) return null;
  const tBuild = Date.now();

  // الصور المستخدمة فعلاً: المؤقتة (CDN) أولاً ثم الأرشيفية
  const used = built.media.map((u, i) => ({ u, i })).filter((x) => x.u);
  const blobs = new Map<number, MediaBlob>();
  const width = IMAGE_WIDTH[spec.images];
  if (used.length && width) {
    const urls = [...new Set(used.map((x) => x.u))].sort((a, b) => Number(PERMANENT.test(a)) - Number(PERMANENT.test(b)));
    // ميزانية الجلب: ما يتبقى بعد حجز وقت الطباعة
    const budget = Math.max(0, Math.min(150_000, o.deadline - Date.now() - 110_000));
    const w = await warmMedia(id, urls, budget, 12).catch(() => null);
    if (w?.pending && o.deadline - Date.now() > 130_000) {
      await new Promise((r) => setTimeout(r, 4000));
      await warmMedia(id, urls, Math.min(60_000, o.deadline - Date.now() - 115_000), 3).catch(() => null);
    }
    const map = await loadMediaMap(id, urls);
    for (const { u, i } of used) {
      const b = map.get(u);
      if (b) blobs.set(i, await resizedMedia(b, width));
    }
  }
  const tMedia = Date.now();

  // على serverless: شجرة الأدوات المثبّتة تشغل /tmp (512MB) — لا تكفي مع Chromium.
  // الأدوات تستأنف نفسها تلقائياً عند الاستخدام التالي (ensureToolsReady)، لذا نُفضي لها المكان الآن.
  if (process.env.VERCEL) {
    const { freeServerlessTmp } = await import("./runtime-tools");
    await freeServerlessTmp().catch(() => {});
  }
  const chromium = (await import("@sparticuz/chromium")).default;
  const puppeteer = (await import("puppeteer-core")).default;
  const exe = await chromium.executablePath();
  installFonts();
  const browser = await puppeteer.launch({ args: [...chromium.args, "--font-render-hinting=none"], executablePath: exe, headless: true, defaultViewport: { width: 1200, height: 1600 } });
  // ترقيم الصفحات يُختم بعد الدمج (أرقام موحّدة لكل الملف)
  const P = built.parts;
  const open = P.open.replace(/@page\{@bottom-center\{[^}]*\}\}/, "");
  const printPart = async (inner: string): Promise<Uint8Array> => {
    for (let attempt = 0; ; attempt++) {
      const page = await browser.newPage();
      try {
        await page.setRequestInterception(true);
        page.on("request", (req) => {
          const url = req.url();
          if (url.startsWith(PDF_MEDIA_PREFIX)) {
            const b = blobs.get(Number(url.slice(PDF_MEDIA_PREFIX.length)));
            void req.respond(b ? { status: 200, contentType: b.contentType || "image/jpeg", body: b.bytes } : { status: 200, contentType: "image/svg+xml", body: missingSvg });
            return;
          }
          if (url.startsWith("data:") || url === "about:blank") return void req.continue();
          void req.abort(); // لا طلبات خارجية أثناء الطباعة (التقرير مكتفٍ ذاتياً)
        });
        await page.setContent(open + inner + P.close, { waitUntil: "load", timeout: Math.max(20_000, o.deadline - Date.now() - 20_000) });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        return await page.pdf({ printBackground: true, preferCSSPageSize: true, tagged: false, timeout: Math.max(20_000, o.deadline - Date.now() - 8_000) });
      } catch (e) {
        if (attempt >= 1 || o.deadline - Date.now() < 25_000) throw e;
      } finally {
        await page.close().catch(() => {});
      }
    }
  };
  try {
    // كل قسم يُطبع وحده (وأجزاء الأقسام الضخمة كذلك) — ذاكرة محدودة وثبات مع التحقيقات الثقيلة، ثم دمج
    const { PDFDocument } = await import("pdf-lib");
    const secDocs: { title: string; docs: Uint8Array[] }[] = [];
    for (const sec of P.sections) {
      const pieces = splitTopLevel(sec.html, PIECE_CHARS);
      const docs: Uint8Array[] = [];
      for (const piece of pieces) docs.push(await printPart(piece));
      secDocs.push({ title: sec.title, docs });
    }
    const signDoc = P.sign ? await printPart(P.sign) : null;
    const coverDoc = P.cover ? await printPart(P.cover) : null;
    const pageCount = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();
    const coverPages = coverDoc ? await pageCount(coverDoc) : 0;
    const secPages: number[] = [];
    for (const sd of secDocs) {
      let n = 0;
      for (const d of sd.docs) n += await pageCount(d);
      secPages.push(n);
    }
    // الفهرس بأرقام الصفحات: تقدير أولي لطوله ثم إعادة إن تغيّر
    let tocDoc: Uint8Array | null = null;
    let tocPages = 0;
    const startPages = (tp: number) => {
      const out: number[] = [];
      let at = coverPages + tp + 1;
      for (const n of secPages) {
        out.push(at);
        at += n;
      }
      return out;
    };
    if (P.toc()) {
      tocDoc = await printPart(P.toc(startPages(1)));
      tocPages = await pageCount(tocDoc);
      if (tocPages !== 1) tocDoc = await printPart(P.toc(startPages(tocPages)));
    }
    const starts = startPages(tocPages);

    const out = await PDFDocument.create();
    const append = async (b: Uint8Array) => {
      const src = await PDFDocument.load(b);
      const pages = await out.copyPages(src, src.getPageIndices());
      for (const pg of pages) out.addPage(pg);
    };
    if (coverDoc) await append(coverDoc);
    if (tocDoc) await append(tocDoc);
    for (const sd of secDocs) for (const d of sd.docs) await append(d);
    if (signDoc) await append(signDoc);
    await stampAndOutline(out, built.ref, secDocs.map((x, i) => ({ title: x.title, page: starts[i] - 1 })), { coverPages, tocPages });
    out.setTitle(`${built.ref} — تقرير NEXUS OSINT`);
    out.setAuthor("فريق ابونواف — قسم الاستخبارات مفتوحة المصدر OSINT");
    out.setCreator("NEXUS OSINT");
    out.setProducer("NEXUS OSINT");
    const pdf = Buffer.from(await out.save({ useObjectStreams: true }));
    const tEnd = Date.now();
    return {
      pdf,
      ref: built.ref,
      pages: out.getPageCount(),
      sections: built.sections,
      images: { used: used.length, embedded: blobs.size, missing: width ? used.length - blobs.size : 0 },
      ms: { build: tBuild - t0, media: tMedia - tBuild, render: tEnd - tMedia, total: tEnd - t0 },
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

const PIECE_CHARS = Number(process.env.NEXUS_PDF_PIECE_CHARS ?? 900_000);

/**
 * تقسيم HTML قسم ضخم إلى أجزاء عند حدود عليا آمنة (عنوان h3 أو بطاقة كيان) دون كسر الجداول/القوائم.
 * يُبقي غلاف <section …><h2>…</h2> في الجزء الأول، ويغلق/يفتح الوسم section في الأجزاء التالية.
 */
function splitTopLevel(html: string, max: number): string[] {
  if (html.length <= max) return [html];
  const headEnd = html.indexOf("</h2>");
  const openTag = html.slice(0, html.indexOf(">") + 1); // <section class="sec" id="sN">
  if (headEnd < 0 || !html.endsWith("</section>")) return [html];
  const inner = html.slice(headEnd + 5, -"</section>".length);
  const cuts: number[] = [];
  const re = /<(\/?)(div|table|ul|ol|section|figure|h3)\b[^>]*>/gi;
  let depth = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) {
    const tag = m[2].toLowerCase();
    if (tag === "h3") {
      if (!m[1] && depth === 0 && m.index - last > max * 0.5) {
        cuts.push(m.index);
        last = m.index;
      }
      continue;
    }
    if (m[1]) depth = Math.max(0, depth - 1);
    else {
      if (depth === 0 && /class="(ent|post|card)"/.test(m[0]) && m.index - last > max * 0.5) {
        cuts.push(m.index);
        last = m.index;
      }
      depth++;
    }
  }
  if (!cuts.length) return [html];
  const segs: string[] = [];
  let from = 0;
  for (const c of [...cuts, inner.length]) {
    segs.push(inner.slice(from, c));
    from = c;
  }
  // دمج القطع الصغيرة المتتالية حتى الحد
  const merged: string[] = [];
  for (const sg of segs) {
    if (merged.length && merged[merged.length - 1].length + sg.length <= max) merged[merged.length - 1] += sg;
    else merged.push(sg);
  }
  const contTag = openTag.replace('class="sec"', 'class="sec cont"');
  return merged.map((sg, i) => (i === 0 ? `${html.slice(0, headEnd + 5)}${sg}</section>` : `${contTag}${sg}</section>`));
}

/** ترقيم موحّد «صفحة X / Y» + المرجع، وفهرس إشارات (Bookmarks) للأقسام */
async function stampAndOutline(doc: import("pdf-lib").PDFDocument, _ref: string, secs: { title: string; page: number }[], o: { coverPages: number; tocPages: number }) {
  const { StandardFonts, rgb, PDFName, PDFString, PDFHexString, PDFNumber, PDFArray, PDFDict } = await import("pdf-lib");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;
  pages.forEach((pg, i) => {
    if (i < o.coverPages) return;
    const { width } = pg.getSize();
    const label = `${i + 1} / ${total}`;
    const tw = font.widthOfTextAtSize(label, 8.5);
    pg.drawText(label, { x: (width - tw) / 2, y: 14, size: 8.5, font, color: rgb(0.39, 0.45, 0.55) });
  });
  if (!secs.length) return;
  // فهرس الإشارات (مسطّح: إشارة لكل قسم)
  const ctx = doc.context;
  const outlineRef = ctx.nextRef();
  const items = [
    ...(o.tocPages ? [{ title: "فهرس المحتويات", page: o.coverPages }] : []),
    ...secs,
  ].filter((x) => x.page >= 0 && x.page < total);
  const refs = items.map(() => ctx.nextRef());
  items.forEach((it, i) => {
    const d = PDFDict.withContext(ctx);
    d.set(PDFName.of("Title"), PDFHexString.fromText(it.title));
    d.set(PDFName.of("Parent"), outlineRef);
    if (i > 0) d.set(PDFName.of("Prev"), refs[i - 1]);
    if (i < items.length - 1) d.set(PDFName.of("Next"), refs[i + 1]);
    const dest = PDFArray.withContext(ctx);
    dest.push(pages[it.page].ref);
    dest.push(PDFName.of("Fit"));
    d.set(PDFName.of("Dest"), dest);
    ctx.assign(refs[i], d);
  });
  const outline = PDFDict.withContext(ctx);
  outline.set(PDFName.of("Type"), PDFName.of("Outlines"));
  outline.set(PDFName.of("First"), refs[0]);
  outline.set(PDFName.of("Last"), refs[refs.length - 1]);
  outline.set(PDFName.of("Count"), PDFNumber.of(refs.length));
  ctx.assign(outlineRef, outline);
  doc.catalog.set(PDFName.of("Outlines"), outlineRef);
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  void PDFString;
}
