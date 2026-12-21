import { MODULES } from "../../src/lib/engine/registry";
import { DEFAULT_OPTIONS } from "../../src/lib/types";
const [type, value] = [process.argv[2], process.argv[3]];
(async () => {
  const m = MODULES.find((x) => x.id === "web_search")!;
  const t0 = Date.now();
  const out = await m.run({
    entity: { id: 1, type, value, depth: 0, data: {} } as never,
    opts: { ...DEFAULT_OPTIONS, scope: { collect: new Proxy({}, { get: () => true }) } } as never,
    keys: {},
    signal: AbortSignal.timeout(90000),
    log: () => {},
    seedHandles: new Set(),
    seedValues: [value],
    anchor: {} as never,
    allEntities: async () => [],
    resultsOf: async () => [],
  });
  const d = out.data as Record<string, unknown>;
  console.log("ms", Date.now() - t0, "ok", out.ok, out.error ?? "");
  console.log(JSON.stringify(d.engine_stats));
  console.log((d.insights as string[] | undefined)?.join("\n"));
  for (const r of ((d.results as Record<string, unknown>[]) ?? []).slice(0, 12)) {
    const p = r.page as Record<string, unknown> | undefined;
    console.log("-", r.relevant ? "✓" : "✗", r.verified_by ?? "", (r.found_by as string[]).join("+"), String(r.url).slice(0, 90), "|", p ? `read:${p.via} found:${p.term_found} n:${p.term_count} pub:${p.published ?? ""} m:${String((p.mentions as string[])?.[0] ?? "").slice(0, 120)}` : "");
  }
  console.log("cands", out.candidates.map((c) => `${c.type}:${c.value}(${c.confidence})`).join(" , "));
})();
