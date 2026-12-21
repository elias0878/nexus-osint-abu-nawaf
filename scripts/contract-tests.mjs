#!/usr/bin/env node
// عقود الكشف الدورية — نسخة سطر الأوامر (تُشغَّل يدوياً أو من cron خارجي):
//   npm run test:contracts                → فحص مباشر من هذه الآلة
//   NEXUS_URL=https://... NEXUS_SECRET=... npm run test:contracts → فحص النشر الحي
// كل عقد يتحقق من مسار كشف مرجعي ويكشف «تالف القواعد» (Detection Rot) مبكراً — انظر /api/health/contracts.

const probes = [
  {
    id: "wmn_live",
    run: async () => {
      const r = await fetch("https://raw.githubusercontent.com/WebBreacher/WhatsMyName/main/wmn-data.json", { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const t = await r.text();
      if (!t.includes('"sites"')) throw new Error("بنية wmn-data.json متغيّرة");
      return "القائمة الحيّة متاحة";
    },
  },
  {
    id: "fxtwitter",
    run: async () => {
      const r = await fetch("https://api.fxtwitter.com/elonmusk", { signal: AbortSignal.timeout(12000) });
      const j = await r.json().catch(() => ({}));
      if (j?.user) return "المرآة تعمل";
      throw new Error("fxtwitter لا تعيد بيانات — وحدات X ستعتمد على syndication/API الرسمي");
    },
  },
  {
    id: "snapchat_status",
    run: async () => {
      // ترقية 2026-12-21: نتبع التحويلات (snapchat يُعيد 308 بين المسارات) — الفحص يبحث فعلاً عن الحجب/التغيّر
      const r = await fetch("https://www.snapchat.com/add/snapchat", { redirect: "follow", signal: AbortSignal.timeout(12000) });
      if (r.status === 200 || r.status === 404) return `فحص الحالة سليم (HTTP ${r.status})`;
      throw new Error(`المنصة تحجب/تغيّر (HTTP ${r.status})`);
    },
  },
  {
    id: "wayback_cdx",
    run: async () => {
      const r = await fetch("https://web.archive.org/cdx/search/cdx?url=example.com&output=json&limit=1", { signal: AbortSignal.timeout(15000) });
      const t = await r.text();
      if (!r.ok || !t.trim().startsWith("[")) throw new Error(`CDX غير سليم (HTTP ${r.status})`);
      return "واجهة CDX سليمة";
    },
  },
];

async function main() {
  const base = process.env.NEXUS_URL;
  const secret = process.env.NEXUS_SECRET;
  if (base && secret) {
    const r = await fetch(`${base.replace(/\/$/, "")}/api/health/contracts`, {
      headers: { "x-nexus-continue": secret },
      signal: AbortSignal.timeout(120000),
    });
    const j = await r.json();
    console.log(JSON.stringify(j, null, 2));
    process.exit(j.ok ? 0 : 1);
  }
  let failed = 0;
  for (const p of probes) {
    const t0 = Date.now();
    try {
      const detail = await p.run();
      console.log(`✅ ${p.id} (${Date.now() - t0}ms) — ${detail}`);
    } catch (e) {
      failed++;
      console.log(`❌ ${p.id} (${Date.now() - t0}ms) — ${e.message}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
