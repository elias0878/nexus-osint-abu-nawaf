// يجمّع osint-mcp-server في ملف واحد vendor/osint-mcp-server.mjs ليُشغَّل كعملية فرعية على Vercel
import { build } from "esbuild";
import fs from "node:fs";

const entry = "node_modules/osint-mcp-server/dist/index.js";
if (!fs.existsSync(entry)) {
  console.warn("[bundle-mcp] osint-mcp-server غير مثبّت — تخطّي");
  process.exit(0);
}
fs.mkdirSync("vendor", { recursive: true });
await build({
  entryPoints: [entry],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile: "vendor/osint-mcp-server.mjs",
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
console.log("[bundle-mcp] ✓ vendor/osint-mcp-server.mjs");
