import { eq, sql } from "drizzle-orm";
import { db } from "../../src/db";
import { investigations } from "../../src/db/schema";
import { createInvestigation, startRun } from "../../src/lib/engine/runner";
const seed = process.argv[2];
const copyFrom = Number(process.argv[3] ?? 33);
(async () => {
  const [src] = await db.select({ options: investigations.options }).from(investigations).where(eq(investigations.id, copyFrom));
  const created = (await createInvestigation([seed], "auto", (src?.options ?? {}) as never, "elias.alshwafi@gmail.com")) as unknown as { id: number } | number;
  const id = typeof created === "number" ? created : created.id;
  console.log("INV", id);
  await startRun(id);
  const t0 = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 10000));
    const [inv] = await db.select({ status: investigations.status }).from(investigations).where(eq(investigations.id, id));
    const c = await db.execute(sql`select depth, count(*)::int n from entities where investigation_id=${id} group by 1 order by 1`);
    const r = await db.execute(sql`select count(*)::int n from results where investigation_id=${id}`);
    console.log(Math.round((Date.now() - t0) / 1000) + "s", inv.status, JSON.stringify(c.rows), "results", (r.rows[0] as { n: number }).n);
    if (inv.status !== "running" && inv.status !== "queued") break;
  }
  process.exit(0);
})();
