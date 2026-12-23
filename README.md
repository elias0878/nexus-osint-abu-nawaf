# NEXUS OSINT — منصة التحقيقات المفتوحة المصدر

**فريق ابونواف — قسم الاستخبارات مفتوحة المصدر OSINT — ant.gav.ac**

منصة عربية لتحقيقات OSINT بلا مفاتيح API إلزامية. يُدخل المحقق هدفاً (اسم مستخدم، بريد، هاتف، نطاق، IP، رابط حساب، اسم)، فيبني المحرك خريطة كيانات تتوسّع بعمق وتركيز قابلين للضبط. يتضمن تحقّقاً متقاطعاً للهوية، واستخراجاً عميقاً من أرشيف الويب ومحركات البحث، وتقارير PDF رسمية مخصّصة تُولَّد داخل الخادم.

---

## المحتويات

| المجال | التفاصيل |
|---|---|
| **المحرك** | 58 وحدة جمع وتحليل (`src/lib/engine/registry.ts`). طابور بمطالبة `SKIP LOCKED`، وتفرّع تكراري متقاطع، وإعادة تلقائية للأخطاء المؤقتة، وميزانية لكل استدعاء مع استكمال ذاتي على serverless. |
| **المنصات** | X/Twitter (أرشيف التغريدات المحذوفة، syndication، Yahoo Realtime)، TikTok (فيديوهات، تعليقات، locationCreated)، Instagram، Snapchat، Telegram، GitHub، GitLab، Keybase، Reddit (Arctic Shift)، YouTube، Bluesky، Steam وغيرها. |
| **الأرشيف** | Wayback CDX موحّد، وarquivo.pt، واستخراج نصوص ومنشورات ووسائط فعلية من اللقطات، وذاكرة تاريخ الملفات الشخصية. |
| **البحث** | محركات بلا مفاتيح (Seznam، Mwmbl، Naver، Yahoo Japan، …) مع قراءة محتوى الصفحات والتحقق من حدود التطابق. |
| **الكتالوج** | 110 أدوات بلا API في 15 فئة، تعرضها صفحة `/catalog`. |
| **المستخدمون والصلاحيات** | تسجيل دخول إلزامي، والحسابات ينشئها المالك أو من يملك الصلاحية فقط (لا تسجيل ذاتي). أدوار T1–T4 مع منح وسحب صلاحيات لكل مستخدم، وسجل أحداث المصادقة، وطابور موافقات للإجراءات الحدّية. صفحتا `/admin/users` و`/approvals`. |
| **التقارير** | تقرير PDF مخصّص يُولَّد في الخادم: قوالب، و23 قسماً، وأنواع البيانات، والثقة، والصور، وإضافات المحلل، وفهرس بأرقام الصفحات، وإشارات (Bookmarks)، وخطوط عربية مضمّنة. ويتوفر أيضاً تقرير HTML رسمي، وملخص مختصر، وPIR. |
| **التصدير** | ZIP كامل، JSON، CSV، Markdown، GraphML، ZIP للوسائط، وسجلات (json/ndjson/txt). |
| **ذاكرة الوسائط** | كل صورة تُجلب مرة واحدة وتُحفظ في القاعدة (`media_cache`) قبل انتهاء روابط CDN، وتقرأ منها التقارير والتصدير فوراً. |
| **الاحتفاظ** | محفوظ 30 يوماً (الافتراضي)، أو مؤقت 24 ساعة، أو أرشيفي دائم. يُنفَّذ يومياً عبر Cron على `/api/cron/cleanup`. |

## المتطلبات

- **Node.js 22 أو أحدث** (مُختبر على 20 و22 و26).
- **PostgreSQL 15 أو أحدث**: Supabase موصى به، أو أي Postgres، أو القاعدة المضمّنة للتطوير.
- نظام **Linux x64** لتوليد PDF على خادم خاص، لأن Chromium المضمّن (`@sparticuz/chromium`) لنظام Linux فقط. على Vercel يعمل تلقائياً.

---

## 1) النشر على Vercel (موصى به)

1. **قاعدة البيانات:** أنشئ مشروع Supabase، ثم انسخ رابطي الاتصال من Settings → Database → Connection string: الأول بوضع **Transaction** على المنفذ 6543، والثاني بوضع **Session** على المنفذ 5432.
2. **إنشاء الجداول:** اختر إحدى الطريقتين:
   - من جهازك:
     ```bash
     npm ci
     cp .env.example .env    # ضع DATABASE_URL و DATABASE_URL_DIRECT
     npm run db:push         # ينشئ الجداول ويفعّل RLS
     ```
   - أو الصق محتوى `db/schema.sql` في Supabase → SQL Editor ثم اضغط Run.
3. **حساب المالك (مرة واحدة):**
   ```bash
   OWNER_EMAIL=you@example.com OWNER_PASSWORD='كلمة-قوية' OWNER_NAME='الاسم' node scripts/create-owner.mjs
   ```
4. **الرفع:** ارفع المجلد إلى مستودع GitHub ثم استورده في Vercel، أو استخدم الأمر:
   ```bash
   npx vercel deploy --prod
   ```
5. **متغيرات البيئة في Vercel** (Settings → Environment Variables):
   - `DATABASE_URL`
   - `AUTH_SECRET`
   - `CRON_SECRET`
   - اختياري: `DATABASE_URL_DIRECT`
