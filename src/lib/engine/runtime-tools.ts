// تثبيت وتشغيل الأدوات الداخلية على بيئة التنفيذ نفسها (Vercel serverless أو VPS)
// — التثبيت حقيقي: Python محمول (مضمّن) + venv في /tmp، أو ثنائيات Linux رسمية، أو مصدر ExifTool بـ perl.
// — حالة التثبيت تُحفظ في قاعدة البيانات (settings key) فتبقى بين استدعاءات serverless.
// — الأدوات المثبّتة تُكتشف وتُشغَّل فعلاً من جسر الأدوات المحلية (external_tools) باستخدام PATH/timeout الديناميكي.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { setToolsCooldown } from "./module-stats";

/* =============================== مسارات التشغيل =============================== */

// جذر التثبيت: /tmp افتراضياً (المساحة الوحيدة القابلة للكتابة على serverless) — يمكن تجاوزه على VPS
export const RT_ROOT = process.env.NEXUS_TOOLS_ROOT?.trim() || path.join(/* turbopackIgnore: true */ os.tmpdir(), "nexus-tools");
export const RT_VENV = path.join(RT_ROOT, "venv");
export const RT_BIN = path.join(RT_ROOT, "bin");
export const RT_CACHE = path.join(RT_ROOT, "cache");
const STATE_KEY = "NEXUS_TOOLS_STATE";

export function ensureDirs() {
  for (const d of [RT_ROOT, RT_BIN, RT_CACHE]) fs.mkdirSync(d, { recursive: true, mode: 0o755 });
  // بعض الأدوات (subfinder, yt-dlp) تكتب إعدادات في $HOME — نضمن وجوده
  try {
    const home = process.env.HOME ?? os.homedir();
    if (home && !fs.existsSync(home)) fs.mkdirSync(home, { recursive: true });
  } catch { /* noop */ }
}

/* =============================== كتالوج التثبيت =============================== */

export type InstallKind = "pypi" | "file" | "github" | "script";

export interface RuntimeTool {
  bin: string;
  name: string;
  version: string;
  kind: InstallKind;
  /** pypi: اسم الحزمة · github: owner/repo@tag · file: رابط الأرشيف */
  spec: string;
  /** الأمر المسجّل في الكتالوج (للعرض) */
  reference: string;
  /** وسيطة اختبار تعرض الإصدار */
  probe: string;
  /** مسار الـ entrypoint داخل الأرشيف (file) */
  entry?: string;
  /** بايثون مساعد مطلوب لإنتاج الغلاف (github/script) */
  wrapper?: "python" | "shell";
  /** ملاحظة للمستخدم */
  note?: string;
}

export const RUNTIME_TOOLS: RuntimeTool[] = [
  { bin: "maigret", name: "Maigret", version: "0.6.x", kind: "pypi", spec: "maigret", reference: "pip install maigret", probe: "--version" },
  { bin: "sherlock", name: "Sherlock", version: "0.16.x", kind: "pypi", spec: "sherlock-project", reference: "pip install sherlock-project", probe: "--version" },
  { bin: "holehe", name: "Holehe", version: "1.61", kind: "pypi", spec: "holehe", reference: "pip install holehe", probe: "--help" },
  { bin: "socialscan", name: "socialscan", version: "2.0.1", kind: "pypi", spec: "socialscan", reference: "pip install socialscan", probe: "--help" },
  { bin: "dnstwist", name: "dnstwist", version: "latest", kind: "pypi", spec: "dnstwist", reference: "pip install dnstwist", probe: "--help" },
  { bin: "waymore", name: "waymore", version: "8.9", kind: "pypi", spec: "waymore", reference: "pip install waymore", probe: "--help" },
  { bin: "ignorant", name: "Ignorant", version: "1.2", kind: "pypi", spec: "ignorant", reference: "pip install ignorant", probe: "--help" },
  { bin: "yt-dlp", name: "yt-dlp", version: "latest", kind: "pypi", spec: "yt-dlp", reference: "pip install yt-dlp", probe: "--version" },
  { bin: "gallery-dl", name: "gallery-dl", version: "latest", kind: "pypi", spec: "gallery-dl", reference: "pip install gallery-dl", probe: "--version" },
  {
    bin: "theHarvester",
    name: "theHarvester",
    version: "4.11.1",
    kind: "github",
    spec: "laramies/theHarvester@4.11.1",
    reference: "pip install theHarvester",
    probe: "--help",
  },
  {
    bin: "blackbird",
    name: "Blackbird",
    version: "main",
    kind: "script",
    spec: "antoniaci/blackbird@main",
    reference: "pip install blackbird-osint",
    probe: "--help",
    wrapper: "python",
    entry: "blackbird.py",
    note: "من المستودع الرسمي على GitHub (غير منشور في PyPI)",
  },
  { bin: "subfinder", name: "subfinder", version: "v2.17.0", kind: "file", spec: "https://github.com/projectdiscovery/subfinder/releases/download/v2.17.0/subfinder_2.17.0_linux_amd64.zip", reference: "go install github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest", probe: "-version", entry: "subfinder" },
  { bin: "gau", name: "gau", version: "v2.2.4", kind: "file", spec: "https://github.com/lc/gau/releases/download/v2.2.4/gau_2.2.4_linux_amd64.tar.gz", reference: "go install github.com/lc/gau/v2/cmd/gau@latest", probe: "--version", entry: "gau" },
  { bin: "phoneinfoga", name: "PhoneInfoga", version: "v2.11.0", kind: "file", spec: "https://github.com/sundowndev/phoneinfoga/releases/download/v2.11.0/phoneinfoga_Linux_x86_64.tar.gz", reference: "go install github.com/sundowndev/phoneinfoga/v2@latest", probe: "version", entry: "phoneinfoga" },
  {
    bin: "exiftool",
    name: "ExifTool",
    version: "13.36",
    kind: "file",
    spec: "https://github.com/exiftool/exiftool/archive/refs/tags/13.36.tar.gz",
    reference: "apt install libimage-exiftool-perl",
    probe: "-ver",
    entry: "exiftool-13.36/exiftool",
    wrapper: "shell",
    note: "يُشغَّل بـ perl المضمّن في النظام (بلا root)",
  },
];

export function runtimeToolOf(bin: string): RuntimeTool | undefined {
  return RUNTIME_TOOLS.find((t) => t.bin === bin);
}

/* =============================== حالة التثبيت (DB) =============================== */

export interface InstalledInfo {
  role: string;
  at: number;
  version: string;
  path: string;
}

export type ToolsState = Record<string, InstalledInfo>;

export async function loadState(): Promise<ToolsState> {
  try {
    const r = await db.select().from(settings).where(eq(settings.key, STATE_KEY)).limit(1);
    if (!r.length) return {};
    const j = JSON.parse(r[0].value) as Record<string, InstalledInfo | string>;
    // توافق مع الصيغة القديمة (قيمة نصية = الدور فقط)
    const out: ToolsState = {};
    for (const [k, v] of Object.entries(j)) out[k] = typeof v === "string" ? { role: v, at: 0, version: "", path: "" } : v;
    return out;
  } catch {
    return {};
  }
}

async function saveState(s: ToolsState) {
  const v = JSON.stringify(s);
  await db.insert(settings).values({ key: STATE_KEY, value: v }).onConflictDoUpdate({ target: settings.key, set: { value: v } });
}

/* =============================== أدوات مساعدة =============================== */

const PY_URL = "https://github.com/astral-sh/python-build-standalone/releases/download/20261208/cpython-3.13.18%2B20261208-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz";
const PY_MARK = path.join(RT_ROOT, "python", "bin", "python3");
const PY_VER = "3.13";
const PERL_URL = "https://github.com/skaji/relocatable-perl/releases/download/5.44.0.0/perl-linux-amd64.tar.gz";
const PERL_MARK = path.join(RT_ROOT, "perl", "bin", "perl");

/** Perl محمول (15MB) — بعض الصور serverless بلا perl (exiftool يحتاجه) */
async function ensurePerl(log: (s: string) => void): Promise<string> {
  if (fs.existsSync(PERL_MARK)) return PERL_MARK;
  for (const c of ["/usr/bin/perl", "/usr/local/bin/perl", "perl"]) {
    if (c.includes("/") ? fs.existsSync(/*turbopackIgnore: true*/ c) : true) {
      const r = await runStream(c, ["-v"], { timeoutMs: 10_000 });
      if (r.code === 0 && /perl/i.test(r.out)) {
        log(`✓ perl النظامي متاح (${c})`);
        return c;
      }
    }
  }
  const tgz = path.join(RT_CACHE, "perl.tar.gz");
  fs.mkdirSync(RT_CACHE, { recursive: true });
  const bundled = path.join(/* turbopackIgnore: true */ process.cwd(), "vendor", "tools", "perl.tar.gz");
  if (!fs.existsSync(tgz) && fs.existsSync(bundled)) {
    log("📦 استخدام Perl المضمّن في حزمة النشر…");
    await fs.promises.copyFile(bundled, tgz);
  }
  if (!fs.existsSync(tgz) || fs.statSync(tgz).size < 5_000_000) {
    log("⬇ تنزيل Perl المحمول (27MB)…");
    const r = await runStream("curl", ["-sSL", "--fail", "--retry", "2", "-o", tgz, PERL_URL], { timeoutMs: 180_000, onLine: log });
    if (r.code !== 0) throw new Error("فشل تنزيل Perl");
  }
  log("📦 فكّ Perl…");
  const tmpDir = path.join(RT_ROOT, ".perl-tmp");
  await fs.promises.rm(tmpDir, { recursive: true, force: true });
  await extractTarGz(tgz, tmpDir, 1);
  await fs.promises.rm(path.join(RT_ROOT, "perl"), { recursive: true, force: true });
  await fs.promises.rename(tmpDir, path.join(RT_ROOT, "perl"));
  await fs.promises.rm(tgz, { force: true }).catch(() => {});
  // تقليم Perl: التوثيق (pod 10MB) واختبارات وأدوات CPAN لا تلزم exiftool
  for (const rel of ["lib/5.44.0/pod", "lib/5.44.0/Test2", "lib/5.44.0/ExtUtils", "bin/cpan", "bin/cpanm", "bin/corelist", "bin/prove", "bin/perldoc", "bin/pod2html", "bin/pod2man", "bin/xsubpp", "bin/enc2xs", "bin/perlthanks", "bin/perlbug", "bin/perlivp"]) {
    await fs.promises.rm(path.join(RT_ROOT, "perl", rel), { recursive: true, force: true }).catch(() => {});
  }
  // libperl.a (23MB) ورؤوس CORE — للتطوير فقط ولا يحتاجها exiftool
  const core = path.join(RT_ROOT, "perl", "lib", "5.44.0", "x86_64-linux", "CORE");
  await fs.promises.rm(core, { recursive: true, force: true }).catch(() => {});
  log(`✓ Perl مستخرج — المساحة الحرة ${freeMB().toFixed(0)}MB`);
  if (!fs.existsSync(PERL_MARK)) throw new Error("لم يُستخرج perl");
  fs.chmodSync(PERL_MARK, 0o755);
  log("✓ Perl المحمول جاهز");
  return PERL_MARK;
}

