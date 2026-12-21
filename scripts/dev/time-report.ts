import { buildFormalReport, warmReportMedia } from "../../src/lib/engine/report-full";
const id = Number(process.argv[2]);
const mode = (process.argv[3] ?? "linked") as "linked" | "inline" | "original" | "warm";
(async () => {
  const t0 = Date.now();
  if (mode === "warm") {
    console.log(await warmReportMedia(id, Number(process.argv[4] ?? 60000)), "ms", Date.now() - t0);
    process.exit(0);
  }
  const html = await buildFormalReport(id, { mode, maxEmbed: 300 });
  console.log("ms", Date.now() - t0, "bytes", html?.length, "data-imgs", (html?.match(/data:image/g) ?? []).length, "linked", (html?.match(/data-m="1"/g) ?? []).length);
  require("fs").writeFileSync(`/tmp/rep-${id}-${mode}.html`, html ?? "");
  process.exit(0);
})();
