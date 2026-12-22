import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exifr", "pg", "sharp", "@sparticuz/chromium", "puppeteer-core"],
  // ملفات تُقرأ وقت التشغيل لا عبر import: الوصفات (الدليل المضمّن) + محرك MCP المجمّع فقط للمسارات المعنية
  outputFileTracingIncludes: {
    "/help": ["./runbooks/**/*"],
    "/api/investigations": ["./vendor/osint-mcp-server.mjs"],
    "/api/investigations/*/continue": ["./vendor/osint-mcp-server.mjs"],
    "/api/investigations/*/entities/*": ["./vendor/osint-mcp-server.mjs"],
    "/api/tools/**/*": ["./vendor/osint-mcp-server.mjs"],
    // توليد PDF داخل الخادم: Chromium المضغوط + الخطوط العربية/الرموز
    "/api/investigations/*/report": ["./node_modules/@sparticuz/chromium/bin/**/*", "./assets/fonts/**/*"],
  },
  outputFileTracingExcludes: {
    "*": ["./.venv/**/*", "./vendor/tools/**/*", "./node_modules/@embedded-postgres/**/*", "./node_modules/embedded-postgres/**/*", "./project.zip"],
  },
};

export default nextConfig;