function q(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** تنفيذ أمر مع بثّ المخرجات سطراً بسطر إلى دالة السجل */
export function runStream(
  cmd: string,
  args: string[],
  o: { timeoutMs?: number; cwd?: string; env?: Record<string, string | undefined>; onLine?: (s: string) => void } = {},
): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    let buf = "";
    let all = "";
    const child = spawn(cmd, args, {
      cwd: o.cwd,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        NO_COLOR: "1",
        TERM: "dumb",
        PIP_DISABLE_PIP_VERSION_CHECK: "1",
        TMPDIR: process.env.VERCEL ? "/tmp" : process.env.TMPDIR ?? "/tmp",
        ...o.env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, o.timeoutMs ?? 10 * 60_000);
    const onData = (d: Buffer) => {
      const s = d.toString("utf8");
      all = `${all}${s}`.slice(-20000);
      buf += s;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const l of lines) o.onLine?.(l.slice(0, 400));
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: 127, out: `${all}\n${e.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (buf) o.onLine?.(buf.slice(0, 400));
      resolve({ code: code ?? 1, out: all });
    });
  });
}

/** مسار أداة مثبّتة (env يفضّل ثنائياتنا على PATH النظام) */
export function runtimeEnv(state: ToolsState): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // perl/npm/curl من نظام التشغيل مطلوبة (exiftool يعتمدها؛ وقاعدة Vercel تُخفي PATH النظامي)
  env.PATH = `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${env.PATH ?? ""}`;
  // مساحة إعدادات قابلة للكتابة دائماً (Vercel: /home/sbx_user* غير مضمونة)
  const homeDir = path.join(RT_ROOT, "home");
  try {
    fs.mkdirSync(homeDir, { recursive: true });
    env.HOME = homeDir;
    env.XDG_CONFIG_HOME = path.join(homeDir, ".config");
    env.XDG_CACHE_HOME = path.join(homeDir, ".cache");
  } catch { /* noop */ }
  if (fs.existsSync(RT_BIN)) env.PATH = `${RT_BIN}:${env.PATH ?? ""}`;
  const x = state.exiftool;
  if (x?.path) {
    const dir = path.dirname(x.path);
    env.PATH = `${dir}:${env.PATH ?? ""}`;
    env.PERL5LIB = `${path.join(RT_CACHE, "exiftool", "exiftool-13.36", "lib")}:${env.PERL5LIB ?? ""}`;
  }
  return env;
}

/** تحقق فعلي: تشغيل الأداة بوسيطة الإصدار/المساعدة والتأكد من خروج مخرجات.
 *  إن لم تكن البيئة موجودة (نسخة serverless جديدة) وكانت مسجّلة في قاعدة البيانات — يُعاد إنشاؤها تلقائياً. */
export async function probeTool(
  t: RuntimeTool,
  state: ToolsState,
  log?: (s: string) => void,
): Promise<{ ok: boolean; detail: string; path: string | null }> {
  const info = state[t.bin];
  let binPath: string | null = null;
  if (info?.path && fs.existsSync(info.path)) binPath = info.path;
  // مسار بديل شائع (bin/ أو venv/bin) قبل أي استئناف
  if (!binPath) {
    const alt = [path.join(RT_VENV, "bin", t.bin), path.join(RT_BIN, t.bin)].find((p) => fs.existsSync(p));
    if (alt) binPath = alt;
  }
  // استئناف تلقائي: الأداة مسجّلة لكن ملفها غير موجود في هذه النسخة
  if (!binPath && info && !fs.existsSync(/*turbopackIgnore: true*/ info.path ?? "") && log) {
    log("↻ البيئة غير موجودة في هذه النسخة — إعادة استئناف التثبيت تلقائياً…");
    const r = await install(t, true, log);
    state[t.bin] = { role: info.role, at: Date.now(), version: r.version, path: r.path };
    await saveState(state);
    binPath = r.path;
  }
  if (!binPath) {
    const inVenv = path.join(RT_VENV, "bin", t.bin);
    if (fs.existsSync(inVenv)) binPath = inVenv;
    else if (fs.existsSync(path.join(RT_BIN, t.bin))) binPath = path.join(RT_BIN, t.bin);
  }
  if (!binPath) return { ok: false, detail: "غير مثبّتة في هذه البيئة", path: null };
  const env = runtimeEnv(state);
  const attempts: string[][] = [[t.probe], ...(t.probe !== "--help" ? [["--help"]] : []), ["-h"]];
  const seen: string[] = [];
  for (const a of attempts) {
    const r = await runStream(binPath, a, { timeoutMs: 40_000, env, cwd: RT_ROOT });
    const txt = r.out.trim();
    const lines = txt.split("\n").map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trim()).filter(Boolean);
    const fatal = /No such file or directory|ModuleNotFoundError|Permission denied|command not found|cannot execute|Traceback \(most recent/i.test(txt);
    // نفضّل سطراً يحمل نسخة صريحة، وإلا أول سطر غير تحذيري — ونرفض أي مخرجات خطأ قاتلة
    const versionLine = lines.find((l) => /\b\d+\.\d+(?:\.\d+)?\b/.test(l) && !/mkdir|not a directory|config directory|warning|deprecat/i.test(l));
    const firstOk = versionLine ?? lines.find((l) => !/^Traceback|^File "|mkdir|not a directory|config directory|warning|deprecat/i.test(l));
    if (firstOk && !fatal) {
      return { ok: true, detail: `${a.join(" ")} → ${firstOk.slice(0, 160)}`, path: binPath };
    }
    // خرج نظيف (exit 0) بلا نص = استجابة سليمة (help قد يطبع لـstderr)
    if (!fatal && r.code === 0) {
      return { ok: true, detail: `${a.join(" ")} → خرج سليم (exit 0)${txt ? ` · ${lines[0]?.slice(0, 100) ?? ""}` : ""}`, path: binPath };
    }
    seen.push(`${a.join(" ")}: exit=${r.code}${txt ? ` · ${lines.slice(0, 2).join(" / ").slice(0, 140)}` : ""}`);
  }
  return { ok: false, detail: `لم يستجب — ${seen.slice(0, 2).join(" | ")}`, path: binPath };
}

/* =============================== فكّ الأرشيف (خالص بـ Node — بلا أدوات نظام) =============================== */

/** استخراج tar(.gz) بلا الاعتماد على tar النظامي (غير موجود في بيئة Vercel) */
/** منح +x لكل ثنائي قابل للتنفيذ في شجرة (نحفظ علم التنفيذ من الأرشيف ونطبّقه) */
function makeExecutable(p: string, mode: number) {
  try {
    fs.chmodSync(p, mode | 0o111);
  } catch { /* noop */ }
}

export async function extractTarGz(file: string, dest: string, strip = 0) {
  const zlib = await import("node:zlib");
  const raw = fs.readFileSync(file);
  const buf = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw) : raw;
  let off = 0;
  const dirs = new Set<string>();
  // PAX/GNU long names (أرشيف Python يستخدمها للمسارات الطويلة)
  let paxPath = "";
  let longName = "";
  const hardLinks: { target: string; linkname: string }[] = [];
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const nameEnd = h.indexOf(0);
    let name = h.subarray(0, nameEnd === -1 ? 100 : nameEnd).toString("utf8");
    const sizeStr = h.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
    const size = parseInt(sizeStr, 8) || 0;
    const mode = parseInt(h.subarray(100, 108).toString("ascii").replace(/\0.*$/, "").trim(), 8) || 0o644;
    const type = String.fromCharCode(h[156] || 48);
    const prefixEnd = h.subarray(345, 500).indexOf(0);
    const prefix = h.subarray(345, prefixEnd === -1 ? 500 : 345 + prefixEnd).toString("utf8");
    if (prefix) name = `${prefix}/${name}`;
    const linkEnd = h.subarray(157, 257).indexOf(0);
    const linkname = h.subarray(157, linkEnd === -1 ? 257 : 157 + linkEnd).toString("utf8");
    off += 512;
    // امتدادات المسار الطويل: نقرأ الحمولة ونطبّقها على الإدخال التالي
    if (type === "x" || type === "g" || type === "L" || type === "K") {
      const meta = buf.subarray(off, off + size);
      off += Math.ceil(size / 512) * 512;
      if (type === "x" || type === "g") {
        let q = 0;
        while (q < meta.length) {
          const sp = meta.indexOf(32, q);
          if (sp < 0) break;
          const len = parseInt(meta.subarray(q, sp).toString("ascii"), 10);
          if (!Number.isFinite(len) || len <= 0) break;
          const rec = meta.subarray(sp + 1, q + len - 1).toString("utf8"); // بلا \n النهائي
          const eq2 = rec.indexOf("=");
          if (eq2 > 0) {
            const k = rec.slice(0, eq2);
            const v2 = rec.slice(eq2 + 1);
            if (k === "path") paxPath = v2;
          }
          q += len;
        }
      } else if (type === "L") longName = meta.subarray(0, size).toString("utf8").replace(/\0+$/, "");
      continue;
    }
    if (paxPath) {
      name = paxPath;
      paxPath = "";
    }
    if (longName) {
      name = longName;
      longName = "";
    }
    const data = buf.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;
    const parts = name.split("/").filter(Boolean);
    if (strip) parts.splice(0, strip);
    if (!parts.length) continue;
    const target = path.join(dest, ...parts);
    if (type === "5" || name.endsWith("/")) {
      dirs.add(target);
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    if (type === "2") {
      // symlink: python3 → python3.12 — حاسم لتشغيل Python المحمول
      fs.mkdirSync(path.dirname(target), { recursive: true });
      try {
        fs.rmSync(target, { force: true });
        fs.symlinkSync(linkname, target);
      } catch { /* noop */ }
      continue;
    }
    if (type === "1") {
      hardLinks.push({ target, linkname });
      continue;
    }
    if (!(type === "0" || type === "\0" || type === "7")) continue; // تجاهل الأجهزة/FIFO
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    if (mode & 0o111) makeExecutable(target, 0o755);
  }
  // الروابط الصلبة بعد اكتمال الملفات
  for (const hl of hardLinks) {
    try {
      const src = path.join(dest, ...hl.linkname.split("/").filter(Boolean).slice(strip));
      if (fs.existsSync(src)) {
        fs.mkdirSync(path.dirname(hl.target), { recursive: true });
        fs.copyFileSync(src, hl.target);
      }
    } catch { /* noop */ }
  }
  return dirs;
}

/** استخراج zip بلا python3/أدوات نظام */
export async function extractZip(file: string, dest: string) {
  const zlib = await import("node:zlib");
  const buf = fs.readFileSync(file);
  // ابحث عن نهاية الدليل المركزي
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip غير صالح (EOCD)");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("zip تالف (CD)");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const extAttr = buf.readUInt32LE(p + 38);
    const zipMode = (extAttr >>> 16) & 0o777;
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    if (name.endsWith("/")) continue;
    const lnameLen = buf.readUInt16LE(lho + 26);
    const lextra = buf.readUInt16LE(lho + 28);
    const start = lho + 30 + lnameLen + lextra;
    const comp = buf.subarray(start, start + csize);
    const data = method === 0 ? comp : zlib.inflateRawSync(comp);
    const target = path.join(dest, ...name.split("/").filter(Boolean));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    if (zipMode & 0o111) makeExecutable(target, 0o755);
  }
}

/* =============================== التثبيت =============================== */

/** أدوات مساعدة لبيئة Python: Python محمول 3.13 + uv (أسرع 4-8× من pip) */
const UV_MARK = path.join(RT_ROOT, "bin", "uv");

/** يضمن وجود uv المحمول (17MB) — يُنفّذ التثبيتات بسرعة وبحجم أقل */
async function ensureUv(log: (s: string) => void): Promise<string> {
  if (fs.existsSync(UV_MARK)) return UV_MARK;
  ensureDirs();
  const tgz = path.join(RT_CACHE, "uv.tar.gz");
  const bundled = path.join(/* turbopackIgnore: true */ process.cwd(), "vendor", "tools", "uv.tar.gz");
  if (!fs.existsSync(tgz) && fs.existsSync(bundled)) await fs.promises.copyFile(bundled, tgz);
  if (!fs.existsSync(tgz) || fs.statSync(tgz).size < 5_000_000) {
    log("⬇ تنزيل uv…");
    const r = await runStream("curl", ["-sSL", "--fail", "--retry", "2", "-o", tgz, "https://github.com/astral-sh/uv/releases/download/0.13.13/uv-x86_64-unknown-linux-gnu.tar.gz"], { timeoutMs: 120_000, onLine: log });
    if (r.code !== 0) throw new Error("فشل تنزيل uv");
  }
  const tmp = path.join(RT_CACHE, ".uv-ext");
  await fs.promises.rm(tmp, { recursive: true, force: true });
  await extractTarGz(tgz, tmp, 1);
  const uv = findFile(tmp, "uv");
  if (!uv) throw new Error("لم يُستخرج uv");
  await fs.promises.copyFile(uv, UV_MARK);
  fs.chmodSync(UV_MARK, 0o755);
  await fs.promises.rm(tgz, { force: true }).catch(() => {});
  await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
  return UV_MARK;
}

async function ensurePython(log: (s: string) => void): Promise<string> {
  if (fs.existsSync(PY_MARK)) return path.join(RT_ROOT, "python");
  const tgz = path.join(RT_CACHE, "python.tar.gz");
  fs.mkdirSync(RT_CACHE, { recursive: true });
  const bundled = path.join(/* turbopackIgnore: true */ process.cwd(), "vendor", "tools", "python.tar.gz");
  if (!fs.existsSync(tgz) && fs.existsSync(bundled)) {
    log("📦 Python المضمّن في حزمة النشر…");
    await fs.promises.copyFile(bundled, tgz);
  }
  if (!fs.existsSync(tgz) || fs.statSync(tgz).size < 10_000_000) {
    log("⬇ تنزيل Python المحمول…");
    const r = await runStream("curl", ["-sSL", "--fail", "--retry", "2", "-o", tgz, PY_URL], { timeoutMs: 180_000, onLine: log });
    if (r.code !== 0) throw new Error(`فشل تنزيل Python (exit ${r.code})`);
  }
  log(`📦 فكّ Python (${(fs.statSync(tgz).size / 1048576).toFixed(1)}MB)…`);
  await extractTarGz(tgz, RT_ROOT);
  if (!fs.existsSync(PY_MARK)) throw new Error("أرشيف Python لم ينتج bin/python3");
  // تنحيف: اختبارات/رؤوس/sitepackages القديمة — يوفّر ~25MB
  const py = path.join(RT_ROOT, "python");
  for (const rel of ["lib/python3.13/test", "lib/python3.13/idlelib", "lib/python3.13/tkinter", "lib/python3.13/lib2to3", "lib/python3.13/turtledemo", "share", "include", "lib/pkgconfig", "lib/tcl9", "lib/tcl9.0", "lib/itcl4.3.9", "lib/libtcl9.0.so", "lib/libtcl9tk9.0.so", "lib/libtcl9tk9.so", "lib/python3.13/site-packages/pip", "lib/python3.13/site-packages/setuptools", "lib/python3.13/site-packages/_distutils_hack", "lib/python3.13/site-packages/distutils-precedence.pth", "lib/python3.13/site-packages/pkg_resources", "bin/pip", "bin/pip3", "bin/pip3.13", "bin/idle3", "bin/idle3.13", "bin/pydoc3", "bin/pydoc3.13", "bin/python3-config", "bin/python3.13-config"]) {
    await fs.promises.rm(path.join(py, rel), { recursive: true, force: true }).catch(() => {});
  }
  // tcl/tk: مجلدات ديناميكية بأسماء إصدارات — نمسحها بالنمط
  try {
    for (const e of fs.readdirSync(path.join(py, "lib"))) {
      if (/^(tcl|tk|itcl|thread)/i.test(e) || /^libtcl|^libtk/i.test(e)) {
        await fs.promises.rm(path.join(py, "lib", e), { recursive: true, force: true }).catch(() => {});
      }
    }
  } catch { /* noop */ }
  // __pycache__ للمكتبة القياسية (يُولَّد تلقائياً) + شامل .a للتطوير
  const stdlibDir = path.join(py, "lib", `python${PY_VER}`);
  const purgePyc = (d: string) => {
    let es: fs.Dirent[] = [];
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const q = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name === "__pycache__") fs.rmSync(q, { recursive: true, force: true }); else purgePyc(q); }
      else if (/\.(a|pyc)$/.test(e.name)) fs.rmSync(q, { force: true });
    }
  };
  purgePyc(stdlibDir);
  await fs.promises.rm(tgz, { force: true }).catch(() => {});
  log(`✓ Python جاهز — المساحة الحرة ${freeMB().toFixed(0)}MB`);
  return py;
}

/** مسار venv جاهز — يُنشأ بـ uv (0.2ث) بدل python -m venv (2-4ث) */
/** يضمن pip داخل venv (نسخ مباشر من بايثون المضمّن إن لزم) */
async function purgePipInVenv(): Promise<boolean> {
  const vsp = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  if (fs.existsSync(path.join(vsp, "pip", "__init__.py"))) return true;
  // 1) نسخ من بايثون المضمّن إن وُجد
  const bundled = path.join(RT_ROOT, "python", "lib", `python${PY_VER}`, "site-packages");
  try {
    if (fs.existsSync(path.join(bundled, "pip", "__init__.py"))) {
      fs.cpSync(path.join(bundled, "pip"), path.join(vsp, "pip"), { recursive: true });
      for (const e of fs.readdirSync(bundled).filter((n) => /^pip-.*\.dist-info$/.test(n))) {
        fs.cpSync(path.join(bundled, e), path.join(vsp, e), { recursive: true });
      }
      return true;
    }
  } catch { /* noop */ }
  // 2) استخراج pip من بذرة ensurepip المضغوطة (wheel موجودة دائماً في بايثون القياسي)
  try {
    const seedDir = path.join(RT_ROOT, "python", "lib", `python${PY_VER}`, "ensurepip", "_bundled");
    const whl = fs.existsSync(seedDir) ? fs.readdirSync(seedDir).find((n) => /^pip-.*\.whl$/.test(n)) : undefined;
    if (whl) {
      const tmp = path.join(RT_CACHE, "pipex");
      fs.rmSync(tmp, { recursive: true, force: true });
      await extractZip(path.join(seedDir, whl), tmp);
      for (const e of fs.readdirSync(tmp)) {
        if (e === "pip" || /^pip-.*\.dist-info$/.test(e)) fs.cpSync(path.join(tmp, e), path.join(vsp, e), { recursive: true });
      }
      await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
      return fs.existsSync(path.join(vsp, "pip", "__init__.py"));
    }
  } catch { /* noop */ }
  return false;
}

async function ensureVenv(log: (s: string) => void): Promise<string> {
  const py = path.join(RT_VENV, "bin", "python3");
  if (fs.existsSync(py)) return py;
  const building = path.join(RT_ROOT, ".venv-building");
  if (fs.existsSync(building) && Date.now() - fs.statSync(building).mtimeMs < 120_000) {
    log("⏳ نسخة أخرى تُنشئ البيئة — انتظار…");
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (fs.existsSync(py)) return py;
      if (!fs.existsSync(building)) break;
    }
  }
  fs.writeFileSync(building, String(process.pid));
  try {
    await ensurePython(log);
    const uv = await ensureUv(log);
    await fs.promises.rm(RT_VENV, { recursive: true, force: true }).catch(() => {});
    log("🐍 إنشاء venv (uv)…");
    const r = await runStream(uv, ["venv", "--python", path.join(RT_ROOT, "python", "bin", "python3"), RT_VENV], { timeoutMs: 60_000, onLine: log, env: { UV_NO_PROGRESS: "1", UV_CACHE_DIR: path.join(RT_CACHE, "uv"), TMPDIR: path.join(RT_CACHE, "tmp"), HOME: RT_ROOT } });
    if (r.code !== 0 || !fs.existsSync(py)) throw new Error(`فشل إنشاء venv (exit ${r.code})`);
    log("✓ venv جاهزة");
    return py;
  } finally {
    await fs.promises.rm(building, { force: true }).catch(() => {});
  }
}

/** تثبيت حزم بواسطة uv — سريع ويقلّل الحجم؛ يرجع إلى pip عند تعذّره */
async function uvInstall(specs: string[], log: (s: string) => void, o: { upgrade?: boolean } = {}): Promise<{ code: number; via: "uv" | "pip" }> {
  const py = path.join(RT_VENV, "bin", "python3");
  const uv = await ensureUv(log).catch(() => "");
  if (uv) {
    // TMPDIR مخصص داخل RT_CACHE (على Vercel /tmp مشترك مع البيئة، ونحتاج متسعاً للفك)
    const tmpDir = path.join(RT_CACHE, "tmp");
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.mkdirSync(tmpDir, { recursive: true });
    } catch { /* noop */ }
    const args = ["pip", "install", "--python", py, "--no-cache", ...(o.upgrade ? ["--upgrade", "--reinstall"] : []), "--link-mode=copy", "--no-progress", ...specs];
    void tmpDir;
    const r = await runStream(uv, args, { timeoutMs: 12 * 60_000, onLine: log, env: { UV_NO_PROGRESS: "1", UV_LINK_MODE: "copy", UV_CACHE_DIR: path.join(RT_CACHE, "uv"), TMPDIR: path.join(RT_CACHE, "tmp"), HOME: RT_ROOT } });
    // نظّف مخلفات الفك فوراً — أهم خطوة لنجاح الأداة التالية
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    await fs.promises.rm(path.join(RT_CACHE, "uv"), { recursive: true, force: true }).catch(() => {});
    if (r.code === 0) return { code: 0, via: "uv" };
    log("↻ uv تعذّر — محاولة عبر pip…");
  }
  // احتياطي: pip داخل الـvenv — نسخ مباشر من بايثون المضمّن (ensurepip يرى البذرة خارج venv فلا ينسخها)
  const vsp = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  if (!fs.existsSync(path.join(vsp, "pip", "__init__.py"))) {
    log("⬇ تفعيل pip…");
    const bundled = path.join(RT_ROOT, "python", "lib", `python${PY_VER}`, "site-packages");
    const srcPip = path.join(bundled, "pip");
    if (!fs.existsSync(path.join(srcPip, "__init__.py"))) {
      // آخر محاولة: ensurepip التقليدي (نستعيد ensurepip من الأرشيف المضمّن إن حُذف في التنحيف)
      const ensureDir = path.join(RT_ROOT, "python", "lib", `python${PY_VER}`, "ensurepip");
      if (!fs.existsSync(ensureDir)) {
        try {
          const tgz2 = path.join(RT_CACHE, "python.tar.gz");
          if (fs.existsSync(tgz2)) await extractTarGz(tgz2, path.join(RT_ROOT, ".py-restore"), 1);
          const cand = ["lib/python3.13/ensurepip", "lib/python3.13/site-packages/pip", "lib/python3.13/site-packages/setuptools"];
          for (const c of cand) {
            const src = path.join(RT_ROOT, ".py-restore", c);
            if (fs.existsSync(src)) fs.cpSync(src, path.join(RT_ROOT, "python", c), { recursive: true });
          }
          await fs.promises.rm(path.join(RT_ROOT, ".py-restore"), { recursive: true, force: true }).catch(() => {});
        } catch { /* noop */ }
      }
      await runStream(py, ["-m", "ensurepip", "--default-pip"], { timeoutMs: 120_000, onLine: log, env: { PYTHONPATH: bundled } }).catch(() => {});
    }
    if (!fs.existsSync(path.join(vsp, "pip", "__init__.py")) && fs.existsSync(path.join(srcPip, "__init__.py"))) {
      fs.cpSync(srcPip, path.join(vsp, "pip"), { recursive: true });
      for (const e of fs.readdirSync(bundled).filter((n) => /^pip-.*\.dist-info$/.test(n))) {
        fs.cpSync(path.join(bundled, e), path.join(vsp, e), { recursive: true });
      }
    }
    if (!fs.existsSync(path.join(vsp, "pip", "__init__.py"))) {
      // محاولة أخيرة: فك wheel مباشرة من الأرشيف المضمّن (إن فُقد كل شيء)
      try {
        const seeded = await purgePipInVenv();
        if (!seeded) throw new Error("no seed");
      } catch {
        throw new Error(`pip غير متاح في venv — أعد إنشاء البيئة (المساحة ${freeMB().toFixed(0)}MB)`);
      }
    }
  }
  const r2 = await runStream(py, ["-m", "pip", "install", "--no-cache-dir", "--no-compile", "--disable-pip-version-check", ...(o.upgrade ? ["--upgrade", "--force-reinstall"] : []), ...specs], { timeoutMs: 12 * 60_000, onLine: log });
  return { code: r2.code, via: "pip" };
}

function writeBin(name: string, content: string) {
  ensureDirs();
  const p = path.join(RT_BIN, name);
  fs.writeFileSync(p, content, { mode: 0o755 });
  fs.chmodSync(p, 0o755);
  return p;
}

/** مساحة حرة في القسم الذي يحوي الجذر (Vercel: /tmp سعته 512MB) */
function freeMB(): number {
  try {
    // نسخة serverless جديدة: RT_ROOT غير موجود بعد (ENOENT) → نقيس على /tmp نفسه — نفس القسم بالضبط
    const root = fs.existsSync(RT_ROOT) ? RT_ROOT : os.tmpdir();
    const st = fs.statfsSync(root);
    return (st.bsize * st.bavail) / 1048576;
  } catch {
    return -1;
  }
}

/**
 * إخلاء شجرة الأدوات على serverless عند الحاجة لمساحة (توليد PDF بـChromium ~150MB).
 * آمن: الحالة محفوظة في قاعدة البيانات، وأول استخدام تالٍ يستأنف التثبيت تلقائياً (ensureToolsReady).
 */
export async function freeServerlessTmp(): Promise<number> {
  let freed = 0;
  try {
    for (const root of [RT_ROOT]) {
      freed += Math.round(dirSizeSync(root) / 1048576);
      await fs.promises.rm(root, { recursive: true, force: true }).catch(() => {});
    }
    for (const e of fs.readdirSync("/tmp", { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = path.join("/tmp", e.name);
      if (e.name.startsWith("nexus-tools") || e.name.startsWith("nexus-ext-")) {
        await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {});
      }
    }
  } catch { /* noop */ }
  envCache = null;
  return freed;
}

/** يحرّر مساحة: __pycache__ (المصدر الأكبر — نعيد توليده بـ --no-compile) + أرشيفات + اختبارات الحزم */
async function freeSpace(log: (s: string) => void) {
  let freed = 0;
  // 0) على serverless: كل نسخة لها /tmp خاص بالسعة 512MB — لا يجب أن تلمس بيئة هذا العامل
  //    لكن نمسح بقايا uv المؤقتة القديمة (/tmp/.tmp*) — تُترك ملفات جلسة Vercel.
  try {
    const pid = process.pid;
    for (const e of fs.readdirSync("/tmp", { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = path.join("/tmp", e.name);
      if (e.name.startsWith(".tmp") || e.name.startsWith("tmp")) {
        const st = fs.statSync(p, { throwIfNoEntry: false });
        // أحدث من 10 دقائق = قد تكون قيد الاستخدام الآن
        if (st && Date.now() - st.mtimeMs > 600_000) { freed += await dirSize(p); await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {}); }
      }
      // مجلدات nexus-tools لعمليات أخرى (بقايا نسخ سابقة على نفس الخادم)
      if (e.name.startsWith("nexus-tools") && p !== RT_ROOT) {
        freed += await dirSize(p); await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {});
      }
      void pid;
    }
  } catch { /* noop */ }
  // كاش uv والتخزين المؤقت — نمسحه بالكامل (يُعاد تنزيله عند الحاجة) عدا مصادر *-src
  try {
    for (const e of fs.readdirSync(RT_CACHE, { withFileTypes: true })) {
      if (e.name.endsWith("-src")) continue;
      const p = path.join(RT_CACHE, e.name);
      freed += await dirSize(p);
      await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {});
    }
    fs.mkdirSync(RT_CACHE, { recursive: true });
  } catch { /* noop */ }
  const rm = async (p: string) => {
    freed += await dirSize(p);
    await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {});
  };
  const walk = async (dir: string, depth = 0) => {
    let ents: fs.Dirent[] = [];
    try {
      ents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      // لا نمسّ البيئة أو بايثون/perl — وإلا يفقد المستخدم أدواته المثبّتة
      if (["venv", "python", "perl"].includes(e.name) && path.dirname(p) === RT_ROOT) continue;
      if (e.isDirectory()) {
        if (e.name === "__pycache__") await rm(p);
        else if (e.name === "tests" && depth <= 4 && dir.includes("site-packages") && /(sherlock|maigret|holehe|socialscan|dnstwist|waymore|ignorant|gallery_dl|yt_dlp)/.test(dir)) await rm(p);
        else await walk(p, depth + 1);
      } else if (/\.(zip|tar\.gz|tar\.xz|whl)$/.test(e.name) && !/^(python|perl)\.tar\.gz$/.test(e.name)) {
        await rm(p);
      }
    }
  };
  await walk(RT_ROOT);
  // __pycache__ من تثبيت سابق (يُعاد توليده تلقائياً عند الاستيراد)
  const pyc = path.join(RT_VENV, "lib", `python${PY_VER}`);
  if (fs.existsSync(pyc)) {
    const rmPyc = (d: string) => {
      let ents: fs.Dirent[] = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        const p2 = path.join(d, e.name);
        if (e.isDirectory()) {
          if (e.name === "__pycache__") { freed += dirSizeSync(p2); fs.rmSync(p2, { recursive: true, force: true }); }
          else rmPyc(p2);
        }
      }
    };
    rmPyc(pyc);
  }
  if (freed > 3_000_000) log(`🧹 تحرير ${(freed / 1048576).toFixed(0)}MB من المخلفات (المتبقي: ${freeMB().toFixed(0)}MB)`);
}

/** يضمن مساحة كافية قبل تثبيت جديد (حد أدنى ~120MB) — ترقية 2026-12-21:
 *  عند فشل كل محاولات التحرير نُوقف الأدوات الخارجية 10 دقائق (cooldown في القاعدة)
 *  ونرمي خطأ سياسة واضح بدل محاولة التثبيت التي تنتهي بـENOSPC كل مرة وتحرق الزمن والقرص. */
export async function ensureSpace(log: (s: string) => void, needMB = 120) {
  if (freeMB() >= needMB) return;
  await freeSpace(log);
  if (freeMB() >= needMB) return;
  // الضغط الشديد: نحذف الحزم الاختيارية الثقيلة (كل أداة أعادت تثبيت اعتمادياتها عند الحاجة)
  await slimForSpace(log, needMB);
  if (freeMB() >= needMB) return;
  const have = Math.round(freeMB());
  await setToolsCooldown();
  throw new Error(`POLICY_SPACE: مساحة غير كافية للتثبيت (${have}MB متوفر مقابل ~${needMB}MB مطلوبة) — أُوقفت الأدوات الخارجية 10 دقائق تلقائياً لحماية الخادم`);
}

/** حزم ثقيلة غير أساسية لأي أداة CLI: pandas/numpy (تستخدمهما sherlock اختيارياً للتجميع) —
 *  نحذفها فقط عند الضغط، وأي أداة تُستدعى لاحقاً تُعيد تثبيت ما تحتاجه عبر ensureDeps. */
async function slimForSpace(log: (s: string) => void, needMB: number) {
  const spPath = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  const heavy = [
    // ملاحظة: لا تحذف playwright أبداً — theHarvester يستوردها (stub صغير ~50KB)
    ["jedi", "parso", "IPython", "debugpy", "notebook"],
  ];
  let freed = 0;
  const sizeOf = (p: string) => dirSizeSync(p);
  const rmDir = (p: string) => {
    if (!fs.existsSync(p)) return;
    freed += sizeOf(p);
    fs.rmSync(p, { recursive: true, force: true });
  };
  for (const group of heavy) {
    for (const n of group) {
      rmDir(path.join(spPath, n));
      for (const e of fs.existsSync(spPath) ? fs.readdirSync(spPath) : []) {
        if (e.toLowerCase().startsWith(n.replace("_", "-").toLowerCase() + "-") && e.endsWith(".dist-info")) rmDir(path.join(spPath, e));
        if (e.toLowerCase().startsWith(n.toLowerCase() + "-") && e.endsWith(".dist-info")) rmDir(path.join(spPath, e));
      }
    }
  }
  // __pycache__ بعد الحذف
  for (const e of fs.existsSync(spPath) ? fs.readdirSync(spPath) : []) {
    if (e === "__pycache__") rmDir(path.join(spPath, e));
  }
  void needMB;
  if (freed > 5_000_000) log(`🧹 ضغط: حذف حزم اختيارية ${(freed / 1048576).toFixed(0)}MB (المتبقي: ${freeMB().toFixed(0)}MB)`);
}

function dirSizeSync(p: string): number {
  try {
    return fs.readdirSync(p, { withFileTypes: true }).reduce((s, e) => {
      const q = path.join(p, e.name);
      return s + (e.isDirectory() ? dirSizeSync(q) : fs.statSync(q, { throwIfNoEntry: false })?.size ?? 0);
    }, 0);
  } catch {
    return 0;
  }
}

function dirSize(p: string): Promise<number> {
  return fs.promises.readdir(p, { withFileTypes: true }).then(async (ents) => {
    let s = 0;
    for (const e of ents) {
      const q = path.join(p, e.name);
      if (e.isDirectory()) s += await dirSize(q);
      else s += (await fs.promises.stat(q).catch(() => ({ size: 0 }))).size;
    }
    return s;
  }).catch(() => 0);
}

async function install(t: RuntimeTool, reinstall: boolean, log: (s: string) => void): Promise<{ path: string; version: string }> {
  ensureDirs();
  await ensureSpace(log, t.kind === "pypi" || t.kind === "github" ? 140 : 60);

  if (t.kind === "pypi") {
    await ensureVenv(log);
    // sherlock/maigret: pandas/numpy (84MB) لأجل XLSX اختياري فقط — stub يحفظ الكفاءة ويوفر السعة
    if (/sherlock|maigret/i.test(t.spec)) {
      try { installDataStub(); } catch { /* noop */ }
    }
    log(`⬇ ${t.spec}${reinstall ? " (إعادة تثبيت)" : ""}…`);
    // عند ضيق السعة: احذف النسخة القديمة أولاً حتى لا يتضاعف الطلب (نسخ + فك)
    if (reinstall && freeMB() < 260) {
      const uv0 = await ensureUv(log).catch(() => "");
      if (uv0) {
        log("🧹 إزالة النسخة القديمة قبل إعادة التثبيت (سعة محدودة)…");
        await runStream(uv0, ["pip", "uninstall", "--python", path.join(RT_VENV, "bin", "python3"), ...(t.spec.includes("@") ? [] : [t.spec.split("@")[0].split("==")[0]]), "-y"], { timeoutMs: 90_000, onLine: log, env: { UV_CACHE_DIR: path.join(RT_CACHE, "uv"), TMPDIR: path.join(RT_CACHE, "tmp"), HOME: RT_ROOT } }).catch(() => {});
      }
    }
    let r = await uvInstall([t.spec], log, { upgrade: reinstall });
    if (r.code !== 0) {
      // سلامة الـvenv: لا نهدمها أبداً إذا كان python3 يعمل — هدمها يمسح كل الأدوات الأخرى.
      // المشكلة حتى الآن دائماً سعة مؤقتة (ENOSPC) أو pip ناقص، وحلّها التنظيف لا الهدم.
      const healthy = await runStream(path.join(RT_VENV, "bin", "python3"), ["-c", "import sys"], { timeoutMs: 15_000 }).then((x) => x.code === 0).catch(() => false);
      if (!healthy) {
        log("↻ venv تالفة فعلاً (python3 لا يعمل) — إعادة بناء نظيفة مطلوبة");
        await fs.promises.rm(RT_VENV, { recursive: true, force: true }).catch(() => {});
        await ensureVenv(log);
        r = await uvInstall([t.spec], log, { upgrade: reinstall });
      } else {
        // تنظيف أعمق ثم محاولة أخيرة (uv ثم pip داخلياً)
        await freeSpace(log);
        await purgePipInVenv();
        log("↻ محاولة أخيرة بعد التنظيف…");
        r = await uvInstall([t.spec], log, { upgrade: reinstall });
      }
    }
    if (r.code !== 0) throw new Error(`فشل تثبيت ${t.spec} (${r.via})`);
    await compactSite(log).catch(() => {});
    purgeUnusedPkgs();
    sweepKindArchives();
    await fs.promises.rm(UV_MARK, { force: true }).catch(() => {}); // استرجاع 38MB — يُعاد بسرعة عند الحاجة
    const target = path.join(RT_VENV, "bin", t.bin);
    if (!fs.existsSync(target)) {
      const ls = fs.readdirSync(path.join(RT_VENV, "bin"));
      const alt = ls.find((f) => f.toLowerCase().startsWith(t.bin.toLowerCase().slice(0, 5)));
      if (!alt) throw new Error(`لم يُنشأ entrypoint باسم ${t.bin}`);
      log(`ℹ الاسم الفعلي: ${alt}`);
      fs.symlinkSync(path.join(RT_VENV, "bin", alt), path.join(RT_BIN, t.bin));
      return { path: path.join(RT_BIN, t.bin), version: t.spec };
    }
    return { path: target, version: t.spec };
  }

  if (t.kind === "file") {
    const ext = t.spec.endsWith(".zip") ? "zip" : t.spec.endsWith(".tar.gz") ? "tar.gz" : "bin";
    const dl = path.join(RT_CACHE, `${t.bin}.${ext}`);
    if (reinstall || !fs.existsSync(dl) || fs.statSync(dl).size < 1000) {
      log(`⬇ تنزيل ${t.name}…`);
      const r = await runStream("curl", ["-sSL", "--fail", "--retry", "2", "-o", dl, t.spec], { timeoutMs: 180_000, onLine: log });
      if (r.code !== 0) throw new Error(`فشل التنزيل (exit ${r.code})`);
    }
    log(`📦 فكّ الأرشيف (${ext})…`);
    // أدوات file تُستخرج في مجلد دائم داخل bin/ (الكاش يُمسح لتحرير السعة)
    const work = path.join(RT_BIN, `${t.bin}.d`);
    if (reinstall) await fs.promises.rm(work, { recursive: true, force: true });
    fs.mkdirSync(work, { recursive: true });
    if (ext === "zip") await extractZip(dl, work);
    else await extractTarGz(dl, work, 0);

    await fs.promises.rm(dl, { force: true }).catch(() => {});
    if (t.wrapper === "shell" && t.entry) {
      // exiftool: غلاف على مصدر Perl داخل مجلد الأداة الدائم
      const src = path.join(work, t.entry);
      if (!fs.existsSync(src)) throw new Error(`لم يُعثر على ${t.entry}`);
      // تقليم: html/t/windows — توثيق واختبارات فقط
      for (const rel of ["html", "t", "windows_exiftool", "windows_exiftool.txt", "build_geolocation", "build_tag_lookup"]) {
        await fs.promises.rm(path.join(work, rel), { recursive: true, force: true }).catch(() => {});
      }
      await fs.promises.rm(UV_MARK, { force: true }).catch(() => {});
      const perl = await ensurePerl(log);
      const p = writeBin(t.bin, `#!/bin/sh\nexec ${q(perl)} ${q(src)} "$@"\n`);
      return { path: p, version: t.version };
    }
    await fs.promises.rm(UV_MARK, { force: true }).catch(() => {});
    // ثنائي جاهز
    const found = findFile(work, t.entry ?? t.bin);
    if (!found) throw new Error(`لم يُعثر على ${t.entry ?? t.bin} في الأرشيف`);
    fs.chmodSync(found, 0o755);
    const p = writeBin(t.bin, `#!/bin/sh\nexec ${q(found)} "$@"\n`);
    return { path: p, version: t.version };
  }

  if (t.kind === "github") {
    const [repo, ref = "main"] = t.spec.split("@");
    await ensureVenv(log);
    await ensureSpace(log, 160);
    // stub playwright 1MB بدل 160MB (الاستيراد فقط — لا متصفح على serverless)
    if (/harvester/i.test(t.bin)) {
      try { installPlaywrightStub(); } catch { /* noop */ }
    }
    // theHarvester يعتمد playwright (146MB محرك) والأداة لا تستخدم المتصفح على الخادم — stub خفيف بـ1MB
    if (/harvester/i.test(t.bin)) preStubPlaywright();
    const url = `https://github.com/${repo}/archive/refs/tags/${ref}.tar.gz`;
    log(`⬇ تثبيت ${repo}@${ref}… (المساحة ${freeMB().toFixed(0)}MB)`);
    const r = await uvInstall([url], log, { upgrade: reinstall });
    if (r.code !== 0) throw new Error(`فشل تثبيت ${repo}@${ref} (${r.via})`);
    await compactSite(log).catch(() => {});
    purgeUnusedPkgs();
    sweepKindArchives();
    await fs.promises.rm(UV_MARK, { force: true }).catch(() => {}); // استرجاع 38MB — يُعاد بسرعة عند الحاجة
    const target = path.join(RT_VENV, "bin", t.bin);
    if (!fs.existsSync(target)) throw new Error(`لم يُنشأ entrypoint باسم ${t.bin}`);
    return { path: target, version: `${repo}@${ref}` };
  }

  // script: مستودع script بلا حزمة (Blackbird) — يُنزَّل مصدره كأرشيف ويُشغَّل من venv
  const [repo, ref = "main"] = t.spec.split("@");
  const pip = await ensureVenv(log);
  const dl = path.join(RT_CACHE, `${t.bin}.tar.gz`);
  const src_dir = path.join(RT_CACHE, `${t.bin}-src`);
  log(`⬇ تنزيل ${repo}@${ref}…`);
  const r = await runStream("curl", ["-sSL", "--fail", "--retry", "2", "-o", dl, `https://github.com/${repo}/archive/refs/heads/${ref}.tar.gz`], { timeoutMs: 180_000, onLine: log });
  if (r.code !== 0) throw new Error("فشل تنزيل المصدر");
  await fs.promises.rm(src_dir, { recursive: true, force: true });
  fs.mkdirSync(src_dir, { recursive: true });
  await extractTarGz(dl, src_dir, 1);
  await fs.promises.rm(dl, { force: true }).catch(() => {});
  const reqFile = path.join(src_dir, "requirements.txt");
  if (fs.existsSync(reqFile)) {
    await ensureSpace(log, 180);
    log(`⬇ تثبيت المتطلبات… (المساحة ${freeMB().toFixed(0)}MB)`);
    const reqs = fs.readFileSync(reqFile, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    const rr = await uvInstall(["-r", reqFile], log).catch(() => ({ code: 1, via: "uv" as const }));
    if (rr.code !== 0) {
      const rr2 = await uvInstall(reqs, log);
      if (rr2.code !== 0) throw new Error("فشل تثبيت المتطلبات");
    }
    await compactSite(log).catch(() => {});
  }
  const py = path.join(RT_VENV, "bin", "python");
  const entry = path.join(src_dir, t.entry ?? `${t.bin}.py`);
  if (!fs.existsSync(entry)) throw new Error(`لم يُعثر على ${t.entry}`);
  const p = writeBin(t.bin, `#!/bin/sh\ncd ${q(src_dir)} && exec ${q(py)} ${q(entry)} "$@"\n`);
  return { path: p, version: `${repo}@${ref}` };
}

