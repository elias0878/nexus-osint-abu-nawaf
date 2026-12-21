import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

const isLocal = /@(127\.0\.0\.1|localhost)[:/]/.test(databaseUrl);
const serverless = Boolean(process.env.VERCEL);

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
    // Supabase/السحابة: SSL إلزامي · serverless: مسبح صغير خلف Supavisor (وضع المعاملات 6543)
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
    max: serverless ? 5 : 15,
    // أفضل ممارسات Vercel (2026): idle 5ث وإخفاق سريع 2ث بدل الانتظار 15ث — التحديث 2026-12-20
    idleTimeoutMillis: serverless ? 5_000 : 30_000,
    connectionTimeoutMillis: 2_000,
  });

globalForDb.__arenaNextJsPostgresqlPool = pool;

// إغلاق الاتصالات الخاملة قبل تعليق الـ instance (يمنع "الاتصالات الشبحية" على Supavisor)
// https://vercel.com/docs/vercel-functions/database/connection-pooling — التحديث 2026-12-20
if (process.env.VERCEL) {
  void import("@vercel/functions")
    .then((m) => m.attachDatabasePool(pool))
    .catch(() => {
      /* الحزمة اختيارية خارج بيئة Vercel */
    });
}

export const db = drizzle(pool);
