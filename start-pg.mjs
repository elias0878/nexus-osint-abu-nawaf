// PostgreSQL مضمّن للتطوير المحلي فقط (npm run pg:local) — الإنتاج يستخدم Supabase عبر DATABASE_URL
import EmbeddedPostgres from "embedded-postgres";

const pg = new EmbeddedPostgres({
  databaseDir: process.env.PGDATA_DIR || "./.pgdata",
  user: "postgres",
  password: "postgres",
  port: 5432,
  persistent: true,
});
await pg.initialise().catch(() => {}); // موجود مسبقاً
await pg.start();
await pg.createDatabase("app_db").catch(() => {}); // موجودة مسبقاً
console.log("PG READY → postgresql://postgres:postgres@127.0.0.1:5432/app_db");
setInterval(() => {}, 60000);