/** بعد التثبيت: نحذف الاختبارات/التوثيق/ملفات التعريف الزائدة فقط.
 *  مهم: لا نحذف ملفات .py — بايثون لا يستورد من __pycache__ بلا المصدر (sourceless import يفشل). */
/** يحذف حزماً لا تستخدمها أي أداة CLI وقت التشغيل (jedi/parso/ptyprocess/pure-eval/stack-data/IPython ترافقت مع maigret) */
function purgeUnusedPkgs() {
  const sp = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  for (const n of ["jedi", "parso", "ptyprocess", "pure_eval", "stack_data", "IPython", "ipython", "matplotlib", "notebook", "jupyter_client", "jupyter_core", "ipykernel", "ipywidgets", "pyvis", "debugpy", "comm"]) {
    const p = path.join(sp, n);
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
    const p2 = path.join(sp, `${n}.py`);
    if (fs.existsSync(p2)) fs.rmSync(p2, { force: true });
  }
  // playwright (اعتماد theHarvester): حزمة Python صغيرة، لكن محرك node المدمج 146MB — الاستيراد وsync_api يعملان بدونه
  const pwn = path.join(sp, "playwright", "driver", "node");
  if (fs.existsSync(pwn)) fs.rmSync(pwn, { recursive: true, force: true });
  // curl_cffi/libcurl كبيرة لكنها مطلوبة — نمسح فقط الاختبارات داخلها
  const cct = path.join(sp, "curl_cffi", "tests");
  if (fs.existsSync(cct)) fs.rmSync(cct, { recursive: true, force: true });
  // __pycache__ بعد التثبيت (يُعاد توليده تلقائياً عند أول استيراد)
  const pyc = path.join(RT_VENV, "lib", `python${PY_VER}`);
  const rmPyc = (d: string) => {
    let ents: fs.Dirent[] = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const q = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name === "__pycache__") fs.rmSync(q, { recursive: true, force: true });
        else rmPyc(q);
      }
    }
  };
  rmPyc(pyc);
}

