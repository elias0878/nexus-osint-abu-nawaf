"use client";
// إدارة المستخدمين والصلاحيات: الحسابات (إنشاء/تعديل/تعطيل/حذف/كلمات المرور/الجلسات) · مصفوفة الأدوار · سجل التدقيق
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import RoleBar from "@/components/RoleBar";
import { Modal, askConfirm } from "@/components/ui";
import { hardNav, useMe } from "@/lib/client";
import { fmtTs } from "@/lib/format";
import { ACTION_LABELS, GATED_TOOLS, ROLES, ROLE_MAP, type ActionId, type RoleId } from "@/lib/roles";

interface UserDTO {
  id: number;
  email: string;
  name: string;
  role: RoleId;
  roleName: string;
  isOwner: boolean;
  permissions: { grant: ActionId[]; deny: ActionId[] };
  caps: ActionId[];
  decide: ActionId[];
  active: boolean;
  mustChangePassword: boolean;
  locked: boolean;
  lockedUntil: string | null;
  failedLogins: number;
  note: string;
  createdBy: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
}
interface EventDTO {
  id: number;
  userId: number | null;
  email: string;
  event: string;
  label: string;
  detail: string;
  actor: string;
  ip: string;
  ua: string;
  createdAt: string;
}

const ALL_ACTIONS = Object.keys(ACTION_LABELS) as ActionId[];
const ACTION_GROUPS: { title: string; items: ActionId[] }[] = [
  { title: "التحقيقات", items: ["create_investigation", "pause_resume", "add_elements", "rerun", "edit_entity", "edit_settings", "retry_transient_errors", "retry_final_errors"] },
  { title: "التصدير والمراجعة", items: ["export", "pir_review", "approve", "share_access"] },
  { title: "إجراءات حدّية (بوابة موافقة)", items: ["final_stop", "delete_branches", "purge_orphan", "bulk_cleanup", "retention_change"] },
  { title: "النظام والإدارة", items: ["edit_api_keys", "manage_users", "view_audit"] },
];

