// تجزئة كلمات المرور: scrypt (N=16384, r=8, p=1) + ملح عشوائي 16 بايت + مقارنة بزمن ثابت
import crypto from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

function scrypt(pw: string, salt: Buffer, n = N, r = R, p = P): Promise<Buffer> {
  return new Promise((res, rej) => crypto.scrypt(pw.normalize("NFKC"), salt, KEYLEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const key = await scrypt(pw, Buffer.from(salt, "base64url"), Number(n), Number(r), Number(p));
  const ref = Buffer.from(hash, "base64url");
  return ref.length === key.length && crypto.timingSafeEqual(ref, key);
}

/** سياسة كلمة المرور: 8 أحرف على الأقل، حرف ورقم، لا تساوي البريد */
export function passwordProblem(pw: string, email = ""): string | null {
  if (typeof pw !== "string" || pw.length < 8) return "كلمة المرور يجب ألا تقل عن 8 أحرف";
  if (pw.length > 200) return "كلمة المرور طويلة جداً";
  if (!/[A-Za-z\u0600-\u06FF]/.test(pw) || !/\d/.test(pw)) return "كلمة المرور يجب أن تحوي حروفاً وأرقاماً";
  if (email && pw.toLowerCase() === email.toLowerCase()) return "كلمة المرور لا يجوز أن تساوي البريد";
  return null;
}
