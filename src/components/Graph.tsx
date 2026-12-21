"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TYPE_COLORS, TYPE_ICONS } from "@/lib/detect";
import type { EdgeDTO, EntityDTO } from "@/lib/types";

interface Props {
  entities: EntityDTO[];
  edges: EdgeDTO[];
  selected: number[];
  onSelect: (id: number, multi: boolean) => void;
  mode: "map" | "tree";
  height?: number;
}

interface Pos {
  x: number;
  y: number;
}

const W = 1100;
const H = 700;
type View = { x: number; y: number; k: number };
const clampK = (k: number) => Math.max(0.2, Math.min(6, k));

function layoutMap(ents: EntityDTO[], edges: EdgeDTO[]): Map<number, Pos> {
  const pos = new Map<number, Pos>();
  const byDepth = new Map<number, EntityDTO[]>();
  for (const e of ents) byDepth.set(e.depth, [...(byDepth.get(e.depth) ?? []), e]);
  for (const [d, list] of byDepth) {
    list.forEach((e, i) => {
      const ang = (i / list.length) * Math.PI * 2 + d * 0.7;
      const r = d === 0 ? 20 + i * 30 : 130 * d + (i % 3) * 18;
      pos.set(e.id, { x: W / 2 + Math.cos(ang) * r, y: H / 2 + Math.sin(ang) * r });
    });
  }
  const ids = ents.map((e) => e.id);
  const idx = new Map(ids.map((id, i) => [id, i]));
  const px = ids.map((id) => pos.get(id)!.x);
  const py = ids.map((id) => pos.get(id)!.y);
  const vx = new Array(ids.length).fill(0);
  const vy = new Array(ids.length).fill(0);
  const links = edges.filter((e) => idx.has(e.source) && idx.has(e.target)).map((e) => [idx.get(e.source)!, idx.get(e.target)!] as const);
  const n = ids.length;
  const iters = n > 250 ? 90 : 220;
  for (let it = 0; it < iters; it++) {
    const cool = 1 - it / iters;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = px[i] - px[j];
        let dy = py[i] - py[j];
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        if (d2 > 90000) continue;
        const f = (2600 / d2) * cool;
        const d = Math.sqrt(d2);
        vx[i] += (dx / d) * f; vy[i] += (dy / d) * f;
        vx[j] -= (dx / d) * f; vy[j] -= (dy / d) * f;
      }
    }
    for (const [a, b] of links) {
      const dx = px[b] - px[a];
      const dy = py[b] - py[a];
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 90) * 0.02;
      vx[a] += (dx / d) * f; vy[a] += (dy / d) * f;
      vx[b] -= (dx / d) * f; vy[b] -= (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      vx[i] += (W / 2 - px[i]) * 0.003;
      vy[i] += (H / 2 - py[i]) * 0.003;
      px[i] += Math.max(-18, Math.min(18, vx[i])) * 0.8;
      py[i] += Math.max(-18, Math.min(18, vy[i])) * 0.8;
      vx[i] *= 0.6; vy[i] *= 0.6;
    }
  }
  ids.forEach((id, i) => pos.set(id, { x: px[i], y: py[i] }));
  return pos;
}

