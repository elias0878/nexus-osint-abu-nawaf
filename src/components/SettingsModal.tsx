"use client";

import { useEffect, useState } from "react";
import { api, useCan } from "@/lib/client";
import { fmtTs } from "@/lib/format";
import { SETTING_KEYS, type ModuleInfo } from "@/lib/types";
import { Help, Modal, askConfirm } from "./ui";

interface KeyRow {
  set: boolean;
  preview: string;
  status: "unset" | "ok" | "invalid" | "expired" | "untested";
  message: string;
  lastTestedAt: string | null;
  lastUsedAt: string | null;
  uses: number;
  periodUses: number;
  quota: number;
  period: string;
  quotaPct: number;
  warn80: boolean;
  expiresAt: string | null;
}
interface RemoteEngine {
  id: string;
  name: string;
  command: string;
  args: string[];
  enabled: boolean;
  connected: boolean;
  error: string;
  toolCount: number;
  keyless: string[];
  autoTools?: string[];
  tools: { name: string; description: string }[];
}
interface LocalTool {
  bin: string;
  name: string;
  catalog: number[];
  accepts: string[];
  install: string;
  installed: boolean;
  path: string | null;
}
interface SettingsData {
  keys: Record<string, KeyRow>;
  engines: { id: string; name: string; active: boolean }[];
  remote: RemoteEngine[];
  local: LocalTool[];
  modules: ModuleInfo[];
}

const STATUS_UI: Record<KeyRow["status"], { t: string; c: string }> = {
  unset: { t: "غير مضبوط", c: "text-slate-500 ring-slate-700" },
  untested: { t: "مضبوط — لم يُختبر", c: "text-sky-300 ring-sky-700/50" },
  ok: { t: "● متصل", c: "text-emerald-300 ring-emerald-600/50" },
  invalid: { t: "✕ غير صحيح", c: "text-rose-300 ring-rose-600/50" },
  expired: { t: "⌛ منتهٍ", c: "text-amber-300 ring-amber-600/50" },
};
const PERIOD_AR: Record<string, string> = { hour: "ساعة", day: "يوم", month: "شهر" };

