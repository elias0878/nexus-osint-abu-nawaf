// تهيئة حساب المالك (مرة واحدة) — القيم من متغيرات البيئة، لا تُحفظ في المستودع:
//   OWNER_EMAIL=... OWNER_PASSWORD=... [OWNER_NAME=...] node scripts/create-owner.mjs
import "dotenv/config";
import crypto from "node:crypto";
import pg from "pg";

const email = String(process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
const password = String(process.env.OWNER_PASSWORD ?? "");
const name = String(process.env.OWNER_NAME ?? "المالك");
if (!email || !password) throw new Error("OWNER_EMAIL و OWNER_PASSWORD مطلوبان");
const salt = crypto.randomBytes(16);
const key = crypto.scryptSync(password.normalize("NFKC"), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const hash = `scrypt$16384$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
const url = process.env.DATABASE_URL;
const c = new pg.Client({ connectionString: url, ssl: /@(127\.0\.0\.1|localhost)[:/]/.test(url) ? undefined : { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(
  `insert into users (email, name, password_hash, role, is_owner, active, must_change_password, created_by)
   values ($1, $2, $3, 'admin', true, true, false, 'bootstrap')
   on conflict (email) do update set password_hash = excluded.password_hash, role = 'admin', is_owner = true, active = true,
     failed_logins = 0, locked_until = null, session_version = users.session_version + 1, updated_at = now()
   returning id, email, is_owner`,
  [email, name, hash],
);
await c.query(`insert into auth_events (user_id, email, event, detail, actor) values ($1, $2, 'owner_bootstrap', 'تهيئة/تحديث حساب المالك', 'bootstrap')`, [r.rows[0].id, email]);
console.log("✓ owner", r.rows[0]);
await c.end();