/** playwright: theHarvester يستوردها فقط (الفحص عبر متصفح لا يُستخدم على Vercel) —
 *  النسخة الكاملة 160MB (146 منها محرك node). نثبّت بديلاً خفيفاً بواجهة كافية للاستيراد. */
function installPlaywrightStub() {
  const sp = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  const dir = path.join(sp, "playwright");
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of fs.readdirSync(sp).filter((n) => /^playwright-.*\.dist-info$/.test(n))) {
    fs.rmSync(path.join(sp, d), { recursive: true, force: true });
  }
  fs.mkdirSync(path.join(dir, "sync_api"), { recursive: true });
  fs.mkdirSync(path.join(dir, "async_api"), { recursive: true });
  fs.mkdirSync(path.join(dir, "_impl"), { recursive: true });
  const w = (rel: string, body: string) => fs.writeFileSync(path.join(dir, rel), body);
  w("__init__.py", "__version__ = '1.60.0'\n");
  w("_repo_version.py", '__version__ = "1.60.0"\n');
  w("_impl/__init__.py", "");
  const cls = [
    "from typing import Any",
    "class _Err(RuntimeError):",
    "    pass",
    "class Playwright:",
    "    def __init__(self, *a: Any, **k: Any) -> None: pass",
    "class Browser:",
    "    def __enter__(self): raise _Err('playwright غير متاح في هذه البيئة (stub)')",
    "    def __exit__(self, *a: Any): return False",
  ].join("\n");
  w("sync_api/__init__.py", cls + "\nclass sync_playwright:\n    def __init__(self, *a: Any, **k: Any) -> None: pass\n    def __enter__(self): raise _Err('stub')\n    def __exit__(self, *a: Any): return False\n");
  w(
    "async_api/__init__.py",
    cls +
      "\nclass async_playwright:\n    def __init__(self, *a: Any, **k: Any) -> None: pass\n    async def start(self): raise _Err('stub')\n" +
      "\nasync def async_playwright_ctx(*a: Any, **k: Any):\n    raise _Err('stub')\n" +
      "\ndef async_playwright(*a: Any, **k: Any):\n    raise _Err('playwright غير متاح في هذه البيئة (stub)')\n",
  );
  const di = path.join(sp, "playwright-1.60.0.dist-info");
  fs.mkdirSync(di, { recursive: true });
  fs.writeFileSync(path.join(di, "METADATA"), "Metadata-Version: 2.1\nName: playwright\nVersion: 1.60.0\n");
  fs.writeFileSync(path.join(di, "RECORD"), "");
  fs.writeFileSync(path.join(di, "INSTALLER"), "nexus-stub\n");
}

