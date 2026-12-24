import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

process.env.DATABASE_URL ??= "postgresql://x:x@127.0.0.1:1/x";
process.env.AUTH_SECRET ??= "test";
const ROOT = process.cwd();
const tmpDir = path.join(ROOT, ".tmp-nexus-production-regressions");
fs.mkdirSync(tmpDir, { recursive: true });

async function loadTs(relPath, name) {
  const outfile = path.join(tmpDir, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, relPath)],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node20",
    packages: "external",
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "silent",
  });
  return import(pathToFileURL(outfile).href);
}

let detect, helpers, metrics, searchEngines;
test.before(async () => {
  detect = await loadTs("src/lib/detect.ts", "detect");
  helpers = await loadTs("src/lib/engine/helpers.ts", "helpers");
  metrics = await loadTs("src/lib/metrics.ts", "metrics");
  searchEngines = await loadTs("src/lib/engine/search-engines.ts", "search-engines");
});
test.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

test("generic X title plus an evidence-bearing snippet becomes a reviewable X profile lead", () => {
  const lead = helpers.directProfileSearchLead({
    url: "https://x.com/abu_nawaf",
    title: "X",
    snippet: "Elias Abu Nawaf (@abu_nawaf) shares research and public updates.",
    target: "Elias Abu Nawaf",
    targetType: "name",
    relevant: true,
    engines: ["bing"],
  });

  assert.equal(lead?.type, "x_account");
  assert.equal(lead?.value, "abu_nawaf");
  assert.equal(lead?.origin, "search");
  assert.equal(lead?.data?.review_required, true);
  assert.equal(lead?.data?.snippet_supported, true);
});

test("an X status URL remains a post URL and is never promoted to an account profile", () => {
  const post = "https://x.com/abu_nawaf/status/1891234567890123456";
  assert.equal(detect.isXPostUrl(post), true);
  assert.equal(detect.classifyUrl(post), null);
  assert.equal(detect.detectType(post), "url");

  const candidate = helpers.urlToCandidate(post, 66, "search", "منشور X من البحث");
  assert.equal(candidate?.type, "url");
  assert.equal(candidate?.data?.kind, "x_post");
});

test("page counters separate attempts, successful reads, and term verification", () => {
  const counters = searchEngines.countPageReads([
    { ok: false, via: "none", term_found: false, term_count: 0, mentions: [], emails_near: [], phones_near: [], emails: [], phones: [], socials: [], error: "HTTP 403" },
    { ok: true, via: "direct", term_found: false, term_count: 0, mentions: [], emails_near: [], phones_near: [], emails: [], phones: [], socials: [] },
    { ok: true, via: "reader", term_found: true, term_count: 2, mentions: ["Elias Abu Nawaf"], emails_near: [], phones_near: [], emails: [], phones: [], socials: [] },
  ]);
  assert.deepEqual(counters, { attempted: 3, read: 2, verified: 1 });
});

test("module health reports productive, empty, blocked, unavailable and failed separately", () => {
  const rows = [
    { module: "web_search", ok: 1, durationMs: 100, createdAt: "2026-12-24T00:00:00.000Z", entityId: 1, outcome: "productive" },
    { module: "web_search", ok: 1, durationMs: 90, createdAt: "2026-12-24T00:01:00.000Z", entityId: 2, outcome: "empty" },
    { module: "blocked_source", ok: 0, durationMs: 50, createdAt: "2026-12-24T00:02:00.000Z", entityId: 3, outcome: "blocked" },
    // أدوات CLI بلا ملفات تنفيذية تُسجل skipped/unavailable؛ لا نعتمد على outcome مختوم لاختبار fallback.
    { module: "external_tools", ok: 1, durationMs: 2, createdAt: "2026-12-24T00:03:00.000Z", entityId: 4, data: { skipped: "لا أدوات مثبّتة لنوع username", unavailable: true } },
    { module: "broken_source", ok: 0, durationMs: 10, createdAt: "2026-12-24T00:04:00.000Z", entityId: 5, outcome: "failed" },
  ];
  const health = metrics.computeModuleHealth(rows);
  const byModule = Object.fromEntries(health.map((x) => [x.module, x]));

  assert.equal(byModule.web_search.productive, 1);
  assert.equal(byModule.web_search.empty, 1);
  assert.equal(byModule.blocked_source.blocked, 1);
  assert.equal(byModule.blocked_source.status, "blocked");
  assert.equal(byModule.external_tools.unavailable, 1);
  assert.equal(byModule.external_tools.status, "unavailable");
  assert.equal(byModule.external_tools.successRate, 0, "unavailable execution must not look successful");
  assert.equal(byModule.broken_source.failed, 1);
  assert.equal(byModule.broken_source.status, "failed");
});
