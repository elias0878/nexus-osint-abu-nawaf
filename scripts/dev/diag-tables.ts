// تشخيص تجاوزات التقرير: يقيس العناصر التي تتجاوز عرض الصفحة المطبوعة (A4) ويحدد الجداول السبب
import { buildReportForPdf } from "../../src/lib/engine/report-full";
import { sanitizeReportSpec, REPORT_PRESETS, DEFAULT_REPORT_SPEC } from "../../src/lib/report-spec";

const id = Number(process.argv[2] ?? 50);
const preset = REPORT_PRESETS.find((p) => p.id === (process.argv[3] ?? "full"))!;
const landscape = process.argv[4] === "landscape";
const spec = sanitizeReportSpec({ ...preset.apply(DEFAULT_REPORT_SPEC), images: "none", landscape });
(async () => {
  const built = await buildReportForPdf(id, spec);
  if (!built) throw new Error("no inv");
  const chromium = (await import("@sparticuz/chromium")).default;
  const puppeteer = (await import("puppeteer-core")).default;
  const exe = await chromium.executablePath();
  // عرض محتوى الصفحة الفعلي: A4 210mm أو 297mm - هوامش 11mm×2 ≈ 96dpi
  const px = Math.round(((landscape ? 297 : 210) - 22) / 25.4 * 96);
  const browser = await puppeteer.launch({ args: [...chromium.args, "--no-sandbox"], executablePath: exe, headless: true, defaultViewport: { width: px, height: 1400 } });
  const P = built.parts;
  const open = P.open.replace(/@page\{@bottom-center\{[^}]*\}\}/, "");
  let totalBad = 0;
  for (const [i, sec] of P.sections.entries()) {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (req) => (req.url().startsWith("data:") || req.url() === "about:blank" ? void req.continue() : void req.abort()));
    await page.setContent(open + sec.html + P.close, { waitUntil: "load" });
    const out = await page.evaluate(() => {
      const body = document.body;
      const W = body.clientWidth;
      const badges: { tag: string; cls: string; w: number; cols: number; text: string }[] = [];
      document.querySelectorAll(".content table, .content div, .content pre, .content code, .content p, .content li").forEach((el) => {
        const h = el as HTMLElement;
        const r = h.getBoundingClientRect();
        if (r.width > W + 2) badges.push({ tag: h.tagName.toLowerCase(), cls: (h.className || "").toString().slice(0, 50), w: Math.round(r.width), cols: h.tagName === "TABLE" ? (h.querySelector("thead tr") ?? h.querySelector("tr"))?.children.length ?? 0 : 0, text: (h.textContent || "").trim().slice(0, 50) });
      });
      return { W, scroll: document.documentElement.scrollWidth, badges: badges.filter(b=>b.tag==="table" || b.tag==="pre").slice(0, 8), count: badges.length };
    });
    totalBad += out.count;
    console.log(`== s${i + 1} ${sec.title} | pageW=${out.W} scrollW=${out.scroll} | wide els=${out.count}`);
    for (const b of out.badges) console.log(`   <${b.tag} class="${b.cls}"> w=${b.w} cols=${b.cols} "${b.text}"`);
    await page.close();
  }
  console.log("TOTAL wide els:", totalBad);
  await browser.close();
  process.exit(0);
})();