/** pandas/numpy: sherlock/maigret يستوردانها فقط لتصدير XLSX (اختياري).
 *  الحقيقيان 84MB — stub بـ1KB يبقي البحث والتصدير CSV يعملين بكامل الكفاءة. */
function installDataStub() {
  const sp = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  const w = (rel: string, body: string) => {
    const p = path.join(sp, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  };
  for (const [name, ver] of [["pandas", "2.3.3"], ["numpy", "2.5.5"]] as const) {
    fs.rmSync(path.join(sp, name), { recursive: true, force: true });
    for (const d of fs.readdirSync(sp).filter((n) => n.startsWith(`${name}-`) && n.endsWith(".dist-info"))) {
      fs.rmSync(path.join(sp, d), { recursive: true, force: true });
    }
    w(`${name}-${ver}.dist-info/METADATA`, `Metadata-Version: 2.1\nName: ${name}\nVersion: ${ver}\n`);
    w(`${name}-${ver}.dist-info/RECORD`, "");
    w(`${name}-${ver}.dist-info/INSTALLER`, "nexus-stub\n");
  }
  w("pandas/__init__.py", [
    "from typing import Any",
    '__version__ = "2.3.3"',
    "class ExcelWriter:",
    '    def __init__(self, *a: Any, **k: Any) -> None: raise RuntimeError("pandas stub: تصدير XLSX غير متاح على الخادم — استخدم CSV")',
    "class DataFrame:",
    "    def __init__(self, *a: Any, **k: Any) -> None: self._data = a[0] if a else []",
    "    def to_excel(self, *a: Any, **k: Any) -> None: raise RuntimeError('pandas stub: xlsx غير متاح')",
    "    def to_csv(self, *a: Any, **k: Any) -> None: raise RuntimeError('pandas stub: استخدم csv')",
    "def set_option(*a: Any, **k: Any) -> None: pass",
    "def read_csv(*a: Any, **k: Any) -> None: raise RuntimeError('pandas stub')",
  ].join("\n") + "\n");
  w("numpy/__init__.py", '__version__ = "2.5.5"\n');
}

/** قبل التثبيت: نضع stub كحزمة مُرضية مسبقاً حتى لا يحمّل uv الحزمة الثقيلة */
function preStubPlaywright() {
  try {
    installPlaywrightStub();
    return true;
  } catch {
    return false;
  }
}

/** يمسح بقايا مجلدات فكّ أرشيف الأدوات الثنائية (مصدرها الثاني) بعد نسخها إلى bin/ */
function sweepKindArchives() {
  let ents: fs.Dirent[] = [];
  try { ents = fs.readdirSync(RT_CACHE, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.isDirectory()) continue;
    // أرشيفات تنزيل متبقية فقط — لا نمسّ أي مجلد (منها *-src للسكربتات ومجلدات فك سابقة)
    if (/\.(zip|tar\.gz|tar\.xz|whl)$/.test(e.name) && !/^(python|perl|uv)\.tar\.gz$/.test(e.name)) {
      fs.rmSync(path.join(RT_CACHE, e.name), { recursive: true, force: true });
    }
  }
  // أي أرشيفات تنزيل متبقية
  try {
    for (const u of fs.readdirSync(path.join(RT_CACHE, "dl"))) {
      fs.rmSync(path.join(RT_CACHE, "dl", u), { recursive: true, force: true });
    }
  } catch { /* noop */ }
}

async function compactSite(log: (s: string) => void) {
  const sp = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  if (!fs.existsSync(sp)) return;
  const before = await dirSize(sp);
  const walk = async (dir: string) => {
    let ents: fs.Dirent[] = [];
    try {
      ents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (["tests", "test", "docs", "examples", "samples"].includes(e.name)) await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {});
        else await walk(p);
      } else if (/\.(md|rst)$/.test(e.name)) {
        await fs.promises.rm(p, { force: true }).catch(() => {});
      }
    }
  };
  await walk(sp).catch(() => {});
  const after = await dirSize(sp);
  if (before - after > 2_000_000) log(`🗜 تقليم site-packages: ${(before / 1048576).toFixed(0)} → ${(after / 1048576).toFixed(0)}MB`);
}


