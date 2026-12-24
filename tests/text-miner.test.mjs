import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

process.env.DATABASE_URL ??= "postgresql://x:x@127.0.0.1:1/x";
process.env.AUTH_SECRET ??= "test";
const ROOT = process.cwd();
const tmpDir = path.join(ROOT, ".tmp-nexus-miner-test");
fs.mkdirSync(tmpDir, { recursive: true });

async function loadTs(relPath, name) {
  const outfile = path.join(tmpDir, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, relPath)], outfile, bundle: true, format: "esm", platform: "node", target: "node20", packages: "external", alias: { "@": path.join(ROOT, "src") }, logLevel: "silent" });
  return import(pathToFileURL(outfile).href);
}

let miner, helpers;
test.before(async () => {
  miner = await loadTs("src/lib/engine/text-miner.ts", "text-miner");
  helpers = await loadTs("src/lib/engine/helpers.ts", "helpers");
});
test.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

const mine = (text, kind = "bio", handle = "zzz") => {
  const r = miner.mineItems([{ text, kind, path: "x" }], { trusted: true, handle });
  return { got: r.candidates.map((c) => `${c.type}=${c.value}`), r };
};
const has = (text, kind, want) => {
  const { got } = mine(text, kind);
  for (const w of want) assert.ok(got.includes(w), `${text}\n  ينقص ${w}، وُجد: ${got.join(" · ")}`);
};

test("accounts named by platform are extracted from bios and posts", () => {
  assert.ok(mine("سناب: ant_ceh").got.some((x) => /ant_ceh$/.test(x)));
  has("تويتر @abc_12 | يوتيوب: youtube.com/@abc12", "bio", ["x_account=abc_12"]);
  assert.ok(mine("snap: xo_ahmad · ig: xo.ahmad · tg: @xo_ahmad").got.length >= 3);
});

test("phones, obfuscated emails and Arabic digits are normalised", () => {
  has("للتواصل +967737384738", "bio", ["phone=+967737384738"]);
  has("📱 ٠٥٥٨٢٣٤٩٦٧ الرياض", "bio", ["phone=+966558234967"]);
  has("ايميل: ahmed (at) gmail (dot) com", "bio", ["email=ahmed@gmail.com"]);
});

test("prices and ordinary sentences produce nothing", () => {
  assert.deepEqual(mine("السعر 250000 ريال والمساحة 1200 متر", "own_post").got, []);
  assert.deepEqual(mine("دخلت السناب ولقيت انستقرام خربان اليوم", "own_post").got, []);
});

test("every mined candidate carries its evidence quote", () => {
  const { r } = mine("حساب اخوي @khaled_99 تابعوه", "own_post");
  assert.ok(r.candidates.length > 0);
  for (const c of r.candidates) assert.ok(c.data?.evidence?.quote);
});

test("markdown image assets and incidental github.io links are not target data", () => {
  assert.deepEqual(mine("![banner](https://cdn-cookieyes.com/assets/x.png) torvalds", "page").got, []);
  assert.ok(!mine("mathlib docs https://leanprover-community.github.io/ by gaearon", "search", "gaearon").got.some((x) => x.startsWith("github_account=")));
});

test("lists of other people's emails are ignored in search results", () => {
  const list = "maintainers: a.one@ex-a.com, b.two@ex-b.com, c.three@ex-c.com, d.four@ex-d.com";
  assert.deepEqual(mine(list, "search").got.filter((x) => x.startsWith("email=")), []);
  assert.ok(mine("للتواصل: ahmed.ali@ex-a.com", "bio").got.includes("email=ahmed.ali@ex-a.com"));
});

test("a profile path on an unknown platform stays a profile URL, not a target domain", () => {
  assert.equal(helpers.urlToCandidate("https://tangled.org/danabra.mov", 80, "link")?.type, "url");
  assert.notEqual(helpers.urlToCandidate("https://newsite.example.net/@ahmed", 80, "link")?.type, "domain");
  assert.equal(helpers.urlToCandidate("https://ahmed-ali.com/", 80, "link")?.type, "domain");
  assert.equal(helpers.urlToCandidate("https://ahmed-ali.com/index.html", 80, "link")?.type, "domain");
});

test("publisher accounts never become the target's accounts", () => {
  const { isSiteBrand, handleFitsName, isSamePlatformPeer, isHostOwned } = helpers;
  assert.equal(isSiteBrand("https://egghead.io/q/x", "eggheadio"), true);
  assert.equal(isSiteBrand("https://podrocket.logrocket.com/dan", "PodRocketpod"), true);
  assert.equal(isSiteBrand("http://changelog.com/reactpodcast/3", "thechangelog"), true);
  assert.equal(handleFitsName("dan_abramov2", "Dan Abramov"), true);
  assert.equal(handleFitsName("mjackson", "Dan Abramov"), false);
  assert.equal(handleFitsName("shugairi", "أحمد الشقيري"), null);
  assert.equal(helpers.isPublisherMail("https://egghead.io/podcasts/dan", "support@egghead.io", "Dan Abramov"), true);
  assert.equal(helpers.isPublisherMail("https://ahmedali.com/contact", "info@ahmedali.com", "ahmedali"), false);
  assert.equal(isSamePlatformPeer("https://gist.github.com/gaearon/starred", { platform: "github", value: "webpack" }), true);
  assert.equal(isSamePlatformPeer("https://gist.github.com/gaearon/starred", { platform: "github", value: "gaearon" }), false);
  assert.equal(isHostOwned({ type: "account", value: "https://leakix.net/u/ksa_hack01" }, { type: "x_account", value: "leak_ix" }), true);
  assert.equal(isHostOwned({ type: "account", value: "https://ko-fi.com/gaearon" }, { type: "x_account", value: "dan_abramov" }), false);
});

test("only the target's own declarations confirm an account", () => {
  const { declaresIdentity } = helpers;
  assert.equal(declaresIdentity("social_activity", "حساب معلن في صفحة الحساب", "link"), true);
  assert.equal(declaresIdentity("telegram_osint", "وصف تيليجرام", "link"), true);
  assert.equal(declaresIdentity("image_reverse", "حساب معلن في صفحة تحمل صورة الهدف واسمه (alsaa.net)", "link"), false);
  assert.equal(declaresIdentity("web_search", "حساب معلن في صفحة موضوعها الهدف", "link"), false);
  assert.equal(declaresIdentity("telegram_osint", "رابط مشارَك في منشور تيليجرام", "link"), false);
  assert.equal(declaresIdentity("social_activity", "وصف صفحة الحساب", "engage"), false);
});

test("search and image leads need independent proof before they are confirmed", () => {
  const { isDirectlyLinked, mentionsAnchor } = helpers;
  assert.equal(isDirectlyLinked({ depth: 0 }), true);
  assert.equal(isDirectlyLinked({ depth: 1, data: { origin: "link" } }), true);
  assert.equal(isDirectlyLinked({ depth: 1, data: { origin: "search" } }), false);
  assert.equal(isDirectlyLinked({ depth: 1, data: { origin: "link", image_match: { shared: true } } }), false);
  const anchor = { handles: new Set(["ksa_hack01"]), names: new Set(["Elias Abu Nawaf"]) };
  assert.equal(mentionsAnchor(anchor, "https://instagram.com/KSA.hack01"), true);
  assert.equal(mentionsAnchor(anchor, "gaevoices"), false);
});
