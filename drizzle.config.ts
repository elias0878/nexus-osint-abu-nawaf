import "dotenv/config";
import { defineConfig } from "drizzle-kit";

// للدفع إلى Supabase استخدم اتصال «الجلسة» (5432) عبر DATABASE_URL_DIRECT؛ والتطبيق يستخدم DATABASE_URL (المعاملات 6543)
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  dbCredentials: { url: process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/app_db" },
});