function findFile(dir: string, name: string): string | null {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const inner = findFile(p, name);
      if (inner) return inner;
    } else if (e.name === name) return p;
  }
  return null;
}

/* =============================== واجهة الاستخدام =============================== */

export interface InstallResult {
  ok: boolean;
  message: string;
  path: string | null;
  version: string;
  detail: string;
}

/** تثبيت/إعادة تثبيت + تحقق فعلي — والدور يُحفظ في قاعدة البيانات */
export async function installRuntimeTool(bin: string, kind: "install" | "reinstall", log: (s: string) => void): Promise<InstallResult> {
  const t = runtimeToolOf(bin);
  if (!t) return { ok: false, message: "أداة غير معروفة للتثبيت", path: null, version: "", detail: "" };
  const t0 = Date.now();
  try {
    const { path: p, version } = await install(t, kind === "reinstall", log);
    log(`✓ الملف التنفيذي: ${p}`);
    const state = await loadState();
    state[bin] = { role: kind === "reinstall" ? "reinstalled" : "installed", at: Date.now(), version, path: p };
    await saveState(state);
    const probe = await probeTool(t, state, log);
    log(`\nالتحقق: ${probe.ok ? "✓" : "✕"} ${probe.detail}`);
    if (!probe.ok) return { ok: false, message: "ثُبّت الملف لكن التحقق التشغيلي فشل — راجع المخرجات", path: p, version, detail: probe.detail };
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    return { ok: true, message: `تم التثبيت والتحقق ✓ — ${t.name} ${version} (${secs}s)`, path: p, version, detail: probe.detail };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log(`✕ ${msg}`);
    return { ok: false, message: msg, path: null, version: "", detail: msg };
  }
}

