// يضمّن أرشيف Python المحمول في حزمة النشر (vendor/tools) حتى يكون التثبيت على Vercel فورياً بلا تنزيل 34MB.
// يُشغَّل من prebuild؛ إن فشل التنزيل يُتخطّى بهدوء (التثبيت سينزّله وقت التشغيل).
import fs from "node:fs";

const ASSETS = [
  ["https://github.com/astral-sh/python-build-standalone/releases/download/20261201/cpython-3.12.16%2B20261201-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz", "vendor/tools/python.tar.gz", 30_000_000],
  ["https://github.com/skaji/relocatable-perl/releases/download/5.44.0.0/perl-linux-amd64.tar.gz", "vendor/tools/perl.tar.gz", 5_000_000],
];

for (const [URL, out, minSize] of ASSETS) {
try {
  if (fs.existsSync(out) && fs.statSync(out).size > minSize) {
    console.log("[tools-bundle] ✓ الأرشيف موجود");
  } else {
    fs.mkdirSync("vendor/tools", { recursive: true });
    console.log(`[tools-bundle] ⬇ تنزيل ${out.split("/").pop()}…`);
    const res = await fetch(URL, { redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < minSize) throw new Error(`حجم غير متوقع: ${buf.length}`);
    fs.writeFileSync(out, buf);
    console.log(`[tools-bundle] ✓ ${(buf.length / 1048576).toFixed(1)}MB → ${out}`);
  }
} catch (e) {
  console.warn(`[tools-bundle] تخطّي ${out}: ${e instanceof Error ? e.message : e}`);
}
}
