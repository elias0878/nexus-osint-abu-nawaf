# خطة تطوير منصة NEXUS OSINT — الإصدار v3.0

**التاريخ:** 2026-12-22
**خط الأساس:** `7cb83c9` (58 وحدة، ~37.7 ألف سطر برمجي، Next.js 16.4.2 + React 19.2.6 + Drizzle/PostgreSQL)

## 1. الأهداف الرئيسية
1. **إصلاح العيوب المنطقية وأخطاء التجميع (Bugs & False Negatives):** معالجة أخطاء Regex والحدود العربية/الإنجليزية وفجوات التصفّح والتقاط النصوص المبتورة.
2. **رفع دقة المخرجات الاستخبارية (Signal-to-Noise & Attribution):** إضافة نظام تقييم ثنائي المحور **Admiralty / NATO (A–F / 1–6)** وتوثيق النتائج السلبية الصريحة (`negative_findings`).
3. **إضافة تقنيات ووحدات جديدة بلا مفاتيح مدفوعة:**
   - `org_registry`: البحث في **GLEIF LEI** و**OpenAlex** و**Wikipedia (AR/EN)**.
   - `tracker_correlator`: ربط النطاقات عبر **GA4 / GTM / UA / AdSense / ads.txt / site-verification**.
   - توسيع `crypto_osint` لدعم **TRON (TRX / TRC-20 USDT)** و**TON (UQ/EQ)** و**Solana** بجانب Bitcoin وEthereum/ENS.
   - توسيع `domain_intel` لقراءة `/ads.txt` بجانب `security.txt`، وإضافة فحص CNAME داخل `subdomain_passive`.
4. **مضاعفة الأداء وتقليل استهلاك قاعدة البيانات:**
   - استبدال حاجز الموجات (wave barrier) في `runner.ts` بحوض انزلاقي (`pool(restMods, 4)`).
   - تفعيل **ETag / HTTP 304** في `GET /api/investigations/[id]` وإيقاف الاستطلاع عند إخفاء التبويب (`document.hidden`).
   - إضافة فهارس مركّبة في `src/db/schema.ts` ومزامنة `db/schema.sql` (مع جدول `module_stats`).
   - تقليص `outputFileTracingIncludes` في `next.config.ts` لعدم حقن `vendor/` في كل مسارات API.
5. **تطوير واجهة المستخدم (UI/UX):**
   - هوية بصرية داكنة زجاجية محسّنة (`globals.css`) مع شريط مؤشرات حيّ، وملاحة نشطة في `RoleBar`.
   - لوحة تقييم **Admiralty A–F / 1–6** وبطاقة **ربط المتتبّعات والنتائج السلبية** في تبويب الخلاصة.
6. **الاختبار والنشر:**
   - اختبارات وحدة آلية `tests/engine-v3.test.mjs` (`node --test`).
   - فحص `typecheck` و`lint` و`build`.
   - رفع المستودع إلى GitHub والنشر على Vercel مع توثيق متطلبات البيئة (`DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`).

## 2. ملخص أبرز الإصلاحات حسب الملف
- `src/lib/detect.ts`: إصلاح خطأ `blog| status` وإضافة `vt.tiktok.com` و`telegram.dog`.
- `src/lib/engine/util.ts`: تطبيع العربية `normAr` والأرقام العربية-الهندية `toAsciiDigits`، تحسين `extractPhones` و`extractCryptoAddresses` (ETH/BTC/TRON/TON/Solana) و`extractHandles`، ومنع خطأ `isGenericName` و`looksLikeRealName`.
- `src/lib/engine/helpers.ts`: `normAr` في `bioRareTokens` ومعالجة الطوابع الزمنية بالثواني في `activityProfile`.
- `src/lib/engine/search-engines.ts`: تمرير نص الاستجابة لـ `checkStatus`، إصلاح `braveNext`، تصدير `isEngineBlocked`/`tripEngine`، تحسين `termPattern` و`readSearchPage`.
- `src/lib/engine/relay.ts`: اكتشاف مناطق EEA وتخزين مؤقت للحظر الجغرافي 6 ساعات.
- `src/lib/engine/runner.ts`: وسم `admiralty` عند القبول، تقليل `HARD_CUTOFF_MS` إلى سقف 225 ثانية، حوض تنفيذ انزلاقي بدل الموجات، الحفاظ على النتائج الجزئية، وعدم تعطيل الوحدات لمجرد نتائج فارغة.
- `src/lib/engine/modules-catalog.ts`: تعدين `selftext`/`body` في `redditViaArcticShift` وربط `ddgHtml` بقاطع الدائرة.
- `src/lib/engine/modules-catalog2.ts`: إصلاح كشف أنماط البريد في `name_variants`، إضافة CNAME في `subdomain_passive`، وتوازي فحص 6 فيديوهات في `youtube_deep`.
- `src/lib/engine/modules-deep.ts`: تصفّح تاريخ تيليجرام `?before=` وحفظ النص حتى 2000 حرف، رفع `bluesky` إلى 100 منشور، Wikidata عربي+إنجليزي، ودعم TRON/TON/Solana في `crypto_osint`.
- `src/lib/engine/modules-platforms2.ts`: دعم بديل App Router RSC وOpenGraph في `snapchat_osint`.
- `src/lib/engine/modules-web.ts`: توسيع صيغ الهاتف والدوركات العربية.
- `src/lib/engine/modules-infra.ts`: قراءة `/ads.txt` لاستخراج معرّفات الناشرين.
- `src/lib/engine/admiralty.ts`: مصنف Admiralty ثنائي المحور + جامع النتائج السلبية.
- `src/lib/engine/modules-intel-v3.ts`: وحدتا `org_registry` و`tracker_correlator`.

## 3. ما يلزم المستخدم بعد النشر
1. ربط قاعدة بيانات PostgreSQL (مثل Supabase أو Neon) وتعيين `DATABASE_URL` و`DATABASE_URL_DIRECT` في متغيرات بيئة Vercel.
2. تشغيل `npm run db:push` (أو تطبيق `db/schema.sql`) ثم إنشاء حساب المالك عبر `scripts/create-owner.mjs`.
3. تدوير (إلغاء واستبدال) أي رموز GitHub أو Vercel تم لصقها أثناء المحادثة.