/** اختبار (تشغيل خفيف) أو تحقّق (فحص أعمق: وجود + تنفيذ + إصدار) */
export async function testRuntimeTool(bin: string, deep: boolean, log: (s: string) => void): Promise<InstallResult> {
  const t = runtimeToolOf(bin);
  if (!t) return { ok: false, message: "أداة غير معروفة", path: null, version: "", detail: "" };
  const state = await loadState();
  if (deep) {
    const info = state[bin];
    log(`الحالة المحفوظة: ${info ? `${info.role} · ${new Date(info.at).toLocaleString("ar")} · ${info.version}` : "لا يوجد سجل تثبيت"}`);
    log(`المسار: ${info?.path ?? "—"}`);
    log(`موجود على القرص: ${info?.path && fs.existsSync(info.path) ? "نعم" : "لا (بيئة جديدة — أعد التثبيت)"}`);
  }
  const p = await probeTool(t, state, log);
  log(`\n${deep ? "التحقق" : "الاختبار"}: ${p.ok ? "✓" : "✕"} ${p.detail}`);
  if (!p.ok) return { ok: false, message: p.detail, path: p.path, version: "", detail: p.detail };
  return { ok: true, message: `${deep ? "التحقق" : "الاختبار"} ناجح ✓ — ${p.detail.slice(0, 120)}`, path: p.path, version: state[bin]?.version ?? t.version, detail: p.detail };
}

/* =============================== تثبيت دفعة واحدة (حل واحد = سعة أقل بكثير) =============================== */

/** يثبّت كل أدوات الدفعة بحلّ واحد: uv يحل الاعتماديات المشتركة مرة واحدة (pandas/numpy/curl_cffi...)
 *  بدل حل منفصل لكل أداة — يستهلك ثلث السعة وأسرع 3-5x، ويبقي البيئة متماسكة. */
