import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const ROOT = process.cwd();
const tmpDir = path.join(ROOT, ".tmp-nexus-v3-test");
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

let detect, admiralty, util, helpers, reportSpec;

test.before(async () => {
  detect = await loadTs("src/lib/detect.ts", "detect");
  admiralty = await loadTs("src/lib/engine/admiralty.ts", "admiralty");
  util = await loadTs("src/lib/engine/util.ts", "util");
  helpers = await loadTs("src/lib/engine/helpers.ts", "helpers");
  reportSpec = await loadTs("src/lib/report-spec.ts", "report-spec");
});

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("detect.classifyUrl handles vt.tiktok.com, telegram.dog, and rejects github /status", () => {
  const tk = detect.classifyUrl("https://vt.tiktok.com/@abu_nawaf/");
  assert.equal(tk?.type, "tiktok_account");
  assert.equal(tk?.handle, "abu_nawaf");

  const tg = detect.classifyUrl("https://telegram.dog/s/test_channel");
  assert.equal(tg?.type, "telegram_account");
  assert.equal(tg?.handle, "test_channel");

  assert.equal(detect.classifyUrl("https://github.com/status"), null);
  assert.equal(detect.classifyUrl("https://github.com/blog"), null);
  assert.equal(detect.classifyUrl("https://github.com/elias0878")?.type, "github_account");
});

test("admiralty.gradeEntity produces A1/B2/C4 codes and collects negative findings", () => {
  const seed = admiralty.gradeEntity({ depth: 0, sourceModule: "seed", origin: "self" });
  assert.equal(seed.code, "A1");

  const gh = admiralty.gradeEntity({ depth: 1, sourceModule: "github", corroborated: true, origin: "link" });
  assert.equal(gh.code, "A2");

  const collision = admiralty.gradeEntity({ depth: 1, sourceModule: "x_profile", origin: "handle_match", confidence: 40 });
  assert.equal(collision.code, "D4");

  const conflict = admiralty.gradeEntity({ depth: 1, sourceModule: "domain_intel", conflict: true });
  assert.equal(conflict.code, "A5");

  const negs = admiralty.collectNegativeFindings([
    { module: "reddit_osint", engine: "arctic-shift", entityValue: "ghost_user", data: { empty: true, empty_reason: "لا نتائج" } },
    { module: "reddit_osint", engine: "arctic-shift", entityValue: "ghost_user", data: { empty: true } }, // duplicate
    { module: "telegram_osint", engine: "telegram-web", entityValue: "no_such_tg", data: { exists: false } },
    { module: "github", engine: "github-api", entityValue: "elias0878", data: { ok: true } },
  ]);
  assert.equal(negs.length, 2);
  assert.equal(negs[0].module, "reddit_osint");
  assert.equal(negs[1].module, "telegram_osint");
});

test("util normalization and multi-chain crypto/phone extraction work accurately", () => {
  assert.equal(util.toAsciiDigits("٠١٢٣٤٥٦٧٨٩"), "0123456789");
  assert.equal(util.normAr("أَحْمَدُ إِبْرَاهِيمَ"), "احمد ابراهيم");

  const phones = util.extractPhones("تواصل واتساب https://wa.me/967771234567 أو اتصل ٧٧١٢٣٤٥٦٧");
  assert.ok(phones.some((p) => p.includes("771234567")), `Expected Yemeni number in ${JSON.stringify(phones)}`);

  const blob = [
    "ETH: 0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
    "BTC: bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    "TRON: TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL",
    "TON: UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJKZ",
  ].join("\n");
  const wallets = util.extractCryptoAddresses(blob);
  assert.ok(wallets.some((w) => w.type === "eth" && w.address.startsWith("0x")), "ETH wallet missing");
  assert.ok(wallets.some((w) => w.type === "btc" && w.address.startsWith("bc1q")), "BTC bech32 wallet missing");
  assert.ok(wallets.some((w) => w.type === "trx" && w.address.startsWith("TNPee")), "TRON wallet missing");
  assert.ok(wallets.some((w) => w.type === "ton" && w.address.startsWith("UQAA")), "TON wallet missing");

  assert.equal(util.isGenericName("Malcolm-X"), false);
  assert.equal(util.looksLikeRealName("أحمد بن عبدالله محمد الشواف"), true);
});

test("schema, registry, crypto_osint, and next.config.ts invariants hold", () => {
  const sql = fs.readFileSync(path.join(ROOT, "db/schema.sql"), "utf8");
  assert.ok(sql.includes('CREATE TABLE "module_stats"'));
  assert.ok(sql.includes("entities_inv_status_depth_idx"));
  assert.ok(sql.includes("results_inv_module_idx"));
  assert.ok(sql.includes("logs_inv_id_idx"));
  assert.ok(sql.includes('ALTER TABLE "module_stats" ENABLE ROW LEVEL SECURITY'));

  const reg = fs.readFileSync(path.join(ROOT, "src/lib/engine/registry.ts"), "utf8");
  assert.ok(reg.includes("INTEL_V3_MODULES"));
  assert.ok(reg.includes('"org_registry"'));
  assert.ok(reg.includes('"tracker_correlator"'));

  const deep = fs.readFileSync(path.join(ROOT, "src/lib/engine/modules-deep.ts"), "utf8");
  assert.ok(deep.includes("tronscanapi.com"));
  assert.ok(deep.includes("tonapi.io"));
  assert.ok(deep.includes("api.mainnet-beta.solana.com"));
  assert.ok(deep.includes("?before="));

  const cfg = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
  assert.ok(!cfg.includes('"/api/**/*": ["./vendor/**/*"]'));
  assert.ok(cfg.includes("./vendor/tools/**/*"));
});

test("shared platforms keep the profile URL and never become a target domain", () => {
  for (const url of ["https://www.duolingo.com/profile/vercel", "https://gravatar.com/vercel", "https://www.speedrun.com/users/vercel", "https://namemc.com/profile/Vercel"]) {
    assert.equal(helpers.isSharedPlatformHost(new URL(url).hostname), true, url);
    assert.notEqual(helpers.urlToCandidate(url, 70, "link")?.type, "domain", url);
  }
  assert.equal(helpers.isSharedPlatformHost("example.org"), false);
});

test("PDF default is the brief preset while explicit full specs survive sanitizing", () => {
  const { sanitizeReportSpec, DEFAULT_REPORT_SPEC, FULL_REPORT_SPEC, REPORT_SECTIONS } = reportSpec;
  assert.deepEqual(sanitizeReportSpec({}), DEFAULT_REPORT_SPEC);
  assert.ok(DEFAULT_REPORT_SPEC.sections.length < REPORT_SECTIONS.length);
  assert.equal(FULL_REPORT_SPEC.sections.length, REPORT_SECTIONS.length);
  assert.deepEqual(sanitizeReportSpec(FULL_REPORT_SPEC), FULL_REPORT_SPEC);
});
