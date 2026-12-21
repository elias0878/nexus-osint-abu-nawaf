import { MODULES } from "../../src/lib/engine/registry";
import { DEFAULT_OPTIONS } from "../../src/lib/types";
import { writeFileSync } from "node:fs";
const [mod, type, value] = [process.argv[2], process.argv[3], process.argv[4]];
(async () => {
  const m = MODULES.find((x) => x.id === mod)!;
  const t0 = Date.now();
  const out = await m.run({
    entity: { id: 1, type, value, depth: 0, data: {} } as never,
    opts: { ...DEFAULT_OPTIONS, moduleTimeoutSec: 90, scope: { collect: new Proxy({}, { get: () => true }) } } as never,
    keys: {},
    signal: AbortSignal.timeout(110000),
    log: () => {},
    seedHandles: new Set(),
    seedValues: [value],
    anchor: {} as never,
    allEntities: async () => [],
    resultsOf: async () => [],
  });
  const d = out.data as Record<string, unknown>;
  writeFileSync(`/tmp/mod-${mod}.json`, JSON.stringify(out, null, 1));
  console.log("ms", Date.now() - t0, "ok", out.ok, out.error ?? "");
  const brief: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d ?? {})) brief[k] = Array.isArray(v) ? `[${v.length}]` : v;
  console.log(JSON.stringify(brief, null, 1).slice(0, 5000));
  console.log("cands", out.candidates.map((c) => `${c.type}:${c.value}(${c.confidence},${c.origin})`).join(" , ").slice(0, 3000));
})();
