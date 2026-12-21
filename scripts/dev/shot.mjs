import puppeteer from "puppeteer-core";
import chromium from "@sparticuz/chromium";
const url = process.argv[2]; const out = process.argv[3]; const cookie = process.argv[4] ?? "";
const browser = await puppeteer.launch({ args: [...chromium.args, "--no-sandbox"], executablePath: await chromium.executablePath(), headless: true, defaultViewport: { width: 1400, height: 1200 } });
try {
  const page = await browser.newPage();
  page.on("console", (m) => console.log("[console]", m.type(), m.text().slice(0, 200)));
  page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
  if (cookie) {
    const i = cookie.indexOf("=");
    await page.setCookie({ name: cookie.slice(0, i), value: decodeURIComponent(cookie.slice(i + 1)), domain: "localhost", path: "/" });
  }
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await new Promise((r) => setTimeout(r, 6000));
  console.log("title:", await page.title(), "| url:", page.url());
  const txt = await page.evaluate(() => document.body.innerText.slice(0, 400));
  console.log(txt);
  await page.screenshot({ path: out, fullPage: true });
} finally {
  await browser.close();
}
