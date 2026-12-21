import fs from "node:fs";
import { buildReportForPdf } from "../../src/lib/engine/report-full";
import { sanitizeReportSpec, REPORT_PRESETS, DEFAULT_REPORT_SPEC } from "../../src/lib/report-spec";
(async () => {
  const spec = sanitizeReportSpec({ ...REPORT_PRESETS.find((p) => p.id === "full")!.apply(DEFAULT_REPORT_SPEC), images: "none" });
  const built = await buildReportForPdf(50, spec);
  const sec = built!.parts.sections.find((s) => s.title.includes("ملحق (ب)"))!;
  fs.writeFileSync("/tmp/sec17.html", built!.parts.open + sec.html + built!.parts.close);
  console.log("written", sec.html.length);
  process.exit(0);
})();