6. الإعدادات الجاهزة في `vercel.json`: المنطقة `dub1` (بجوار قاعدة Supabase في eu-west-1)، وCron يومي للتنظيف. لكل مسار `maxDuration` يصل إلى 300 ثانية، وهذا يتطلب خطة **Pro** أو Fluid Compute لأن الخطة المجانية تقطع عند 60 ثانية.

## 2) النشر على خادم خاص (VPS / Docker / cPanel Node)

```bash
npm ci
cp .env.example .env        # DATABASE_URL + AUTH_SECRET + CRON_SECRET
npm run db:push             # أو: psql "$DATABASE_URL_DIRECT" -f db/schema.sql
OWNER_EMAIL=... OWNER_PASSWORD=... node scripts/create-owner.mjs
npm run build
npm start                   # المنفذ 3000 — يُفضّل خلف Nginx + pm2
```

- على خادم دائم يعمل المحرك **بلا ميزانية**، فيكمل التحقيق في عملية واحدة. لإجبار نمط serverless عيّن `NEXUS_SERVERLESS=1` و`NEXUS_PUBLIC_URL`.
- Cron التنظيف اليومي:
  ```
  0 3 * * * curl -s -H "Authorization: Bearer $CRON_SECRET" https://your-domain/api/cron/cleanup
  ```
- أدوات CLI الاختيارية (maigret، holehe، sherlock، …) متاحة على الخادم الخاص فقط:
  ```bash
  python3 -m venv .venv && .venv/bin/pip install maigret holehe sherlock-project dnstwist yt-dlp socialscan waymore
  ```

## 3) التطوير المحلي

```bash
npm ci
npm run pg:local            # PostgreSQL مضمّن على 5432 (اتركه يعمل في نافذة)
cp .env.example .env        # اجعل DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db وأضف AUTH_SECRET
npm run db:push
OWNER_EMAIL=admin@local OWNER_PASSWORD=admin123 node scripts/create-owner.mjs
./start.sh                  # http://localhost:3000
```

أوامر مفيدة:

| الأمر | الوظيفة |
|---|---|
| `npm run typecheck` | فحص الأنواع (TypeScript) |
| `npm run lint` | ESLint |
| `npm run build` | بناء الإنتاج |
| `npx tsx scripts/dev/test-module.ts <module> <value>` | تجربة وحدة واحدة |
| `npx tsx scripts/dev/run-inv.ts <seed>` | تشغيل تحقيق من الطرفية |
| `npx tsx scripts/dev/test-pdf.ts <invId> [full\|exec\|verified\|noapp]` | توليد PDF محلياً إلى `/tmp` |
| `npx tsx scripts/dev/time-report.ts <invId> [linked\|inline\|warm]` | قياس زمن تقرير HTML |

> سكربتات `scripts/dev` تقرأ `.env`، فاسبقها بالأمر `set -a; . ./.env; set +a;`.

---

## البنية

```
src/app/                 الصفحات + 32 مسار API
  inv/[id]/              صفحة التحقيق (خريطة/شجرة، جداول، وسائط، سجل، تصدير، تقرير PDF)
  admin/users/           المستخدمون والصلاحيات
  api/investigations/[id]/
     report/             توليد PDF مخصّص (POST) + تنزيل الملف (GET)
     pir/                التقرير الرسمي HTML · الملخص · PIR
     export/             ZIP · JSON · CSV · MD · GraphML · وسائط
     media/              صور التحقيق الموقّعة من ذاكرة الوسائط
src/lib/engine/          المشغّل (runner) والوحدات (modules-*) والتقارير (report*) وذاكرة الوسائط
src/lib/report-spec.ts   مواصفات تخصيص التقرير (مشتركة بين الواجهة والخادم)
src/components/          مكوّنات الواجهة (ReportBuilder، Graph، InvPanels، …)
src/db/schema.ts         مخطط Drizzle (13 جدولاً)
db/schema.sql            المخطط نفسه بصيغة SQL للتنفيذ اليدوي
assets/fonts/            خطوط Noto العربية والرموز لتوليد PDF (رخصة OFL)
runbooks/ docs/          الوصفات، JML، ملفات الوكلاء، مواصفات المشروع
scripts/                 create-owner · enable-rls · bundle-mcp (يعمل تلقائياً قبل البناء) · dev/
```

## ملاحظات

- **الأمان:** لا تُرفع ملفات `.env` أبداً. `AUTH_SECRET` يوقّع الجلسات وروابط الوسائط، وتغييره يُخرج جميع المستخدمين.
- **حجم التقارير:** التقرير الكامل لتحقيق ثقيل قد يتجاوز 800 صفحة، و«ملحق نتائج الوحدات» وحده يشغل نحو 500 صفحة. للحصول على ملف أصغر استخدم قالب «بدون ملاحق» أو «تنفيذي مختصر».
- **ملفات PDF المولّدة** تُحفظ في الجدول `report_files` لمدة 90 يوماً (تُجدَّد مع كل توليد جديد) وتبقى قابلة للتنزيل في أي وقت من قائمة «🗂 تقارير PDF محفوظة» داخل صفحة التحقيق وبعد إعادة تسجيل الدخول.
- **الأدوات الداخلية** صفحة `/tools`: تثبيت · إعادة تثبيت · اختبار · تحقّق لكل أداة بلا API (Sherlock, Maigret, …). على Vercel يُعرض الأمر الجاهز لأن نظام الملفات مؤقت؛ التثبيت الفعلي يعمل على خادم دائم.
