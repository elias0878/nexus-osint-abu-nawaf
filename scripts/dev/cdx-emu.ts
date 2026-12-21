import { archiveHttp } from "../../src/lib/engine/modules-web";
const q = (u: string, extra: Record<string, string>, filters: string[]) => {
  const p = new URLSearchParams({ url: u, output: "json", ...extra });
  for (const f of filters) p.append("filter", f);
  return `https://web.archive.org/cdx/search/cdx?${p}`;
};
(async () => {
  const cases: [string, Record<string, string>, string[]][] = [
    ["t.me/s/KSA_hack01", { fl: "timestamp,original,statuscode,mimetype,digest", limit: "-120", collapse: "digest" }, ["statuscode:200", "mimetype:text/html"]],
    ["tiktok.com/@ksa_hack01", { fl: "timestamp,original", limit: "240", collapse: "timestamp:6" }, ["statuscode:200", "mimetype:text/html"]],
    ["https://www.snapchat.com/add/ksa_hack01", { fl: "timestamp,original,statuscode", limit: "200", collapse: "digest" }, ["statuscode:200"]],
  ];
  for (const [u, e, f] of cases) {
    const url = q(u, e, f);
    const t0 = Date.now();
    const em = await archiveHttp(url, { timeout: 40000 });
    const t1 = Date.now();
    const raw = await fetch(url + "&_raw=1").then((r) => r.text()).catch(() => "ERR");
    const a = JSON.parse(em.text || "[]") as string[][];
    let b: string[][] = [];
    try { b = JSON.parse(raw || "[]"); } catch { console.log("raw parse fail", raw.slice(0, 80)); }
    const ka = new Set(a.slice(1).map((x) => x[0]));
    const kb = new Set(b.slice(1).map((x) => x[0]));
    const inter = [...ka].filter((x) => kb.has(x)).length;
    console.log(u, "emu", a.length - 1, `(${t1 - t0}ms)`, "raw", b.length - 1, "common", inter, "hdr", JSON.stringify(a[0]) === JSON.stringify(b[0]));
  }
})();
