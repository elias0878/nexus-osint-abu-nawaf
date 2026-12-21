// يتتبّع سلسلة العناصر الأعرض داخل القسم لمعرفة مصدر التمدد الحقيقي
import { buildReportForPdf } from "../../src/lib/engine/report-full";
import { sanitizeReportSpec, REPORT_PRESETS, DEFAULT_REPORT_SPEC } from "../../src/lib/report-spec";
const id = Number(process.argv[2] ?? 50);
(async () => {
  const spec = sanitizeReportSpec({ ...REPORT_PRESETS.find((p) => p.id === "full")!.apply(DEFAULT_REPORT_SPEC), images: "none" });
  const built = await buildReportForPdf(id, spec);
  const chromium = (await import("@sparticuz/chromium")).default;
  const puppeteer = (await import("puppeteer-core")).default;
  const browser = await puppeteer.launch({ args: [...chromium.args, "--no-sandbox"], executablePath: await chromium.executablePath(), headless: true, defaultViewport: { width: 711, height: 1400 } });
  const P = built!.parts;
  const open = P.open.replace(/@page\{@bottom-center\{[^}]*\}\}/, "");
  const sec = P.sections.find((s) => s.title.includes("ملحق (ب)"))!;
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (r) => (r.url().startsWith("data:") || r.url() === "about:blank" ? void r.continue() : void r.abort()));
  await page.setContent(open + sec.html + P.close, { waitUntil: "load" });
  const out = await page.evaluate(() => {
    const lines: string[] = [];
    let el: Element | null = document.querySelector(".content");
    for (let d = 0; el && d < 14; d++) {
      const h = el as HTMLElement; const cs = getComputedStyle(h);
      const kids = [...h.children];
      let widest: Element | null = null; let mw = 0;
      for (const k of kids) { const w = (k as HTMLElement).getBoundingClientRect().width; if (w > mw) { mw = w; widest = k; } }
      lines.push(`${"  ".repeat(d)}<${h.tagName.toLowerCase()} class="${(h.className||"").toString().slice(0,40)}"> w=${Math.round(h.getBoundingClientRect().width)} layout=${cs.tableLayout} ws=${cs.whiteSpace} wb=${cs.wordBreak} ta=${cs.textAlign} | widestChild=${widest ? `<${(widest as HTMLElement).tagName.toLowerCase()} class="${((widest as HTMLElement).className||"").toString().slice(0,30)}"> ${Math.round(mw)}` : "-"} | text="${(h.textContent||"").trim().slice(0,60)}"`);
      el = widest;
    }
    return lines;
  });
  console.log(out.join("\n"));
  await browser.close(); process.exit(0);
})();