function genPassword() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const d = "23456789";
  const all = a + d + "!@#$%";
  const rnd = (n: number) => {
    const b = new Uint32Array(1);
    crypto.getRandomValues(b);
    return b[0] % n;
  };
  const chars = [a[rnd(a.length)], a[rnd(a.length)], d[rnd(d.length)], d[rnd(d.length)]];
  while (chars.length < 14) chars.push(all[rnd(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

async function call<T>(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body !== undefined ? JSON.stringify(body) : undefined, cache: "no-store" });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (r.status === 401) hardNav("/login?next=/admin/users");
  return { ok: r.ok, data };
}

function effective(role: RoleId, grant: ActionId[], deny: ActionId[]): Set<ActionId> {
  const s = new Set<ActionId>(ROLE_MAP.get(role)?.capabilities ?? []);
  grant.forEach((g) => s.add(g));
  deny.forEach((d) => s.delete(d));
  return s;
}

/* ------------------------------------------ نافذة إنشاء/تعديل مستخدم ------------------------------------------ */

function UserModal({ initial, onClose, onSaved, myCaps, iAmOwner }: { initial: UserDTO | null; onClose: () => void; onSaved: (msg: string) => void; myCaps: Set<string>; iAmOwner: boolean }) {
  const isNew = !initial;
  const [email, setEmail] = useState(initial?.email ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [role, setRole] = useState<RoleId>(initial?.role ?? "operator");
  const [grant, setGrant] = useState<ActionId[]>(initial?.permissions.grant ?? []);
  const [deny, setDeny] = useState<ActionId[]>(initial?.permissions.deny ?? []);
  const [password, setPassword] = useState(isNew ? genPassword() : "");
  const [showPw, setShowPw] = useState(isNew);
  const [mustChange, setMustChange] = useState(true);
  const [note, setNote] = useState(initial?.note ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const roleCaps = new Set(ROLE_MAP.get(role)?.capabilities ?? []);
  const eff = effective(role, grant, deny);

  const setMode = (a: ActionId, m: "inherit" | "grant" | "deny") => {
    setGrant((g) => (m === "grant" ? [...new Set([...g, a])] : g.filter((x) => x !== a)));
    setDeny((d) => (m === "deny" ? [...new Set([...d, a])] : d.filter((x) => x !== a)));
  };

  const save = async () => {
    setBusy(true);
    setErr("");
    const body: Record<string, unknown> = { name, role, permissions: { grant, deny }, note };
    if (isNew) Object.assign(body, { email, password, mustChangePassword: mustChange });
    const r = isNew ? await call<UserDTO>("/api/admin/users", "POST", body) : await call<UserDTO>(`/api/admin/users/${initial!.id}`, "PATCH", body);
    setBusy(false);
    if (!r.ok) return setErr(r.data.error ?? "فشل الحفظ");
    onSaved(isNew ? `✓ أُنشئ الحساب ${email}${showPw ? ` — كلمة المرور المؤقتة: ${password}` : ""}` : `✓ حُفظت تعديلات ${initial!.email}`);
  };

  return (
    <Modal wide onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black text-slate-100">{isNew ? "➕ إنشاء مستخدم" : `✏ تعديل ${initial!.email}`}</h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-200">✕</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-slate-400">
            البريد الإلكتروني (اسم الدخول)
            <input value={email} disabled={!isNew} onChange={(e) => setEmail(e.target.value)} dir="ltr" type="email" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100 disabled:opacity-60" />
          </label>
          <label className="text-xs text-slate-400">
            الاسم المعروض
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100" />
          </label>
          {isNew && (
            <div className="text-xs text-slate-400 sm:col-span-2">
              كلمة المرور المؤقتة
              <div className="mt-1 flex gap-1">
                <input value={password} onChange={(e) => setPassword(e.target.value)} type={showPw ? "text" : "password"} dir="ltr" className="mono flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100" />
                <button type="button" onClick={() => setShowPw((v) => !v)} className="rounded-lg border border-slate-700 px-2 hover:border-cyan-500">{showPw ? "إخفاء" : "إظهار"}</button>
                <button type="button" onClick={() => { setPassword(genPassword()); setShowPw(true); }} className="rounded-lg border border-slate-700 px-2 hover:border-cyan-500">🎲 توليد</button>
                <button type="button" onClick={() => void navigator.clipboard.writeText(password)} className="rounded-lg border border-slate-700 px-2 hover:border-cyan-500">نسخ</button>
              </div>
              <label className="mt-1 flex items-center gap-2">
                <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} className="accent-cyan-500" /> إلزام المستخدم بتغييرها عند أول دخول
              </label>
            </div>
          )}
        </div>

        {initial?.isOwner ? (
          <div className="rounded-lg border border-amber-700/40 bg-amber-500/10 p-2 text-xs text-amber-200">👑 حساب المالك يملك كل الصلاحيات دائماً ولا يمكن تقييده.</div>
        ) : (
          <>
            <div>
              <div className="mb-1 text-xs text-slate-400">الدور الأساسي</div>
              <div className="grid gap-1 sm:grid-cols-5">
                {ROLES.map((r) => {
                  const blocked = !iAmOwner && r.capabilities.some((c) => !myCaps.has(c));
                  return (
                    <button key={r.id} type="button" disabled={blocked} onClick={() => setRole(r.id)} title={blocked ? "لا يمكنك منح دور يتجاوز صلاحياتك" : `${r.scope} · ${r.capabilities.length} صلاحية`} className={`rounded-lg border p-2 text-right text-[11px] disabled:cursor-not-allowed disabled:opacity-40 ${role === r.id ? "border-violet-500 bg-violet-500/15 text-violet-100" : "border-slate-700 hover:border-slate-500"}`}>
                      <div className="font-bold">{r.name}</div>
                      <div className="text-[10px] text-slate-400">{r.scope}</div>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                <span>الصلاحيات التفصيلية — «من الدور» أو منح إضافي أو سحب</span>
                <span className="text-violet-300">الفعلية: {eff.size} / {ALL_ACTIONS.length}</span>
              </div>
              <div className="space-y-2">
                {ACTION_GROUPS.map((g) => (
                  <div key={g.title} className="rounded-lg border border-slate-800">
                    <div className="border-b border-slate-800 bg-slate-900/60 px-2 py-1 text-[11px] font-bold text-slate-300">{g.title}</div>
                    {g.items.map((a) => {
                      const mode = grant.includes(a) ? "grant" : deny.includes(a) ? "deny" : "inherit";
                      const canGive = iAmOwner || myCaps.has(a);
                      return (
                        <div key={a} className="flex flex-wrap items-center gap-2 border-b border-slate-900 px-2 py-1 text-[11px] last:border-0">
                          <span className={`w-4 text-center ${eff.has(a) ? "text-emerald-400" : "text-slate-600"}`}>{eff.has(a) ? "✓" : "✕"}</span>
                          <span className="min-w-0 flex-1">
                            {ACTION_LABELS[a]}
                            {GATED_TOOLS.includes(a) && <span className="mr-1 text-[10px] text-amber-400">(حدّي)</span>}
                          </span>
                          <span className="text-[10px] text-slate-500">الدور: {roleCaps.has(a) ? "✓" : "—"}</span>
                          <div className="flex overflow-hidden rounded-md border border-slate-700">
                            {(["inherit", "grant", "deny"] as const).map((m) => (
                              <button key={m} type="button" disabled={m === "grant" && !canGive} onClick={() => setMode(a, m)} className={`px-2 py-0.5 text-[10px] disabled:opacity-30 ${mode === m ? (m === "grant" ? "bg-emerald-600 text-white" : m === "deny" ? "bg-rose-600 text-white" : "bg-slate-600 text-white") : "text-slate-400 hover:bg-slate-800"}`}>
                                {m === "inherit" ? "من الدور" : m === "grant" ? "منح" : "سحب"}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-slate-500">منح إجراء حدّي صراحةً يعطي صلاحية القرار المباشر فيه دون طابور الموافقات.</p>
            </div>
          </>
        )}
        <label className="block text-xs text-slate-400">
          ملاحظة إدارية
          <input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100" />
        </label>
        {err && <div className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{err}</div>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs hover:border-slate-500">إلغاء</button>
          <button disabled={busy} onClick={() => void save()} className="rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-60">{busy ? "…" : isNew ? "إنشاء الحساب" : "حفظ"}</button>
        </div>
      </div>
    </Modal>
  );
}

function PasswordModal({ user, onClose, onSaved }: { user: UserDTO; onClose: () => void; onSaved: (m: string) => void }) {
  const [pw, setPw] = useState(genPassword());
  const [must, setMust] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await call(`/api/admin/users/${user.id}`, "PATCH", { password: pw, mustChangePassword: must });
    setBusy(false);
    if (!r.ok) return setErr(r.data.error ?? "فشل");
    onSaved(`✓ أُعيد تعيين كلمة مرور ${user.email}: ${pw} — وأُنهيت جلساته`);
  };
  return (
    <Modal onClose={onClose}>
      <div className="space-y-3 text-sm">
        <h3 className="font-black text-slate-100">🔑 إعادة تعيين كلمة مرور {user.email}</h3>
        <div className="flex gap-1">
          <input value={pw} onChange={(e) => setPw(e.target.value)} dir="ltr" className="mono flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5" />
          <button onClick={() => setPw(genPassword())} className="rounded-lg border border-slate-700 px-2 text-xs hover:border-cyan-500">🎲 توليد</button>
          <button onClick={() => void navigator.clipboard.writeText(pw)} className="rounded-lg border border-slate-700 px-2 text-xs hover:border-cyan-500">نسخ</button>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-400">
          <input type="checkbox" checked={must} onChange={(e) => setMust(e.target.checked)} className="accent-cyan-500" /> إلزامه بتغييرها عند الدخول التالي
        </label>
        {err && <div className="text-xs text-rose-300">{err}</div>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">إلغاء</button>
          <button disabled={busy} onClick={() => void save()} className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-500">تعيين</button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------ الصفحة ------------------------------------------ */

export default function UsersAdminPage() {
  const me = useMe();
  const [tab, setTab] = useState<"users" | "roles" | "audit">("users");
  const [list, setList] = useState<UserDTO[]>([]);
  const [events, setEvents] = useState<EventDTO[]>([]);
  const [evFilter, setEvFilter] = useState({ event: "", email: "" });
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [edit, setEdit] = useState<UserDTO | "new" | null>(null);
  const [pwFor, setPwFor] = useState<UserDTO | null>(null);
  const myCaps = useMemo(() => new Set<string>(me?.caps ?? []), [me]);
  const allowed = myCaps.has("manage_users");

  const loadUsers = useCallback(async () => {
    const r = await call<UserDTO[]>("/api/admin/users", "GET");
    setLoaded(true);
    if (r.ok && Array.isArray(r.data)) setList(r.data);
    else if (!r.ok) setMsg({ ok: false, t: r.data.error ?? "تعذّر التحميل" });
  }, []);
  const loadEvents = useCallback(async () => {
    const p = new URLSearchParams({ limit: "300", ...(evFilter.event ? { event: evFilter.event } : {}), ...(evFilter.email ? { email: evFilter.email } : {}) });
    const r = await call<{ events: EventDTO[]; labels: Record<string, string> }>(`/api/admin/audit?${p}`, "GET");
    if (r.ok) {
      setEvents(r.data.events);
      setLabels(r.data.labels);
    }
  }, [evFilter]);

  useEffect(() => {
    // التحميل عند فتح الصفحة مباشرة (الخادم يفرض الصلاحية) + إعادة عند اكتمال هوية المستخدم
    const t = setTimeout(() => void loadUsers(), 0);
    return () => clearTimeout(t);
  }, [allowed, loadUsers]);
  useEffect(() => {
    if (!allowed || tab !== "audit") return;
    const t = setTimeout(() => void loadEvents(), 0);
    return () => clearTimeout(t);
  }, [allowed, tab, loadEvents]);

  const act = async (u: UserDTO, body: Record<string, unknown>, okMsg: string) => {
    const r = await call(`/api/admin/users/${u.id}`, "PATCH", body);
    setMsg(r.ok ? { ok: true, t: okMsg } : { ok: false, t: r.data.error ?? "فشل" });
    void loadUsers();
  };
  const del = async (u: UserDTO) => {
    if (!(await askConfirm(`حذف الحساب ${u.email} نهائياً؟ لن يتمكن من الدخول، ويبقى أثره في سجل التدقيق.`, { title: "حذف مستخدم", danger: true, confirmLabel: "حذف نهائي" }))) return;
    const r = await call(`/api/admin/users/${u.id}`, "DELETE");
    setMsg(r.ok ? { ok: true, t: `✓ حُذف ${u.email}` } : { ok: false, t: r.data.error ?? "فشل" });
    void loadUsers();
  };

  const filtered = list.filter((u) => !q || `${u.email} ${u.name} ${u.roleName}`.toLowerCase().includes(q.toLowerCase()));
  const stats = {
    total: list.length,
    active: list.filter((u) => u.active).length,
    disabled: list.filter((u) => !u.active).length,
    locked: list.filter((u) => u.locked).length,
    admins: list.filter((u) => u.isOwner || u.caps.includes("manage_users")).length,
  };

  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-lg font-black text-cyan-300">NEXUS</Link>
          <h1 className="text-lg font-black text-slate-100">👥 إدارة المستخدمين والصلاحيات</h1>
        </div>
        <RoleBar />
      </header>

      {me && !allowed ? (
        <div className="rounded-xl border border-rose-700/50 bg-rose-500/10 p-4 text-sm text-rose-200">ليست لديك صلاحية «إدارة المستخدمين». تواصل مع المالك.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ["الحسابات", stats.total, "text-slate-100"],
              ["نشطة", stats.active, "text-emerald-300"],
              ["معطّلة", stats.disabled, "text-rose-300"],
              ["مقفلة مؤقتاً", stats.locked, "text-amber-300"],
              ["مديرون", stats.admins, "text-violet-300"],
            ].map(([l, v, c]) => (
              <div key={l as string} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                <div className="text-[11px] text-slate-500">{l}</div>
                <div className={`mono text-2xl font-black ${c}`}>{v}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["users", "👥 المستخدمون"],
                ["roles", "🛡 الأدوار والصلاحيات"],
                ["audit", "📜 سجل الدخول والتدقيق"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`rounded-lg border px-3 py-1.5 text-xs ${tab === k ? "border-cyan-500 bg-cyan-500/10 text-cyan-200" : "border-slate-700 text-slate-300 hover:border-slate-500"}`}>
                {l}
              </button>
            ))}
            {tab === "users" && (
              <>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم/البريد/الدور" className="mr-auto w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs" />
                <button onClick={() => setEdit("new")} className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-500">➕ مستخدم جديد</button>
              </>
            )}
          </div>

          {msg && (
            <div className={`flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-xs ${msg.ok ? "bg-emerald-500/10 text-emerald-200" : "bg-rose-500/10 text-rose-300"}`}>
              <span className="mono break-all" dir="auto">{msg.t}</span>
              <button onClick={() => setMsg(null)}>✕</button>
            </div>
          )}

          {tab === "users" && (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full min-w-[980px] text-xs">
                <thead className="bg-slate-900/80 text-slate-400">
                  <tr>
                    <th className="p-2 text-right">المستخدم</th>
                    <th className="p-2 text-right">الدور</th>
                    <th className="p-2 text-right">الصلاحيات</th>
                    <th className="p-2 text-right">الحالة</th>
                    <th className="p-2 text-right">آخر دخول</th>
                    <th className="p-2 text-right">أُنشئ</th>
                    <th className="p-2 text-right">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((u) => {
                    const self = u.id === me?.id;
                    const locked = u.isOwner && !me?.isOwner;
                    return (
                      <tr key={u.id} className="border-t border-slate-800/80 align-top hover:bg-slate-900/40">
                        <td className="p-2">
                          <div className="font-bold text-slate-100">
                            {u.isOwner && "👑 "}
                            {u.name || "—"} {self && <span className="text-[10px] text-cyan-400">(أنت)</span>}
                          </div>
                          <div className="mono text-[11px] text-slate-400" dir="ltr">{u.email}</div>
                          {u.note && <div className="text-[10px] text-slate-500">{u.note}</div>}
                        </td>
                        <td className="p-2 text-violet-300">{u.roleName}</td>
                        <td className="p-2">
                          <div className="mono text-slate-200">{u.caps.length}/{ALL_ACTIONS.length}</div>
                          {u.permissions.grant.length > 0 && <div className="text-[10px] text-emerald-400">+{u.permissions.grant.length} منح</div>}
                          {u.permissions.deny.length > 0 && <div className="text-[10px] text-rose-400">−{u.permissions.deny.length} سحب</div>}
                        </td>
                        <td className="p-2">
                          <div className="flex flex-wrap gap-1">
                            {u.active ? <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">نشط</span> : <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-rose-300">معطّل</span>}
                            {u.locked && <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">مقفل</span>}
                            {u.mustChangePassword && <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-sky-300">يلزم تغيير كلمة المرور</span>}
                          </div>
                        </td>
                        <td className="p-2 text-slate-400">
                          {u.lastLoginAt ? fmtTs(u.lastLoginAt) : "لم يدخل بعد"}
                          {u.lastLoginIp && <div className="mono text-[10px] text-slate-500" dir="ltr">{u.lastLoginIp}</div>}
                        </td>
                        <td className="p-2 text-slate-500">
                          {fmtTs(u.createdAt)}
                          {u.createdBy && <div className="text-[10px]" dir="ltr">{u.createdBy}</div>}
                        </td>
                        <td className="p-2">
                          {locked ? (
                            <span className="text-[10px] text-slate-500">محمي</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              <button onClick={() => setEdit(u)} className="rounded border border-slate-700 px-1.5 py-0.5 hover:border-cyan-500">✏ تعديل</button>
                              <button onClick={() => setPwFor(u)} className="rounded border border-slate-700 px-1.5 py-0.5 hover:border-amber-500">🔑 كلمة المرور</button>
                              {!self && !u.isOwner && (
                                <button onClick={() => void act(u, { active: !u.active }, u.active ? `✓ عُطّل ${u.email} وأُنهيت جلساته` : `✓ فُعّل ${u.email}`)} className={`rounded border px-1.5 py-0.5 ${u.active ? "border-rose-800 text-rose-300 hover:border-rose-500" : "border-emerald-800 text-emerald-300 hover:border-emerald-500"}`}>
                                  {u.active ? "⏸ تعطيل" : "▶ تفعيل"}
                                </button>
                              )}
                              {!self && <button onClick={() => void act(u, { revokeSessions: true }, `✓ أُنهيت كل جلسات ${u.email}`)} className="rounded border border-slate-700 px-1.5 py-0.5 hover:border-violet-500">⎋ إنهاء الجلسات</button>}
                              {u.locked && <button onClick={() => void act(u, { unlock: true }, `✓ فُكّ قفل ${u.email}`)} className="rounded border border-amber-700 px-1.5 py-0.5 text-amber-300">🔓 فك القفل</button>}
                              {!self && !u.isOwner && <button onClick={() => void del(u)} className="rounded border border-rose-900 px-1.5 py-0.5 text-rose-400 hover:border-rose-500">🗑 حذف</button>}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!filtered.length && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">{loaded ? "لا مستخدمين" : "جارٍ التحميل…"}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === "roles" && (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full min-w-[900px] text-xs">
                <thead className="bg-slate-900/80 text-slate-400">
                  <tr>
                    <th className="p-2 text-right">الصلاحية</th>
                    {ROLES.map((r) => (
                      <th key={r.id} className="p-2 text-center" title={`${r.scope} · SLA: ${r.sla}`}>
                        {r.name}
                        <div className="text-[10px] font-normal text-slate-500">{r.scope}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ACTION_GROUPS.map((g) => (
                    <Fragment key={g.title}>
                      <tr className="bg-slate-900/40">
                        <td colSpan={ROLES.length + 1} className="p-1.5 text-[11px] font-bold text-cyan-300">{g.title}</td>
                      </tr>
                      {g.items.map((a) => (
                        <tr key={a} className="border-t border-slate-800/70">
                          <td className="p-1.5">
                            {ACTION_LABELS[a]}
                            {GATED_TOOLS.includes(a) && <span className="mr-1 text-[10px] text-amber-400">(حدّي)</span>}
                          </td>
                          {ROLES.map((r) => {
                            const has = r.capabilities.includes(a);
                            const dec = !GATED_TOOLS.includes(a) || r.decision_authority[a] === true;
                            return (
                              <td key={r.id} className="p-1.5 text-center">
                                {has ? <span className={dec ? "text-emerald-400" : "text-amber-300"}>{dec ? "✓" : "✓ بموافقة"}</span> : GATED_TOOLS.includes(a) ? <span className="text-amber-500/70">طلب موافقة</span> : <span className="text-slate-700">—</span>}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                  <tr className="border-t border-slate-700 bg-slate-900/40">
                    <td className="p-1.5 text-slate-400">الحد الأقصى للتحقيقات المتزامنة</td>
                    {ROLES.map((r) => (
                      <td key={r.id} className="mono p-1.5 text-center">{r.max_concurrent_investigations || "—"}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
              <p className="p-2 text-[11px] text-slate-500">👑 المالك يملك كل الصلاحيات دائماً. يمكن تخصيص أي مستخدم فوق دوره بمنح أو سحب صلاحيات فردية من «تعديل». لا يستطيع أي مدير منح صلاحية لا يملكها.</p>
            </div>
          )}

          {tab === "audit" && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2 text-xs">
                <select value={evFilter.event} onChange={(e) => setEvFilter((f) => ({ ...f, event: e.target.value }))} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5">
                  <option value="">كل الأحداث</option>
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
                <input value={evFilter.email} onChange={(e) => setEvFilter((f) => ({ ...f, email: e.target.value }))} placeholder="تصفية بالبريد" dir="ltr" className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5" />
                <button onClick={() => void loadEvents()} className="rounded-lg border border-slate-700 px-3 py-1.5 hover:border-cyan-500">↻ تحديث</button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[900px] text-xs">
                  <thead className="bg-slate-900/80 text-slate-400">
                    <tr>
                      <th className="p-2 text-right">الوقت</th>
                      <th className="p-2 text-right">الحدث</th>
                      <th className="p-2 text-right">الحساب</th>
                      <th className="p-2 text-right">بواسطة</th>
                      <th className="p-2 text-right">التفاصيل</th>
                      <th className="p-2 text-right">IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e) => (
                      <tr key={e.id} className="border-t border-slate-800/70">
                        <td className="whitespace-nowrap p-1.5 text-slate-400">{fmtTs(e.createdAt)}</td>
                        <td className={`p-1.5 ${/failed|locked|blocked|deleted|disabled/.test(e.event) ? "text-rose-300" : e.event === "login_ok" ? "text-emerald-300" : "text-slate-200"}`}>{e.label}</td>
                        <td className="mono p-1.5" dir="ltr">{e.email || "—"}</td>
                        <td className="mono p-1.5 text-slate-400" dir="ltr">{e.actor || "—"}</td>
                        <td className="p-1.5 text-slate-300">{e.detail}</td>
                        <td className="mono p-1.5 text-slate-500" dir="ltr" title={e.ua}>{e.ip || "—"}</td>
                      </tr>
                    ))}
                    {!events.length && (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-slate-500">لا أحداث</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {edit && (
        <UserModal
          initial={edit === "new" ? null : edit}
          myCaps={myCaps}
          iAmOwner={Boolean(me?.isOwner)}
          onClose={() => setEdit(null)}
          onSaved={(m) => {
            setEdit(null);
            setMsg({ ok: true, t: m });
            void loadUsers();
          }}
        />
      )}
      {pwFor && (
        <PasswordModal
          user={pwFor}
          onClose={() => setPwFor(null)}
          onSaved={(m) => {
            setPwFor(null);
            setMsg({ ok: true, t: m });
            void loadUsers();
          }}
        />
      )}
    </main>
  );
}
