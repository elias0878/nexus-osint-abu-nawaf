import { buildReportForPdf } from "../../src/lib/engine/report-full";
import { sanitizeReportSpec, REPORT_PRESETS, DEFAULT_REPORT_SPEC } from "../../src/lib/report-spec";
(async () => {
  const spec = sanitizeReportSpec({ ...REPORT_PRESETS.find((p) => p.id === "full")!.apply(DEFAULT_REPORT_SPEC), images: "none" });
  const built = await buildReportForPdf(Number(process.argv[2] ?? 50), spec);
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
    const els = [...document.querySelectorAll("*")] as HTMLElement[];
    const res: any[] = [];
    for (const el of els) {
      const w = el.getBoundingClientRect().width;
      if (w <= 720) continue;
      const kids = [...el.children] as HTMLElement[];
      const maxKid = kids.reduce((a, k) => Math.max(a, k.getBoundingClientRect().width), 0);
      if (maxKid < w - 60 || kids.length === 0) {
        res.push({ tag: el.tagName, cls: (el.className || "").toString().slice(0, 40), w: Math.round(w), kids: kids.length, maxKid: Math.round(maxKid), text: (el.textContent || "").trim().slice(0, 90) });
      }
    }
    return res.slice(0, 25);
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close(); process.exit(0);
})();