function layoutTree(ents: EntityDTO[], edges: EdgeDTO[]): Map<number, Pos> {
  const pos = new Map<number, Pos>();
  const parent = new Map<number, number>();
  const idset = new Set(ents.map((e) => e.id));
  for (const e of edges) if (idset.has(e.source) && idset.has(e.target) && !parent.has(e.target) && e.source !== e.target) parent.set(e.target, e.source);
  const children = new Map<number, EntityDTO[]>();
  const roots: EntityDTO[] = [];
  for (const e of ents) {
    const p = parent.get(e.id);
    if (p == null || e.depth === 0) roots.push(e);
    else children.set(p, [...(children.get(p) ?? []), e]);
  }
  let leaf = 0;
  const maxDepthSeen = Math.max(1, ...ents.map((e) => e.depth));
  const place = (e: EntityDTO, depth: number, seen: Set<number>): number => {
    if (seen.has(e.id)) return leaf;
    seen.add(e.id);
    const kids = children.get(e.id) ?? [];
    let y: number;
    if (!kids.length) y = leaf++ * 26;
    else {
      const ys = kids.map((k) => place(k, depth + 1, seen));
      y = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    pos.set(e.id, { x: 60 + depth * (W - 160) / Math.max(2, maxDepthSeen + 1), y: y + 30 });
    return y;
  };
  const seen = new Set<number>();
  for (const r of roots) place(r, 0, seen);
  for (const e of ents) if (!pos.has(e.id)) pos.set(e.id, { x: 60, y: 30 + leaf++ * 26 });
  return pos;
}

export default function Graph({ entities, edges, selected, onSelect, mode, height = 560 }: Props) {
  const ents = useMemo(() => entities.filter((e) => !e.ignored).slice(0, 600), [entities]);
  const sig = `${mode}:${ents.length}:${edges.length}`;
  const layout = useMemo(() => (mode === "map" ? layoutMap(ents, edges) : layoutTree(ents, edges)), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setViewRaw] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; id: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef(view);
  // كل تحديث للعرض يمرّ بحارس: لا NaN/Infinity ولا تكبير خارج المدى (كان سبب اختفاء الخريطة/أخطاء viewBox)
  const setView = useCallback((u: View | ((v: View) => View)) => {
    setViewRaw((prev) => {
      const nx = typeof u === "function" ? u(prev) : u;
      const k = clampK(nx.k);
      return { x: Number.isFinite(nx.x) ? nx.x : prev.x, y: Number.isFinite(nx.y) ? nx.y : prev.y, k: Number.isFinite(k) ? k : prev.k };
    });
  }, []);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // إعادة ضبط العرض عند تبديل الوضع — نمط «ضبط الحالة أثناء العرض» بدل effect
  const [prevMode, setPrevMode] = useState(mode);
  if (prevMode !== mode) {
    setPrevMode(mode);
    setView({ x: 0, y: 0, k: 1 });
  }

  const treeH = mode === "tree" ? [...layout.values()].reduce((m, p) => (Number.isFinite(p.y) ? Math.max(m, p.y + 40) : m), H) : H;
  const treeHRef = useRef(treeH);
  useEffect(() => {
    treeHRef.current = treeH;
  }, [treeH]);

  /** إحداثيات المؤشر داخل فضاء الرسم (تراعي preserveAspectRatio) */
  const toUser = useCallback((cx: number, cy: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const pt = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return Number.isFinite(pt.x) && Number.isFinite(pt.y) ? pt : null;
  }, []);

  /** تكبير نحو نقطة (المؤشر/المركز) مع إبقائها ثابتة تحت المؤشر */
  const zoomAt = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      setView((v) => {
        const k2 = clampK(v.k * factor);
        if (k2 === v.k) return v;
        const p = cx != null && cy != null ? toUser(cx, cy) : null;
        const px = p ? p.x : v.x + W / v.k / 2;
        const py = p ? p.y : v.y + treeHRef.current / v.k / 2;
        const r = v.k / k2;
        return { k: k2, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
      });
    },
    [setView, toUser],
  );

  // عجلة الفأرة: مستمع أصلي غير سلبي (onWheel في React سلبي فلا يمنع تمرير الصفحة ويُطلق تحذيرات)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!Number.isFinite(e.deltaY) || e.deltaY === 0) return;
      // لوحة اللمس: إزاحة بإصبعين = تحريك، Ctrl/قرص = تكبير
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.6) {
        const r = svg.getBoundingClientRect();
        if (!r.width) return;
        setView((v) => ({ ...v, x: v.x + (e.deltaX * W) / v.k / r.width, y: v.y + (e.deltaY * W) / v.k / r.width }));
        return;
      }
      const f = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.0025));
      zoomAt(f, e.clientX, e.clientY);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [setView, zoomAt]);

  const endDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d && e.currentTarget.hasPointerCapture?.(d.id)) {
      try {
        e.currentTarget.releasePointerCapture(d.id);
      } catch {
        /* المؤشر أُفلت مسبقاً */
      }
    }
  };
  const vb = `${view.x} ${view.y} ${W / view.k} ${(treeH) / view.k}`;
  const sel = new Set(selected);
  const adj = useMemo(() => {
    const m = new Map<number, Set<number>>();
    for (const e of edges) {
      m.set(e.source, (m.get(e.source) ?? new Set()).add(e.target));
      m.set(e.target, (m.get(e.target) ?? new Set()).add(e.source));
    }
    return m;
  }, [edges]);
  const focusId = hover ?? (selected.length === 1 ? selected[0] : null);
  const near = focusId != null ? adj.get(focusId) : null;

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950/70" style={{ height }}>
      <div className="absolute right-2 top-2 z-10 flex gap-1">
        <button type="button" title="تكبير" onClick={() => zoomAt(1.25)} className="rounded border border-slate-700 bg-slate-900 px-2 text-sm hover:border-cyan-500">＋</button>
        <button type="button" title="تصغير" onClick={() => zoomAt(1 / 1.25)} className="rounded border border-slate-700 bg-slate-900 px-2 text-sm hover:border-cyan-500">－</button>
        <button type="button" title="إعادة الضبط" onClick={() => setView({ x: 0, y: 0, k: 1 })} className="rounded border border-slate-700 bg-slate-900 px-2 text-xs hover:border-cyan-500">⟲</button>
      </div>
      {!ents.length && <div className="absolute inset-0 grid place-items-center text-sm text-slate-600">لا كيانات بعد…</div>}
      <svg
        ref={svgRef}
        viewBox={vb}
        className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest("[data-node]")) return;
          const v = viewRef.current;
          drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y, id: e.pointerId };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* بعض المتصفحات ترفض الالتقاط لمؤشرات منتهية */
          }
        }}
        onPointerMove={(e) => {
          // القيم تُقرأ في متغيرات محلية قبل setView: المُحدِّث يُنفَّذ لاحقاً وقد يكون drag.current صار null
          // (كان هذا سبب TypeError: Cannot read properties of null عند السحب/الإفلات السريع)
          const d = drag.current;
          const svg = svgRef.current;
          if (!d || !svg || e.pointerId !== d.id) return;
          const r = svg.getBoundingClientRect();
          if (!r.width || !r.height) return;
          const k = viewRef.current.k;
          const scale = Math.max(W / k / r.width, treeHRef.current / k / r.height);
          const nx = d.vx - (e.clientX - d.x) * scale;
          const ny = d.vy - (e.clientY - d.y) * scale;
          setView((v) => ({ ...v, x: nx, y: ny }));
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={(e) => {
          if (!(e.target as Element).closest("[data-node]")) zoomAt(1.6, e.clientX, e.clientY);
        }}
      >
        <g>
          {edges.map((e) => {
            const a = layout.get(e.source);
            const b = layout.get(e.target);
            if (!a || !b) return null;
            const hot = focusId != null && (e.source === focusId || e.target === focusId);
            const dim = focusId != null && !hot;
            return mode === "tree" ? (
              <path key={e.id} d={`M${a.x},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x},${b.y}`} fill="none" stroke={hot ? "#22d3ee" : "#334155"} strokeWidth={hot ? 1.6 : 1} opacity={dim ? 0.15 : 0.8} />
            ) : (
              <line key={e.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={hot ? "#22d3ee" : "#334155"} strokeWidth={hot ? 1.6 : 1} opacity={dim ? 0.12 : 0.7} />
            );
          })}
        </g>
        <g>
          {ents.map((e) => {
            const p = layout.get(e.id);
            if (!p) return null;
            const isSel = sel.has(e.id);
            const rel = Number(e.data?.relevance ?? e.confidence);
            const r = e.depth === 0 ? 15 : 8 + Math.round(rel / 20);
            const dim = focusId != null && e.id !== focusId && !near?.has(e.id);
            const color = TYPE_COLORS[e.type] ?? "#94a3b8";
            const label = e.label && e.label.length < 40 ? e.label : e.value;
            return (
              <g
                key={e.id}
                data-node
                transform={`translate(${p.x},${p.y})`}
                className={`cursor-pointer ${isSel ? "node-sel" : ""}`}
                opacity={dim ? 0.2 : 1}
                onPointerEnter={() => setHover(e.id)}
                onPointerLeave={() => setHover(null)}
                onClick={(ev) => onSelect(e.id, ev.shiftKey || ev.ctrlKey || ev.metaKey)}
              >
                <circle r={r} fill="#0b1220" stroke={color} strokeWidth={isSel ? 3 : 1.6} strokeDasharray={e.status === "pending" || e.status === "running" ? "3 2" : undefined} />
                <text textAnchor="middle" dy="0.35em" fontSize={r * 0.95} fill={color}>{TYPE_ICONS[e.type] ?? "•"}</text>
                {(mode === "tree" || e.depth === 0 || isSel || hover === e.id || ents.length < 45) && (
                  <text x={mode === "tree" ? r + 4 : 0} y={mode === "tree" ? 3 : r + 11} textAnchor={mode === "tree" ? "start" : "middle"} fontSize="10" fill="#cbd5e1" className="mono" style={{ paintOrder: "stroke" }} stroke="#030712" strokeWidth="3">
                    {label.length > 28 ? `${label.slice(0, 27)}…` : label}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-2 left-2 text-[10px] text-slate-600">اسحب للتحريك · عجلة/قرص للتكبير نحو المؤشر · نقر مزدوج للتكبير · Shift للتحديد المتعدد · الدائرة المنقّطة = بانتظار المعالجة</div>
    </div>
  );
}
