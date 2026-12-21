import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exifr", "pg", "sharp", "@sparticuz/chromium", "puppeteer-core"],
  // ملفات تُقرأ وقت التشغيل لا عبر import: الوصفات (الدليل المضمّن) + محرك MCP المجمّع
  outputFileTracingIncludes: {
    "/help": ["./runbooks/**/*"],
    "/api/**/*": ["./vendor/**/*"],
    // توليد PDF داخل الخادم: Chromium المضغوط + الخطوط العربية/الرموز
    "/api/investigations/*/report": ["./node_modules/@sparticuz/chromium/bin/**/*", "./assets/fonts/**/*"],
  },
  outputFileTracingExcludes: {
    "*": ["./.venv/**/*", "./node_modules/@embedded-postgres/**/*", "./node_modules/embedded-postgres/**/*", "./project.zip"],
  },
};

export default nextConfig;