export default function SettingsModal({ onClose }: { onClose: () => void }) {

  const [data, setData] = useState<SettingsData | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string>("");
  const [connecting, setConnecting] = useState(false);
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState<"keys" | "remote" | "local" | "modules">("keys");
  const [probe, setProbe] = useState<{ engine: string; tool: string; args: string; out: string }>({ engine: "", tool: "", args: "{}", out: "" });
  const canEdit = useCan("edit_api_keys");

  const load = async () => {
    const r = await api<SettingsData>("/api/settings");
    if (r.ok) setData(r.data);
    else setMsg("تعذّر تحميل الإعدادات");
  };
  useEffect(() => {
    const t0 = setTimeout(load, 0);
    return () => clearTimeout(t0);
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const r = await api("/api/settings", { body: edit });
      if (r.pendingApproval) setMsg(`⏳ ${String((r.data as { message?: string }).message ?? "أُرسل للموافقة")}`);
      else if (!r.ok) throw new Error(String((r.data as { error?: string }).error ?? "فشل الحفظ"));
      else setMsg("✓ تم الحفظ — اختبر المفاتيح الجديدة");
      setEdit({});
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "فشل");
    } finally {
      setSaving(false);
    }
  };

  const test = async (key: string) => {
    setTesting(key);
    const r = await api<{ ok: boolean; message: string }>("/api/settings/test", { body: { key } });
    setTesting("");
    setMsg(`${key}: ${r.data?.ok ? "✓" : "✕"} ${r.data?.message ?? ""}`);
    await load();
  };

  const connectAll = async () => {
    setConnecting(true);
    const r = await api<{ engines: RemoteEngine[] }>("/api/engines?connect=1");
    setConnecting(false);
    if (r.ok && data) setData({ ...data, remote: r.data.engines });
  };
  const saveEngines = async (list: RemoteEngine[] | null, reset = false) => {
    const body = reset ? { reset: true } : { engines: list!.map(({ id, name, command, args, enabled, autoTools }) => ({ id, name, command, args, enabled, autoTools })) };
    const r = await api<{ engines: RemoteEngine[]; message?: string }>("/api/engines", { body });
    if (r.pendingApproval) setMsg(`⏳ ${r.data.message ?? "أُرسل للموافقة"}`);
    else if (r.ok && data) setData({ ...data, remote: r.data.engines });
  };
  const runProbe = async () => {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(probe.args || "{}");
    } catch {
      return setProbe((p) => ({ ...p, out: "JSON غير صالح للوسائط" }));
    }
    setProbe((p) => ({ ...p, out: "…" }));
    const r = await api<{ ok?: boolean; json?: unknown; text?: string; error?: string }>("/api/engines", { body: { call: { engine: probe.engine, tool: probe.tool, args } } });
    setProbe((p) => ({ ...p, out: r.data.error ?? (r.data.json ? JSON.stringify(r.data.json, null, 2) : r.data.text ?? "") }));
  };

  const warnKeys = data ? Object.entries(data.keys).filter(([, v]) => v.warn80 || v.status === "expired" || v.status === "invalid") : [];

  return (
    <Modal onClose={onClose} wide>
      <div className="mb-3 flex items-center justify-between">
        <div className="text-base font-bold text-cyan-300">🔑 المفاتيح والمحركات والأدوات</div>
        <button onClick={onClose} className="rounded border border-slate-700 px-2 py-1 text-xs hover:border-rose-400">
          إغلاق ✕
        </button>
      </div>
      <div className="mb-3 flex flex-wrap gap-1 text-xs">
        {(
          [
            ["keys", `🔑 مفاتيح API (${SETTING_KEYS.length})`],
            ["remote", `🛰 المحركات البعيدة MCP (${data?.remote.length ?? 0})`],
            ["local", `🧰 الأدوات المحلية (${data?.local.filter((t) => t.installed).length ?? 0}/${data?.local.length ?? 0})`],
            ["modules", `🧩 الوحدات (${data?.modules.length ?? 0})`],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 ${tab === k ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-600/50" : "text-slate-400 ring-1 ring-slate-800 hover:text-slate-200"}`}>
            {l}
          </button>
        ))}
      </div>
      {msg && <div className="mb-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs text-slate-300">{msg}</div>}

      {tab === "keys" && (
        <>
          <p className="mb-2 text-[11px] leading-relaxed text-slate-400">
            المفاتيح اختيارية: المنصة تعمل بلا أي مفتاح (Bing وDuckDuckGo و{data?.modules.length ?? "52"} وحدة بلا API). لكل مفتاح: الحالة، اختبار فوري، عدّاد الاستخدام، تاريخ انتهاء، وتنبيه عند 80% من الحصة. تُحفَظ على الخادم ولا تُعرض كاملة مرة أخرى.
            {!canEdit && <b className="text-amber-300"> دورك الحالي لا يملك قرار تعديل المفاتيح — سيُرسل الحفظ إلى طابور الموافقات.</b>}
          </p>
          {warnKeys.length > 0 && (
            <div className="mb-2 rounded-lg border border-amber-600/40 bg-amber-500/5 px-3 py-1.5 text-[11px] text-amber-300">
              ⚠ {warnKeys.map(([k, v]) => `${k}: ${v.warn80 ? `استُهلك ${v.quotaPct}% من الحصة` : STATUS_UI[v.status].t}`).join(" · ")}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-right text-[11px]">
              <thead className="text-slate-500">
                <tr className="border-b border-slate-800">
                  <th className="p-1.5">المفتاح</th>
                  <th className="p-1.5">الحالة</th>
                  <th className="p-1.5">
                    الاستخدام / الحصة <Help text="عدّاد يزيد مع كل طلب فعلي تُجريه الوحدات بالمفتاح؛ يُصفَّر مع بداية كل فترة حصة. التنبيه عند 80%." />
                  </th>
                  <th className="p-1.5">آخر استخدام</th>
                  <th className="p-1.5">آخر اختبار</th>
                  <th className="p-1.5">ينتهي في</th>
                  <th className="p-1.5">قيمة جديدة</th>
                  <th className="p-1.5"></th>
                </tr>
              </thead>
              <tbody>
                {SETTING_KEYS.map((k) => {
                  const st = data?.keys?.[k.key];
                  const ui = STATUS_UI[st?.status ?? "unset"];
                  return (
                    <tr key={k.key} className="border-b border-slate-800/60 align-top">
                      <td className="p-1.5">
                        <div className="font-bold text-slate-200">{k.label}</div>
                        <div className="mono text-[10px] text-slate-600" dir="ltr">
                          {k.key} {st?.preview && `· ${st.preview}`}
                        </div>
                      </td>
                      <td className="p-1.5">
                        <span className={`whitespace-nowrap rounded px-1.5 py-0.5 ring-1 ${ui.c}`}>{ui.t}</span>
                        {st?.message && <div className="mt-0.5 max-w-[180px] text-[10px] text-slate-500">{st.message}</div>}
                      </td>
                      <td className="p-1.5">
                        {k.quota ? (
                          <>
                            <div className={st?.warn80 ? "font-bold text-amber-300" : "text-slate-300"}>
                              {st?.periodUses ?? 0} / {k.quota} في ال{PERIOD_AR[k.period] ?? k.period}
                            </div>
                            <div className="mt-0.5 h-1.5 w-28 overflow-hidden rounded bg-slate-800">
                              <div className={`h-full ${(st?.quotaPct ?? 0) >= 80 ? "bg-amber-400" : "bg-cyan-500"}`} style={{ width: `${Math.min(100, st?.quotaPct ?? 0)}%` }} />
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-500">بلا حصة معروفة</span>
                        )}
                        <div className="text-[10px] text-slate-600">الإجمالي {st?.uses ?? 0}</div>
                      </td>
                      <td className="whitespace-nowrap p-1.5 text-slate-400">{st?.lastUsedAt ? fmtTs(st.lastUsedAt, { seconds: false }) : "—"}</td>
                      <td className="whitespace-nowrap p-1.5 text-slate-400">{st?.lastTestedAt ? fmtTs(st.lastTestedAt, { seconds: false }) : "—"}</td>
                      <td className="p-1.5">
                        <input
                          type="date"
                          value={edit[`${k.key}__expires`] ?? (st?.expiresAt ? String(st.expiresAt).slice(0, 10) : "")}
                          onChange={(e) => setEdit((p) => ({ ...p, [`${k.key}__expires`]: e.target.value }))}
                          className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px]"
                          title="تاريخ انتهاء الاشتراك/الرمز — يُعلَّم «منتهٍ» بعده"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type={k.secret ? "password" : "text"}
                          dir="ltr"
                          autoComplete="off"
                          placeholder={st?.set ? "فارغ = إبقاء" : k.key}
                          value={edit[k.key] ?? ""}
                          onChange={(e) => setEdit((p) => ({ ...p, [k.key]: e.target.value }))}
                          className="mono w-40 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
                        />
                        {st?.set && (
                          <button type="button" onClick={() => setEdit((p) => ({ ...p, [k.key]: " " }))} className="block text-[10px] text-rose-400 hover:underline">
                            حذف المفتاح
                          </button>
                        )}
                      </td>
                      <td className="p-1.5">
                        <button
                          onClick={() => test(k.key)}
                          disabled={!st?.set || testing === k.key}
                          className="whitespace-nowrap rounded border border-slate-700 px-2 py-1 hover:border-cyan-400 disabled:opacity-40"
                        >
                          {testing === k.key ? "…" : "⚡ اختبار"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <b className="text-slate-300">محركات البحث:</b>
            {data?.engines.map((e) => (
              <span key={e.id} className={`rounded-md px-2 py-0.5 ring-1 ${e.active ? "bg-emerald-500/10 text-emerald-300 ring-emerald-600/40" : "bg-slate-800/60 text-slate-500 ring-slate-700"}`}>
                {e.active ? "●" : "○"} {e.name}
              </span>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <button onClick={save} disabled={saving || !Object.keys(edit).length} className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40">
              {saving ? "جارٍ الحفظ…" : canEdit ? "حفظ" : "إرسال للموافقة"}
            </button>
          </div>
        </>
      )}

      {tab === "remote" && (
        <div className="space-y-2 text-xs">
          <p className="text-[11px] leading-relaxed text-slate-400">
            محركات MCP عبر stdio — حالة اتصال حقيقية (لا واجهة ميتة). المحرك الافتراضي <span className="mono">osint-mcp-server</span> مُثبَّت محلياً. «الأدوات التلقائية» هي ما تستدعيه وحدة <span className="mono">mcp_engine</span> آلياً (أدوات بلا مفتاح فقط).
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={connectAll} disabled={connecting} className="rounded-lg border border-cyan-700 px-3 py-1.5 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-40">
              {connecting ? "جارٍ الاتصال…" : "🔌 اتصال وفحص الأدوات"}
            </button>
            <button onClick={async () => (await askConfirm("إعادة المحركات إلى الإعداد الافتراضي؟")) && saveEngines(null, true)} className="rounded-lg border border-slate-700 px-3 py-1.5 hover:border-amber-400">
              ↺ الافتراضي
            </button>
          </div>
          {!data?.remote.length && <div className="py-6 text-center text-slate-500">لا محركات مُعرَّفة — اضغط «الافتراضي».</div>}
          {data?.remote.map((e, i) => (
            <div key={e.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-slate-200">{e.name}</b>
                <span className="mono text-[10px] text-slate-600">{e.id}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] ring-1 ${e.connected ? "text-emerald-300 ring-emerald-600/50" : e.error ? "text-rose-300 ring-rose-600/50" : "text-slate-400 ring-slate-700"}`}>
                  {e.connected ? `● متصل · ${e.toolCount} أداة (${e.keyless.length} بلا مفتاح)` : e.error ? `✕ ${e.error.slice(0, 80)}` : "○ غير متصل بعد"}
                </span>
                <label className="mr-auto flex items-center gap-1 text-[11px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={e.enabled}
                    onChange={(ev) => {
                      const list = data.remote.map((x, j) => (j === i ? { ...x, enabled: ev.target.checked } : x));
                      void saveEngines(list);
                    }}
                    className="accent-cyan-400"
                  />
                  مفعّل
                </label>
              </div>
              <div className="mono mt-1 truncate text-[10px] text-slate-600" dir="ltr">
                {e.command} {e.args.join(" ")}
              </div>
              {e.autoTools?.length ? <div className="mt-1 text-[10px] text-slate-500">تلقائي: {e.autoTools.join(" · ")}</div> : null}
              {e.tools.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-[11px] text-slate-400">الأدوات ({e.tools.length})</summary>
                  <div className="mt-1 grid max-h-60 gap-1 overflow-auto md:grid-cols-2">
                    {e.tools.map((t) => (
                      <button
                        key={t.name}
                        onClick={() => setProbe({ engine: e.id, tool: t.name, args: "{}", out: "" })}
                        className="rounded border border-slate-800 p-1.5 text-right hover:border-cyan-700"
                        title="اختيار للتجربة"
                      >
                        <div className="mono text-[10px] text-cyan-300">
                          {t.name} {e.keyless.includes(t.name) ? "" : "🔑"}
                        </div>
                        <div className="text-[10px] text-slate-500">{t.description}</div>
                      </button>
                    ))}
                  </div>
                </details>
              )}
            </div>
          ))}
          {probe.engine && (
            <div className="rounded-xl border border-cyan-900/50 bg-slate-950 p-3">
              <div className="mb-1 font-bold text-cyan-300">
                🧪 تجربة {probe.engine} › <span className="mono">{probe.tool}</span>
              </div>
              <textarea value={probe.args} onChange={(e) => setProbe((p) => ({ ...p, args: e.target.value }))} rows={2} dir="ltr" className="mono w-full rounded border border-slate-700 bg-slate-900 p-1.5 text-[11px]" />
              <button onClick={runProbe} className="mt-1 rounded bg-cyan-500 px-3 py-1 font-bold text-slate-950">
                تشغيل
              </button>
              {probe.out && <pre className="mono mt-2 max-h-60 overflow-auto rounded bg-slate-900 p-2 text-[10px] text-slate-300" dir="ltr">{probe.out}</pre>}
            </div>
          )}
        </div>
      )}

      {tab === "local" && (
        <div className="space-y-2 text-xs">
          <p className="text-[11px] text-slate-400">
            أدوات CLI من الكتالوج (بلا API) — تُكتشف تلقائياً في <span className="mono">.venv/bin</span> و<span className="mono">~/.local/bin</span> و<span className="mono">~/go/bin</span> و<span className="mono">PATH</span> و<span className="mono">NEXUS_TOOLS_PATH</span>. تستدعيها وحدة <span className="mono">external_tools</span>؛ الأداة غير المثبّتة تُتخطّى بشفافية.
          </p>
          <table className="w-full text-right text-[11px]">
            <thead className="text-slate-500">
              <tr className="border-b border-slate-800">
                <th className="p-1.5">الأداة</th>
                <th className="p-1.5">الكتالوج #</th>
                <th className="p-1.5">تقبل</th>
                <th className="p-1.5">الحالة</th>
                <th className="p-1.5">التثبيت</th>
              </tr>
            </thead>
            <tbody>
              {data?.local.map((t) => (
                <tr key={t.bin} className="border-b border-slate-800/60">
                  <td className="p-1.5 font-bold text-slate-200">{t.name}</td>
                  <td className="mono p-1.5 text-slate-500">{t.catalog.join(", ")}</td>
                  <td className="p-1.5 text-slate-400">{t.accepts.join(" · ")}</td>
                  <td className="p-1.5">
                    {t.installed ? (
                      <span className="text-emerald-300" title={t.path ?? ""}>
                        ● مثبّتة
                      </span>
                    ) : (
                      <span className="text-slate-500">○ غير مثبّتة</span>
                    )}
                  </td>
                  <td className="mono p-1.5 text-[10px] text-slate-500" dir="ltr">
                    {t.install}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "modules" && (
        <div className="space-y-1.5">
          {data?.modules.map((m) => (
            <div key={m.id} className="rounded-lg border border-slate-800 bg-slate-900/30 p-2 text-[11px]">
              <div className="flex items-center gap-2">
                <b className="text-slate-200">{m.name}</b>
                <span className="mono text-slate-600">{m.id}</span>
              </div>
              <div className="mt-0.5 text-slate-500">{m.description}</div>
              <div className="mono mt-0.5 text-[10px] text-slate-600" dir="ltr">
                accepts: {m.accepts.join(", ") || "(post-analysis)"}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
