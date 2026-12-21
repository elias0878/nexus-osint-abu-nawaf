import { readFileSync } from "node:fs";
import { http } from "../../src/lib/engine/util";
const urls = readFileSync("/tmp/u.txt", "utf8").split("\n").filter(Boolean).slice(0, 24);
(async () => {
  const t0 = Date.now();
  let i = 0;
  const conc = Number(process.argv[2] ?? 4);
  await Promise.all(Array.from({ length: conc }, async () => {
    while (i < urls.length) {
      const u = urls[i++];
      const t = Date.now();
      try {
        const r = await http(u, { trusted: true, timeout: 15000 });
        console.log(((t - t0) / 1000).toFixed(1), r.status, ((Date.now() - t) / 1000).toFixed(1) + "s", r.text.length);
      } catch (e) { console.log(((t - t0) / 1000).toFixed(1), "ERR", (e as Error).message.slice(0, 80), ((Date.now() - t) / 1000).toFixed(1) + "s"); }
    }
  }));
  console.log("total", (Date.now() - t0) / 1000);
})();
