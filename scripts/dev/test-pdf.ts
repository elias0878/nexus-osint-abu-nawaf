import fs from "node:fs";
import { renderReportPdf } from "../../src/lib/engine/report-pdf";
import { DEFAULT_REPORT_SPEC, REPORT_PRESETS, sanitizeReportSpec } from "../../src/lib/report-spec";
// usage: test-pdf.ts <id> [preset] [json-overrides]
const id = Number(process.argv[2]);
const preset = REPORT_PRESETS.find((p) => p.id === (process.argv[3] ?? "full"))!;
const spec = sanitizeReportSpec({ ...preset.apply(DEFAULT_REPORT_SPEC), ...JSON.parse(process.argv[4] ?? "{}") });
(async () => {
  const r = await renderReportPdf(id, spec, { deadline: Date.now() + 290_000 });
  if (!r) throw new Error("no inv");
  const out = `/tmp/rep-${id}-${preset.id}.pdf`;
  fs.writeFileSync(out, r.pdf);
  console.log(out, { size: r.pdf.length, pages: r.pages, sections: r.sections, images: r.images, ms: r.ms });
  process.exit(0);
})();
