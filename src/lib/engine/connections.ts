// طبقة المتابِعين والمتابَعين: جداول داخل نتائج الحساب الأب — لا تُضاف كعقد في الخريطة.
// المصدر: نتائج الوحدات (followers_graph · social_activity) + كيانات «friend» القديمة من الإصدارات السابقة (للتوافق).
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { edges, entities, results } from "@/db/schema";
import { ACCOUNT_TYPES, entityUrl, normalizeEntity } from "@/lib/detect";
import type { ConnectionItem, ConnectionParent } from "@/lib/intel-types";

/** الوحدات التي تخزّن قوائم صلات في بياناتها */
export const CONNECTION_MODULES = ["followers_graph", "social_activity"];

type Kind = ConnectionItem["kind"];
interface RawItem {
  type?: string;
  value?: string;
  name?: string;
  label?: string;
  avatar?: string | null;
  kind?: string;
}

const PLATFORM_OF: Record<string, string> = {
  github_account: "GitHub",
  bluesky_account: "Bluesky",
  mastodon_account: "Mastodon",
  steam_account: "Steam",
  x_account: "X",
  instagram_account: "Instagram",
  tiktok_account: "TikTok",
  telegram_account: "Telegram",
};

function platformOf(type: string, value: string): string {
  if (PLATFORM_OF[type]) return PLATFORM_OF[type];
  if (type === "account") {
    const h = value.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0];
    return h || "حساب";
  }
  return type;
}