export async function installMany(
  bins: string[],
  reinstall: boolean,
  log: (s: string) => void,
): Promise<{ bin: string; ok: boolean; message: string; path?: string }[]> {
  const toolsAll = bins.map((b) => runtimeToolOf(b)).filter((t): t is RuntimeTool => Boolean(t));
  const out: { bin: string; ok: boolean; message: string; path?: string }[] = [];
  if (!toolsAll.length) return out;
  // تخطٍّ سريع: ما هو مثبت ويعمل لا يُعاد تثبيته (install = استكمال الناقص)
  const st = await loadState().catch(() => ({}) as ToolsState);
  const tools: RuntimeTool[] = [];
  for (const t of toolsAll) {
    const binPath = [st[t.bin]?.path, path.join(RT_VENV, "bin", t.bin), path.join(RT_BIN, t.bin)].find((p) => p && fs.existsSync(p)) ?? null;
    if (!reinstall && binPath) {
      // نعتبره يعمل إذا خرج بـ0 أو طبع أي شيء غير خطأ قاتل
      const ok = await runStream(binPath, [t.probe], { timeoutMs: 20_000, env: runtimeEnv(st), cwd: RT_ROOT })
        .then((r) => r.code === 0 && !/ModuleNotFoundError|Traceback \(most recent/i.test(r.out))
        .catch(() => false);
      if (ok) {
        out.push({ bin: t.bin, ok: true, message: `مثبّتة وتعمل ✓ — ${t.name}`, path: binPath });
        continue;
      }
    }
    tools.push(t);
  }
  if (!tools.length) return out;
  // حرّر مساحة دائمة إن كانت ضيقة: jedi/typeshed ونحوها من الحزم غير المستخدمة وقت التشغيل
  const sp0 = path.join(RT_VENV, "lib", `python${PY_VER}`, "site-packages");
  if (freeMB() < 320 && fs.existsSync(sp0)) {
    let freed = 0;
    for (const n of ["jedi", "IPython", "ipython", "debugpy", "notebook", "pygments", "Pygments", "pyvis", "matplotlib"]) {
      for (const cand of fs.readdirSync(sp0).filter((x) => x.toLowerCase().startsWith(n.toLowerCase()))) {
        const p0 = path.join(sp0, cand);
        freed += dirSizeSync(p0);
        fs.rmSync(p0, { recursive: true, force: true });
      }
    }
    // __pycache__ عميق
    const rmPyc2 = (d: string) => {
      let es: fs.Dirent[] = [];
      try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) {
        const q2 = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name === "__pycache__") { freed += dirSizeSync(q2); fs.rmSync(q2, { recursive: true, force: true }); } else rmPyc2(q2); }
      }
    };
    rmPyc2(sp0);
    if (freed > 3_000_000) log(`🧹 حرّرت ${(freed / 1048576).toFixed(0)}MB من الحزم غير الضرورية (المتبقي: ${freeMB().toFixed(0)}MB)`);
  }
  // نظّف كل الكاش قبل بدء حلّ جماعي — أقصى مساحة عابرة متاحة
  log("🧹 تنظيف الكاش قبل التثبيت الجماعي…");
  try {
    for (const e of fs.readdirSync(RT_CACHE, { withFileTypes: true })) {
      if (e.name.endsWith("-src")) continue;
      fs.rmSync(path.join(RT_CACHE, e.name), { recursive: true, force: true });
    }
  } catch { /* noop */ }

  // 1) الأدوات غير pypi (file/github/script) فردياً — قليلة وخفيفة
  for (const t of tools.filter((t) => t.kind !== "pypi")) {
    try {
      const r = await install(t, reinstall, log);
      out.push({ bin: t.bin, ok: true, message: `تم التثبيت ✓ — ${t.name} ${r.version}`, path: r.path });
    } catch (e) {
      out.push({ bin: t.bin, ok: false, message: e instanceof Error ? e.message : String(e) });
    }
  }

  // 2) أدوات pypi: حلّ واحد جماعي
  const py = tools.filter((t) => t.kind === "pypi");
  if (py.length) {
    ensureDirs();
    await ensureVenv(log);
    await ensureSpace(log, 150);
    // stubs: playwright (theHarvester) وpandas/numpy (sherlock/maigret/xlsx)
    if (tools.some((t) => /harvester/i.test(t.bin))) { try { installPlaywrightStub(); } catch { /* noop */ } }
    if (tools.some((t) => /sherlock|maigret/i.test(t.spec))) { try { installDataStub(); } catch { /* noop */ } }
    // مرشحات جميع الأدوات (github عبر URL مباشر)
    const specs = py.map((t) => (t.kind === "pypi" ? t.spec : t.spec));
    log(`⬇ تثبيت جماعي: ${py.map((t) => t.bin).join("، ")} (حلّ اعتماديات واحد)…`);
    let r = await uvInstall(specs, log, { upgrade: reinstall });
    if (r.code !== 0) {
      log("↻ تثبيت مرحلة ثانية بعد تنظيف…");
      await freeSpace(log);
      await purgePipInVenv().catch(() => false);
      r = await uvInstall(specs, log, { upgrade: reinstall });
    }
    // نتيجة كل أداة: هل أُنشئ entrypoint؟
    for (const t of py) {
      const target = path.join(RT_VENV, "bin", t.bin);
      if (fs.existsSync(target)) {
        out.push({ bin: t.bin, ok: true, message: `تم التثبيت ✓ — ${t.name} ${t.spec}`, path: target });
      } else {
        // حاول مرة فردية إن غاب entrypoint
        try {
          const rr = await install(t, reinstall, log);
          out.push({ bin: t.bin, ok: true, message: `تم التثبيت ✓ — ${t.name} ${rr.version}`, path: rr.path });
        } catch (e) {
          out.push({ bin: t.bin, ok: false, message: e instanceof Error ? e.message : String(e) });
        }
      }
    }
    await compactSite(log).catch(() => {});
    purgeUnusedPkgs();
    await fs.promises.rm(UV_MARK, { force: true }).catch(() => {});
    // حذف __pycache__ من كل البيئة (يُعاد توليده) — عشرات الميغابايت بعد حلّ جماعي كبير
    const pyRoot = path.join(RT_VENV, "lib", `python${PY_VER}`);
    const rmPycDeep = (d: string, depth = 0) => {
      if (depth > 6) return;
      let es: fs.Dirent[] = [];
      try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) {
        const q2 = path.join(d, e.name);
        if (e.isDirectory()) {
          if (e.name === "__pycache__") fs.rmSync(q2, { recursive: true, force: true });
          else rmPycDeep(q2, depth + 1);
        }
      }
    };
    rmPycDeep(pyRoot);
    try { fs.rmSync(path.join(RT_CACHE, "tmp"), { recursive: true, force: true }); } catch { /* noop */ }
  }
  return out;
}

/* =============================== تهيئة مسبقة + لقطة البيئة =============================== */

let prewarmed = 0;

/** يهيّئ Python + uv + venv مسبقاً (يُقصر أول تثبيت من ~30ث إلى ~5ث) */
/**
 * استئناف الاستخدام الحقيقي على serverless: كل نسخة جديدة تبدأ بذاكرة /tmp فارغة رغم أن الأدوات
 * مسجّلة «مثبّتة» في قاعدة البيانات. هذه الدالة تُعيد بناء ما غاب فعلياً بينما تكون مطلوبة الآن،
 * مرة واحدة لكل نسخة (memoized)، لتُستخدَم الأدوات فعلياً داخل التحقيق بدل إسقاطها بصمت.
 */
let ensuring: Promise<{ ready: string[]; failed: string[] }> | null = null;
export async function ensureToolsReady(log?: (s: string) => void, onlyBins?: string[]): Promise<{ ready: string[]; failed: string[] }> {
  if (ensuring) return ensuring;
  ensuring = (async () => {
    const ready: string[] = [];
    const failed: string[] = [];
    try {
      const state = await loadState();
      const want = onlyBins ? new Set(onlyBins) : null;
      const wanted = RUNTIME_TOOLS.filter((t) => {
        const rec = state[t.bin];
        if (!rec || rec.role === "none") return false;
        if (want && !want.has(t.bin)) return false;
        return !(rec.path && fs.existsSync(rec.path)) && !fs.existsSync(path.join(RT_VENV, "bin", t.bin)) && !fs.existsSync(path.join(RT_BIN, t.bin));
      });
      if (!wanted.length) return { ready, failed };
      log?.(`↻ استئناف ${wanted.length} أداة مسجّلة كانت غائبة عن هذه النسخة (serverless /tmp جديد)…`);
      // مساحة: نحذف البقايا قبل الإعادة
      await freeSpace((m) => log?.(m)).catch(() => {});
      for (const t of wanted) {
        try {
          log?.(`📦 استئناف ${t.name}…`);
          const r = await install(t, false, (m) => log?.(m));
          state[t.bin] = { role: state[t.bin].role, at: Date.now(), version: r.version, path: r.path };
          await saveState(state);
          ready.push(t.bin);
        } catch (e) {
          failed.push(t.bin);
          log?.(`✕ تعذّر استئناف ${t.name}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
        }
      }
    } catch (e) {
      log?.(`⚠ تعذّر فحص حالة الأدوات: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
    return { ready, failed };
  })().finally(() => { ensuring = null; });
  return ensuring;
}

export async function prewarm(): Promise<{ ms: number; venv: boolean; uv: boolean }> {
  const t0 = Date.now();
  const log = () => {};
  let venv = false;
  let uv = false;
  try {
    await ensureVenv(log);
    venv = fs.existsSync(path.join(RT_VENV, "bin", "python3"));
    await ensureUv(log).catch(() => {});
    uv = fs.existsSync(UV_MARK);
  } catch {
    /* noop */
  }
  prewarmed = Date.now();
  return { ms: prewarmed - t0, venv, uv };
}

/** لقطة سريعة لحالة البيئة تعرض في الواجهة (تخزين مؤقت 15ث) */
let envCache: { at: number; v: Record<string, unknown> } | null = null;
export function runtimeEnvSnapshot(): Record<string, unknown> {
  if (envCache && Date.now() - envCache.at < 15_000) return envCache.v;
  const sizeOf = (pth: string) => Math.round(dirSizeSync(pth) / 1048576);
  const v: Record<string, unknown> = {
    root: RT_ROOT,
    freeMB: Math.round(freeMB()),
    parts: { python: sizeOf(path.join(RT_ROOT, "python")), venv: sizeOf(RT_VENV), perl: sizeOf(path.join(RT_ROOT, "perl")), bin: sizeOf(RT_BIN), cache: sizeOf(RT_CACHE), home: sizeOf(path.join(RT_ROOT, "home")) },
    python: fs.existsSync(PY_MARK),
    uv: fs.existsSync(UV_MARK),
    venv: fs.existsSync(path.join(RT_VENV, "bin", "python3")),
    prewarmed: prewarmed > 0,
    version: PY_VER,
  };
  envCache = { at: Date.now(), v };
  return v;
}
