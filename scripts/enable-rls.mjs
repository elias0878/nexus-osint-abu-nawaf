// Supabase يكشف المخطط public عبر Data API (anon key) — تفعيل RLS بلا سياسات يحجب كل الجداول عنها.
// التطبيق يتصل بالدور postgres (يتجاوز RLS) فلا يتأثر.
import "dotenv/config";
import pg from "pg";

const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL required");
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url);
const c = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } });
await c.connect();
const { rows } = await c.query("select tablename from pg_tables where schemaname='public'");
for (const { tablename } of rows) await c.query(`alter table public."${tablename}" enable row level security`);
console.log(`[rls] ✓ ${rows.length} جداول`);
await c.end();