function urlOf(type: string, value: string): string | null {
  if (type === "account" && /^https?:\/\//i.test(value)) return value;
  return entityUrl(type, value);
}

export interface ConnectionsBundle {
  rows: ConnectionItem[];
  /** لكل حساب أب: عدد المسرود من القوائم + العدد المعلن */
  perAccount: Map<number, { followers: number; following: number; connection: number }>;
}

/** يجمع جداول الصلات لتحقيق كامل (أو لحساب واحد عند تمرير entityId) */
export async function loadConnections(invId: number, entityId?: number): Promise<ConnectionsBundle> {
  const resRows = await db
    .select({ entityId: results.entityId, module: results.module, data: results.data, ok: results.ok })
    .from(results)
    .where(
      and(
        eq(results.investigationId, invId),
        inArray(results.module, CONNECTION_MODULES),
        ...(entityId ? [eq(results.entityId, entityId)] : []),
      ),
    );
  const ents = await db
    .select({ id: entities.id, type: entities.type, value: entities.value, key: entities.key, label: entities.label, data: entities.data, confidence: entities.confidence, ignored: entities.ignored })
    .from(entities)
    .where(eq(entities.investigationId, invId));
  const byId = new Map(ents.map((e) => [e.id, e]));
  const byKey = new Map(ents.map((e) => [e.key, e]));

  const parentOf = (pid: number): ConnectionParent | null => {
    const p = byId.get(pid);
    if (!p) return null;
    return { id: p.id, platform: String((p.data as Record<string, unknown>)?.platform ?? p.label ?? platformOf(p.type, p.value)), handle: p.value };
  };

  const map = new Map<string, ConnectionItem>();
  const perAccount = new Map<number, { followers: number; following: number; connection: number }>();
  const seenPair = new Set<string>();

  const push = (parentId: number, raw: RawItem, kind: Kind, source: string) => {
    const type = String(raw.type ?? "").trim();
    const value = String(raw.value ?? "").trim();
    if (!type || !value) return;
    let norm: { type: string; value: string; key: string };
    try {
      norm = normalizeEntity(type, value);
    } catch {
      return;
    }
    const pairKey = `${parentId}|${kind}|${norm.key}`;
    if (seenPair.has(pairKey)) return;
    // صف «صلة» بلا اتجاه يُهمل إن عُرف اتجاهه الدقيق لنفس الحساب من وحدة أخرى
    if (kind === "connection" && (seenPair.has(`${parentId}|follower|${norm.key}`) || seenPair.has(`${parentId}|following|${norm.key}`))) return;
    seenPair.add(pairKey);
    const acc = perAccount.get(parentId) ?? { followers: 0, following: 0, connection: 0 };
    if (kind === "follower") acc.followers++;
    else if (kind === "following") acc.following++;
    else acc.connection++;
    perAccount.set(parentId, acc);

    const rowKey = `${norm.key}|${kind}`;
    let row = map.get(rowKey);
    if (!row) {
      const ent = byKey.get(norm.key);
      const ed = (ent?.data ?? {}) as Record<string, unknown>;
      row = {
        key: rowKey,
        entityId: ent && !ent.ignored ? ent.id : null,
        promoted: Boolean(ent && !ent.ignored && ed.origin !== "friend"),
        type: norm.type,
        value: norm.value,
        name: String(raw.name || raw.label || ed.displayName || "").slice(0, 120),
        avatar: (typeof raw.avatar === "string" && raw.avatar) || (typeof ed.avatar === "string" ? ed.avatar : null) || null,
        url: urlOf(norm.type, norm.value),
        kind,
        source,
        parents: [],
        relevance: ent ? Number(ed.relevance ?? ent.confidence ?? 40) : kind === "follower" ? 52 : 48,
      };
      map.set(rowKey, row);
    } else if (!row.name && (raw.name || raw.label)) {
      row.name = String(raw.name || raw.label).slice(0, 120);
    }
    const p = parentOf(parentId);
    if (p && !row.parents.some((x) => x.id === p.id)) row.parents.push(p);
  };

  // followers_graph أولاً (اتجاه دقيق)، ثم القوائم المدمجة
  resRows.sort((a, b) => Number(b.module === "followers_graph") - Number(a.module === "followers_graph"));
  for (const r of resRows) {
    if (!r.ok) continue;
    const d = (r.data ?? {}) as Record<string, unknown>;
    const src = String(d.platform ?? r.module);
    const arr = (k: string) => (Array.isArray(d[k]) ? (d[k] as RawItem[]) : []);
    if (r.module === "followers_graph") {
      for (const it of arr("followers")) push(r.entityId, it, "follower", src);
      for (const it of arr("following")) push(r.entityId, it, "following", src);
    } else {
      // social_activity: Bluesky = قائمة من يتابعهم الحساب؛ GitHub = مزيج متابِعين/متابَعين
      const kind: Kind = src === "bluesky" ? "following" : "connection";
      for (const it of arr("friends")) push(r.entityId, it, kind, src);
    }
    for (const it of arr("connections")) {
      const k = it.kind === "follower" || it.kind === "following" ? it.kind : "connection";
      push(r.entityId, it, k, src);
    }
  }

  // كيانات «friend» القديمة (قبل فصل الصلات عن الخريطة) — تُقرأ كصفوف جدول مع حسابها الأب
  const legacy = ents.filter((e) => (e.data as Record<string, unknown>)?.origin === "friend" && !e.ignored);
  if (legacy.length) {
    const ids = legacy.map((e) => e.id);
    const eds = await db
      .select({ source: edges.source, target: edges.target })
      .from(edges)
      .where(and(eq(edges.investigationId, invId), inArray(edges.target, ids)));
    for (const e of legacy) {
      const d = (e.data ?? {}) as Record<string, unknown>;
      const kind: Kind = d.connection === "following" ? "following" : d.connection === "follower" ? "follower" : "connection";
      for (const ed of eds.filter((x) => x.target === e.id)) {
        const parent = byId.get(ed.source);
        if (!parent || !ACCOUNT_TYPES.has(parent.type)) continue;
        if (entityId && ed.source !== entityId) continue;
        push(ed.source, { type: e.type, value: e.value, name: String(d.displayName ?? e.label ?? ""), avatar: typeof d.avatar === "string" ? d.avatar : null }, kind, String(d.source ?? d.platform ?? "legacy"));
      }
    }
  }

  const rows = [...map.values()].sort((a, b) => b.parents.length - a.parents.length || a.value.localeCompare(b.value));
  return { rows, perAccount };
}
