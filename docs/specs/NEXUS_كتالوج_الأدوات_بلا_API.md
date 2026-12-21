# كتالوج الأدوات والتقنيات القوية — بلا API وبلا إعدادات معقدة
### بحث GitHub/إنترنت مُسترشد بمهارات Google Drive المحملة — لتطوير منصة NEXUS OSINT

**التاريخ:** 2026-11-26
**معايير الاختيار (صارمة):** ① لا يحتاج API key ② إعداد = أمر تثبيت واحد (pip/npm/go/docker) ③ مصدر GitHub مفتوح ④ يعالج ثغرة موثّقة في تدقيقَي NEXUS السابقين (P-xx/E-xx)
**المهارات المرجعية المُطبَّقة:** `conducting-external-reconnaissance-with-osint` · `performing-osint-with-spiderfoot` · `performing-ai-driven-osint-correlation` · `analyzing-typosquatting-domains-with-dnstwist` · `analyzing-certificate-transparency-for-phishing` · `analyzing-malicious-url-with-urlscan` · `performing-ip-reputation-analysis-with-shodan` · `building-incident-response-dashboard`

---

## 🏆 A — حزم «جاهزة للدمج» عالي الأثر (أولوية ق 5)

| # | الأداة | لماذا تخص NEXUS | التثبيت |
|---|---|---|---|
| **1** | **[OsintHunter](https://github.com/letox4/OsintHunter)** — 49 وحدة · 400+ موقع · **بلا أي مفاتيح** · رسم بياني حيّ + **درجة ثقة 0-100** + **عائلات الأسماء المستعارة (alias families)** + خط زمني + خريطة + تقرير HTML/PDF + SQLite محلي [1](https://github.com/letox4/OsintHunter) | **يُعالج مباشرة:** ثغرة P-09 (لا خط زمني) · E-04 (ضجيج بلا عائلة هوية) · P-27 (KPIs) · ويعطي «تقرير PDF» يحاكي ملف درايفك القضائي. أقوى مطابقة هيكلية مع NEXUS في البحث كله | `git clone` + تشغيل — يعمل بلا مفاتيح كاملاً [1](https://github.com/letox4/OsintHunter) |
| **2** | **[blackbird](https://github.com/blackbird-app/blackbird)** — ت username + email عبر **600+ منصة** · تصدير **PDF/CSV/JSON** · فلترة NSFW · بلا مفاتيح [1](https://github.com/blackbird-app/blackbird) [5](https://github.com/antoniaci/blackbird) | وحدة «مسح اسم المستخدم» الحالية (140 منصة) تُوسَّع 4× + **تصدير PDF جاهز** (P-14) | `pip install` + `blackbird -u <name> --pdf` [1](https://github.com/blackbird-app/blackbird) |
| **3** | **[Maigret](https://github.com/nittey/OSINT_maigret)** — **3000+ موقع** (500 الأكثر شعبية افتراضياً) · تحليل صفحات الملفات · بحث تعاودي (recursive) · كشف CAPTCHA · بلا مفاتيح [4](https://github.com/nittey/OSINT_maigret) [5](https://usersearch.com/resources/intel-hub/blog/best-osint-tools-2026/) | البديل الأعمق لوحدة username_enum الحالية — بما فيها Tor/I2P — استجابة P-06 (كشف CAPTCHA = تصنيف خطأ صحيح!) | `pip install maigret` [4](https://github.com/nittey/OSINT_maigret) |
| **4** | **[osint-toolbox-mcp](https://github.com/renkagod/osint-toolbox-mcp)** — خادم MCP واحد يشغّل محلياً: **Sherlock · Maigret · Holehe · GHunt · theHarvester · SpiderFoot · Blackbird · PhoneInfoga · ExifTool** — «No API keys, ready-made Docker image» [2](https://github.com/renkagod/osint-toolbox-mcp) | **أسرع مسار لدمج 9 أدوات دفعة واحدة** في NEXUS عبر MCP بدل ربط كل أداة على حدة | `docker run -i --rm ghcr.io/renkagod/osint-toolbox-mcp` [2](https://github.com/renkagod/osint-toolbox-mcp) |
| **5** | **[osint-mcp-server (badchars)](https://github.com/badchars/osint-mcp-server)** — 37 أداة/12 مصدراً، **21 أداة تعمل بلا مفاتيح إطلاقاً** (DNS · RDAP · crt.sh · GeoIP · BGP · Wayback · HackerTarget · M365) · `npx osint-mcp-server` إعداد صفري [1](https://github.com/badchars/osint-mcp-server) | يملأ فجوة «المحركات البعيدة» الفارغة في حوار NEXUS (P-12) فوراً | `npx osint-mcp-server` [1](https://github.com/badchars/osint-mcp-server) |

---

## 🕵️ B — هوية وأسماء مستخدمين (24 أداة)

| # | الأداة | الوصف | المفتاح |
|---|---|---|---|
| 6 | [sherlock](https://github.com/sherlock-project/sherlock) | مئات المنصات، الأوسع شهرة، CSV/JSON | بلا [2](https://alternativeto.net/software/sherlock/) |
| 7 | [Social-Analyzer](https://github.com/owasp-social-analyzer) | API/CLI/web · **1000+ موقع** · 25k نجمة | بلا [5](https://github.com/ywchiu/awesome-OSINT) |
| 8 | [Snoop](https://github.com/snoophunter/snoop) | 4000+ موقع للقاب | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 9 | [Nexfil](https://github.com/megadose/nexfil) | بحث ملفات بالـusername | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 10 | [socialscan](https://github.com/socialscan/socialscan) | فحص بريد/اسم مستخدم بدقة عبر المنصات | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 11 | [WhatsMyName](https://github.com/whats-my-name-project/whats-my-name) | قائمة المجتمع + واجهة ويب whatsmyname.app | بلا [3](https://github.com/yumaheymans/Awesome-OSINT-List) |
| 12 | [Profil3r](https://github.com/ProspectPyxis/profil3r) | بحث ملفات تلقائي متعدد المنصات | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 13 | [UserRecon](https://github.com/zeddeddie/UserRecon) | 75+ شبكة اجتماعية | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 14 | [Wiwok](https://github.com/osintshifu/awesome-osint-repos) | «usernames, emails, phones, names **without mandatory API keys**» (2026) | بلا إلزامي [4](https://github.com/osintshifu/awesome-osint-repos) |
| 15 | [OSINT AI Agent](https://github.com/osintshifu/awesome-osint-repos) | منسّق Holehe+Sherlock+GHunt بذكاء (يحاكي بنية NEXUS) | بلا [4](https://github.com/osintshifu/awesome-osint-repos) |
| 16 | [Trace](https://github.com/osintshifu/awesome-osint-repos) | 600+ منصة + كشف تسريبات + تقييم مخاطر AI | حسب المصدر [4](https://github.com/osintshifu/awesome-osint-repos) |
| 17 | [Datasploit](https://github.com/infobybit/datasploit) | ت_USERNAME/بريد/نطاق متعدد التقنيات | بلا [4](https://github.com/jivoi/awesome-osint) |
| 18 | [Bellingcat Name Variant Search](https://bellingcat.github.io/name-variant-search/) | **توليف تهجئات وتوليفات الأسماء** + روابط بحث جاهزة · نشط 2026 [3](https://github.com/osintshifu/awesome-osint-repos) | بلا — يعمل بلا تثبيت [1](https://www.reddit.com/r/OSINT/comments/15i2te1/name_variant_search_tool_by_bellingcat/) |
| 19 | [NAMINT](https://seintpl.github.io/NAMINT/) | توليف أسماء → أسماء مستخدمين وبريديات | بلا [1](https://www.reddit.com/r/OSINT/comments/15i2te1/name_variant_search_tool_by_bellingcat/) |
| 20 | [Blackbird ويب](https://cranefomo.github.io/blackbird/) | تشغيل على GitHub Actions **بلا تثبيت** | بلا [4](https://cranefomo.github.io/blackbird/) |
| 21 | [AccountFinder](https://alternativeto.net/software/osint-industries/?license=free) | بريد → 170+ خدمة في <15 ثانية | freemium [3](https://alternativeto.net/software/osint-industries/?license=free) |
| 22 | [Epieos](https://alternativeto.net/software/osint-industries/?license=free) | بحث بريد (Google/Gaia) | ويب [3](https://alternativeto.net/software/osint-industries/?license=free) |
| 23 | [GHunt](https://github.com/mxrch/GHunt) | استخبارات حسابات Google (خريطة/تقويم/مستندات) | جلسة محلية [2](https://alternativeto.net/software/sherlock/) |
| 24 | [Prying Deep](https://alternativeto.net/software/osint-industries/?license=free) | بديل حزمي Docker | بلا [3](https://alternativeto.net/software/osint-industries/?license=free) |
| 25 | [Usersearch.org](https://usersearch.com/) | بحث: username/بريد/هاتف/صورة عبر 3000+ موقع (ويب) | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 26 | [Search4Faces](https://usersearch.com/) | بحث عكسي بالوجوه على الشبكات | ويب [2](https://github.com/eva420/Awesome-OSINT-List) |
| 27 | [SearXNG](https://github.com/searxng/searxng) | محرك بحث تجميعي ذاتي الاستضافة (بديل SerpAPI لاحقاً) — Docker وحده | بلا [2](https://alternativeto.net/software/sherlock/) |
| 28 | [otlite](https://osintverse.com/otlite) | «Every open-source OSINT tool. One command» — مُثبّت موحّد لأدوات كثيرة | بلا [3](https://osintverse.com/otlite) |

---

## 📧 C — بريد إلكتروني (8)

| # | الأداة | الوصف | المفتاح |
|---|---|---|---|
| 29 | **[Holehe](https://github.com/megadose/holehe)** | بريد ← حسابات في **~120 موقع** عبر دالة «نسيت كلمة المرور» | بلا [2](https://alternativeto.net/software/sherlock/) |
| 30 | [Mailcat](https://github.com/jwong93/mailcat) | بريد محتمل من username (عملاء بريد شائعون) | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 31 | [mosint](https://github.com/ospfranco/mosint) | بريد OSINT تلقائي متعدد الوحدات | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 32 | [h8mail](https://github.com/khast3x/h8mail) | بحث بريد/تسريبات محلياً | محلي [2](https://github.com/eva420/Awesome-OSINT-List) |
| 33 | [EmailPermutator+](https://github.com/evonide/emailpermutator) | توليد تباديل البريد (first.last…) | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 34 | **[OpenLeads](https://github.com/xmejl/openleads)** | بريد عمل من مصادر عامة (OSM · GitHub · OpenAlex · SEC EDGAR · Wikidata) مع تصنيف **found/pattern/guessed** — «No API keys, runs locally» [1](https://github.com/Samyrrrrrr990/openleads) | بلا [4](https://github.com/jivoi/awesome-osint) |
| 35 | [Crosslinked](https://github.com/m8r0wn/crosslinked) | أسماء موظفين ← توليد بريد مؤسسي | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |
| 36 | [GitLeak](https://github.com/jivoi/awesome-osint) | بريد مخفي + مناطق زمنية للـcommits من .patch | بلا [4](https://github.com/jivoi/awesome-osint) |

> **تقنية مفتاحية (بلا أداة):** بحث **Gravatar عبر MD5 البريد** → صورة/اسم/نبذة عامة فوراً — مُوثّقة كأداة في [osint-pelican-mcp](https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp) [3](https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp) — تنفيذها 10 أسطر Python.

---

## 📱 D — هواتف (3)

| # | الأداة | الوصف | المفتاح |
|---|---|---|---|
| 37 | **[PhoneInfoga](https://github.com/sundowndev/phoneinfoga)** | **16.5k نجمة** · تحقق E.164 + حامل/نوع خط/بلد + ماسحات **بدون مفتاح** (local, googlesearch, OVH) [3](https://osintbench.com/tools/phoneinfoga) [5](https://apify.com/ntriqpro/phoneinfoga-osint) | بلا للماسحات الأساسية [3](https://osintbench.com/tools/phoneinfoga) |
| 38 | [Ignorant](https://maxintel.org/osint-tools.html) | فحص تسجيل حسابات بالهاتف عبر منصات | بلا [4](https://maxintel.org/osint-tools.html) |
| 39 | [email2phonenumber](https://github.com/megadose/email2phonenumber) | بريد ← رقم هاتف | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |

> ملاحظة صدق: PhoneInfoga مُعلَّن «stable but unmaintained» — للماسحات المجانية يبقى صالحاً [4](https://maxintel.org/osint-tools.html).

---

## 🌐 E — نطاقات وبنية تحتية (9)

| # | الأداة | الوصف | المفتاح |
|---|---|---|---|
| 40 | **[digga](https://github.com/Fariacool/digga)** | DNS + RDAP + WHOIS + نطاقات فرعية + ASN + فحص شهادات — «No account required» [1](https://github.com/Fariacool/digga) | بلا [5](https://github.com/jivoi/awesome-osint) |
| 41 | **[internetdb_lookup](https://github.com/HackfutSecRoot/internetdb_lookup)** | **Shodan InternetDB بلا مفتاح**: منافذ/وسوم/CPE/CVE + اكتشاف نطاقات فرعية عبر crt.sh [2](https://github.com/HackfutSecRoot/internetdb_lookup) | بلا تماماً [2](https://github.com/HackfutSecRoot/internetdb_lookup) |
| 42 | [Subdomain-port-scanner-passive](https://github.com/ahmadscience/Subdomain-port-scanner-passive) | 9 مصادر مجانية متوازية (crt.sh · AnubisDB · HackerTarget · OTX · URLScan · Wayback…) + InternetDB — «لا حزم بايت واحدة للهدف» [4](https://github.com/ahmadscience/Subdomain-port-scanner-passive) | بلا [4](https://github.com/ahmadscience/Subdomain-port-scanner-passive) |
| 43 | [theHarvester](https://github.com/laramies/theHarvester) | بريد + نطاقات فرعية من 30+ مصدر (crtsh, certspotter…) [2](https://github.com/Pnwcomputers/ULTIMATE-CYBERSECURITY-MASTER-GUIDE/blob/main/OSINT/OSINT_GUIDE.md) | بلا للمصادر الأساسية [2](https://github.com/Pnwcomputers/ULTIMATE-CYBERSECURITY-MASTER-GUIDE/blob/main/OSINT/OSINT_GUIDE.md) |
| 44 | [subfinder](https://github.com/projectdiscovery/subfinder) | نطاقات فرعية سلبية مصمت [2](https://github.com/Pnwcomputers/ULTIMATE-CYBERSECURITY-MASTER-GUIDE/blob/main/OSINT/OSINT_GUIDE.md) | بلا للمصادر المجانية [2](https://github.com/Pnwcomputers/ULTIMATE-CYBERSECURITY-MASTER-GUIDE/blob/main/OSINT/OSINT_GUIDE.md) |
| 45 | [dnstwist](https://github.com/elceef/dnstwist) | **تمويه نطاقات/typosquatting** — مهارة محمّلة `analyzing-typosquatting-domains-with-dnstwist` | `pip install dnstwist` |
| 46 | [CC.LA](https://github.com/jivoi/awesome-osint) | WHOIS/RDAP/DNS/IP/تاريخ NS/مراقبة — «No sign-up required» [5](https://github.com/jivoi/awesome-osint) | بلا [5](https://github.com/jivoi/awesome-osint) |
| 47 | [Validin](https://github.com/jivoi/awesome-osint) | DNS تاريخي (سوابق) مجاناً [5](https://github.com/jivoi/awesome-osint) | بلا [5](https://github.com/jivoi/awesome-osint) |
| 48 | [Domain Intelligence](https://github.com/jivoi/awesome-osint) | دمج DNS+WHOIS+SSL+نطاقات فرعية+SPF/DMARC بنداء واحد — MIT [5](https://github.com/jivoi/awesome-osint) | طبقة مجانية [5](https://github.com/jivoi/awesome-osint) |
| 49 | [Domain Hunter](https://github.com/jivoi/awesome-osint) | تحقق RDAP من المتصفح مباشرة، 148 TLD، بلا خادم ولا مفتاح [5](https://github.com/jivoi/awesome-osint) | بلا [5](https://github.com/jivoi/awesome-osint) |

---

## 🗃️ F — أرشيف الويب والروابط التاريخية (7)

| # | الأداة | الوصف | المفتاح |
|---|---|---|---|
| 50 | **[waymore](https://github.com/xnl-h4ck3r/waymore)** | روابط **+ تنزيل الاستجابات المؤرشفة** من Wayback+CommonCrawl+OTX+URLScan (وبمفاتيح اختيارية VT/IntelX) — فريد: يتيح **بحثاً داخل المحتوى المحذوف** [3](https://github.com/Ridd1kulusC0d3r/waybackmachine) | بلا للمصادر الأساسية [3](https://github.com/Ridd1kulusC0d3r/waybackmachine) |
| 51 | [gau](https://github.com/lc/gau) | Wayback+CC+OTX+URLScan بسرعة Go + فلاتر + JSON [1](https://maxintel.org/osint-tools.html) | بلا [1](https://maxintel.org/osint-tools.html) |
| 52 | [waybackurls](https://github.com/tomnomnom/waybackurls) | الأنسب لخطوط الأنابيب — «No API key, account, or login» [2](https://waybackurls.com/) | بلا [2](https://waybackurls.com/) |
| 53 | [waybackpack](https://github.com/maxteil/waybackpack) | تنزيل **كل** لقطات URL للتفريق الزمني (diff) [1](https://maxintel.org/osint-tools.html) | بلا [1](https://maxintel.org/osint-tools.html) |
| 54 | [waybackpy](https://github.com/Ridd1kulusC0d3r/waybackmachine) | مكتبة Python: Availability+CDX+Save Page Now — للأتمتة [3](https://github.com/Ridd1kulusC0d3r/waybackmachine) | بلا [3](https://github.com/Ridd1kulusC0d3r/waybackmachine) |
| 55 | [ArchiveBox](https://github.com/ArchiveBox/ArchiveBox) | أرشفة ذاتية متعددة الصيغ (حفظ أدلة NEXUS محلياً) [3](https://github.com/Ridd1kulusC0d3r/waybackmachine) | بلا [3](https://github.com/Ridd1kulusC0d3r/waybackmachine) |
| 56 | [Unfurl](https://github.com/tomnomnom/unfurl) | تفكيك URL إلى مكوّنات تحليلية (تقنيات P-19: عزل مضيف/مسار) [1](https://maxintel.org/osint-tools.html) | بلا [1](https://maxintel.org/osint-tools.html) |

---

## 🔍 G — بحث ويب بلا مفاتيح (4)

| # | الأداة | الوصف | المفتاح |
|---|---|---|---|
| 57 | **[ddgs](https://github.com/deedy5/duckduckgo_search)** (duckduckgo-search) | **نص/أخبار/صور/فيديو** من DuckDuckGo+Bing+Brave+Google+Wikipedia — «No account, no quotas, import and go» [2](https://www.x-cmd.com/install/duckduckgo_search/) | **بلا تماماً** [1](https://github.com/awakenorigins/duckduckgo-search) |
| 58 | [LibreX](https://alternativeto.net/software/sherlock/) | نتائج Google/Qwant/Ahmaia بلا تتبّع | بلا [2](https://alternativeto.net/software/sherlock/) |
| 59 | [marginalia / SearXNG instances](https://alternativeto.net/software/sherlock/) | محركات تجميعية عامة | بلا [2](https://alternativeto.net/software/sherlock/) |
| 60 | [Metabigor](https://github.com/eva420/Awesome-OSINT-List) | «OSINT tools and more **but without API key**» [2](https://github.com/eva420/Awesome-OSINT-List) | بلا [2](https://github.com/eva420/Awesome-OSINT-List) |

> **الأثر على NEXUS:** وحدة «البحث المتقدم» تعتمد SerpAPI/CSE (حصص شهرية). `ddgs` = بديل مجاني غير محدود نسبياً + بحث **صور** يغذّي وحدة تحليل الصور.

---

## 📺 H — وسائط ومنصات محدّدة (12)

### يوتيوب
| # | الأداة | الوصف |
|---|---|---|
| 61 | **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** | **183,794 نجمة** · **88 حقل metadata/فيديو بلا API key** + تعليقات + نصوص [1](https://scrapfly.io/blog/posts/best-open-source-youtube-scrapers) |
| 62 | [youtube-comment-downloader](https://github.com/engeneit/youtube-comment-downloader) | خيوط تعليقات JSONL بلا Data API (1,247 نجمة) [1](https://scrapfly.io/blog/posts/best-open-source-youtube-scrapers) |
| 63 | [scrapetube](https://github.com/dermasmid/scrapetube) | قوائم بحث/قنوات خفيفة بلا مفتاح [1](https://scrapfly.io/blog/posts/best-open-source-youtube-scrapers) |
| 64 | [youtube-transcript-api](https://github.com/jdepoix/youtube-transcript-api) | نصوص/ترجمات الفيديوهات بلا مفتاح [1](https://scrapfly.io/blog/posts/best-open-source-youtube-scrapers) |

### تيليغرام
| # | الأداة | الوصف |
|---|---|---|
| 65 | **ماسحات `t.me/s/`** (مثل [telegram-channel-scraper](https://apify.com/ntriqpro/telegram-channel-osint)) | قنوات عامة: رسوم/مشاهدات/تفاعلات/وسائط — **«No API key or phone number required — uses Telegram's public web preview»** [2](https://apify.com/ntriqpro/telegram-channel-osint) |
| 66 | [Telepathy](https://osintcompass.com/tools/telepathy-community/) | أرشفة قنوات + أعضاء + تحويلات (edge list لـGephi) — 1,235 نجمة، يحتاج جلسة حسابك [2](https://osintcompass.com/tools/telepathy-community/) |

### إنستغرام
| # | الأداة | الوصف |
|---|---|---|
| 67 | [Instaloader](https://github.com/instaloader/instaloader) | 9k-13k نجمة · تنزيل منشورات/قصص/metadata مع JSON sidecars [3](https://osintverse.com/otlite) |
| 68 | [Osintgram](https://github.com/Datalux/Osintgram) | **~16k نجمة** · متابعون/وسائط مُوسمة/هاشتاقات/مقارنة حسابين — ملاحظة صدق: النسخة الكاملة تحتاج حساب IG أو HikerAPI مدفوعاً [5](https://osinttools.io/tools/osintgram/) |
| 69 | [instagram_monitor](https://osintverse.com/otlite) | مراقبة تغييرات ملف إنستغرام (منشورات/متابعون/بايو) بلا مفتاح [3](https://osintverse.com/otlite) |

### عام
| # | الأداة | الوصف |
|---|---|---|
| 70 | [gallery-dl](https://github.com/mikf/gallery-dl) | تنزيل وسائط شامل (كثير من المنصات) — مذكور في قوائم 2026 [1](https://maxintel.org/osint-tools.html) |
| 71 | [socid-extractor](https://osintverse.com/otlite) | استخراج معرّفات SOC من صفحات عامة [3](https://osintverse.com/otlite) |
| 72 | [reddit via JSON API](https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp) | Reddit العام `.json` بلا مفتاح (مُوثّق كأداة MCP) [3](https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp) |
| 73 | [Keybase lookup](https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp) | هويات Keybase العامة بلا مفتاح [3](https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp) |
| 74 | [snscrape](https://github.com/ywchiu/awesome-OSINT) ⚠️ | X/Telegram/Reddit بلا API — **مُعلَّم مكسور/معطوب في القوائم** [5](https://github.com/ywchiu/awesome-OSINT) — لا يُعتمد |

---

## 🖼️ I — صور ووسائط بصرية (8)

| # | الأداة | الوصف | النجوم |
|---|---|---|---|
| 75 | **[ExifTool](https://exiftool.org/)** | قراءة/كتابة EXIF·IPTC·GPS لكل الصيغ — مرجع الصناعة [2](https://github.com/mr-virus148/image-osint) | 5,296 [5](https://github.com/osintshifu/awesome-osint-repos) |
| 76 | **[ImageHash](https://github.com/JohannesBuchner/imagehash)** | **تجزئة إدراكية** (aHash/dHash/pHash) للتكرارات القريبة — يُعالج P-19/P-20 (مطابقة صور الأفاتار عبر المنصات) [1](https://github.com/osintshifu/osint-tradecraft/blob/main/field-guides/digital-media-authenticity-provenance-field-guide.md) | 3,889 [5](https://github.com/osintshifu/awesome-osint-repos) |
| 77 | [imagededup](https://github.com/idealo/imagededup) | استرجاع مرشّح للتكرارات بإدراك حسي [1](https://github.com/osintshifu/osint-tradecraft/blob/main/field-guides/digital-media-authenticity-provenance-field-guide.md) | — |
| 78 | [Sherloq](https://github.com/GuidoDiaz/Sherloq) | ELA + ضجيج + استنساخ + إعادة أخذ عيّنات — تحليل تلاعب محلي [5](https://github.com/osintshifu/awesome-osint-repos) | 3,268 [5](https://github.com/osintshifu/awesome-osint-repos) |
| 79 | **[CompreFace](https://github.com/exadel-inc/CompreFace)** | كشف/مطابقة وجوه ذاتي الاستضافة عبر REST — **بلا سحابة ولا مفتاح** [5](https://github.com/osintshifu/awesome-osint-repos) | 8,433 [5](https://github.com/osintshifu/awesome-osint-repos) |
| 80 | [docTR](https://github.com/mindee/doctr) | OCR عميق للوثائق [5](https://github.com/osintshifu/awesome-osint-repos) | 6,438 [5](https://github.com/osintshifu/awesome-osint-repos) |
| 81 | [TraceLens](https://github.com/srishtiprajapati22/Tracelens) | منصة: EXIF + OCR + كشف صور AI + pHash + **fallback محلي بلا مفتاح** [4](https://github.com/srishtiprajapati22/Tracelens) | — |
| 82 | [image-osint](https://github.com/mr-virus148/image-osint) | سكربت متكامل: EXIF→تحميل→محركات بحث عكسي + ELA + steghide + تجزئات [2](https://github.com/mr-virus148/image-osint) | — |

> تقنية: **steghide + كشف بيانات ملحقة بعد EOI في JPEG** موثّقة ضمن [image-osint](https://github.com/mr-virus148/image-osint) [2](https://github.com/mr-virus148/image-osint) — تُعزّز وحدة «تحليل الصورة» الحالية.

---

## 🌍 J — أسماء عربية وتوليفات (مهمة جداً لأهداف NEXUS) (6)

| # | الأداة | الوصف |
|---|---|---|
| 83 | **[arabic-latin-name-variants](https://www.bayanatlabs.com/open/arabic-latin-name-variants)** (Bayanat Labs) | **مجموعة بيانات CC0**: أزواج أسماء عربية↔لاتينية من Wikidata + مُتّجات تهجئة + مجموعات تجميع + **Benchmark مطابقة أسماء** + كود GitHub/HF — «محمد↔Muhammad↔Mohammed» [2](https://www.bayanatlabs.com/open/arabic-latin-name-variants) |
| 84 | [arabic-name-transliterator](https://github.com/omar-haris/arabic-name-transliterator) | توليف عربي→إنجليزي بدقة (قاموس+حركات+تخطيطات جهوية) [1](https://github.com/omar-haris/arabic-name-transliterator) |
| 85 | [ISM](https://github.com/SaharCreations/ISM) | مطابق **م解釋** لهجتيين لاتينيتين لاسم عربي: قواعد صوتية + إطار ساكنات (`Mohammed/Muhammad → MHMD`) + درجة ثقة [4](https://github.com/SaharCreations/ISM) |
| 86 | [Cookieoil/research-tool](https://github.com/Cookieoil/research-tool) | i18n مدمج: كشف خط كتابة (عربي/هنغول/سيريلى) + **romanisation عربية مدمجة** + ترجمة + بحث منطقي (VK/Weibo/Naver) + فحص عقوبات (OFAC/UN/EU/UK) + مطابقة صوتية jellyfish [3](https://github.com/Cookieoil/research-tool) |
| 87 | [AfricaPEP arabic-transliteration](https://github.com/PatrickAttankurugu/AfricaPEP/pull/80) | قوالب توليفات عربية شائعة (Mohammed/Muhammad, Abdel/Abdul, El/Al, Kh/Ch) — لطبقة توليف NEXUS [5](https://github.com/PatrickAttankurugu/AfricaPEP/pull/80) |
| 88 | [Bellingcat tool](https://bellingcat.github.io/name-variant-search/) | (مذكور #18) — يعمل من المتصفح فوراً [1](https://www.reddit.com/r/OSINT/comments/15i2te1/name_variant_search_tool_by_bellingcat/) |

> **الأثر:** تُعالج P-07/P-04 (مطابقة الهوية) + ملف درايفك الذي بُني على «stem matching» — الآن بمرجع بيانات مفتوح CC0.

---

## 📡 K — مراقبة وتغيّر (3)

| # | الأداة | الوصف |
|---|---|---|
| 89 | **[changedetection.io](https://github.com/dgtlmoon/changedetection.io)** | مراقبة تغييرات صفحات ذاتي الاستضافة: `pip3 install changedetection.io` · XPath/CSS/JSONPath · تنبيهات Telegram/Discord/Email · **مصفوفات ذكاء اصطناعي اختيارية** [1](https://github.com/jianyuyanyu/changedetection.io) [3](https://github.com/devendermahto/changedetection.io) |
| 90 | [github_monitor](https://github.com/jivoi/awesome-osint) | تتبع تغييرات ملف GitHub + تنبيهات + CSV [4](https://github.com/jivoi/awesome-osint) |
| 91 | [Vacato](https://github.com/jivoi/awesome-osint) | مراقبة حالة نطاقات RDAP مع تنبيه [5](https://github.com/jivoi/awesome-osint) |

> يُعالج P-26 (خط زمني/متابعة) — ميزة «المراقبة المستمرة» المفقودة في NEXUS.

---

## 🕸️ L — رسوم وتحليل شبكة (4)

| # | الأداة | الوصف |
|---|---|---|
| 92 | **[NetworkX](https://github.com/networkx/networkx)** | تحليل خالص Python بلا تبعيات ثقيلة: تمركز، مجتمعات، مسارات + تصدير **GraphML** [4](https://casrai.org/guides/networkx) |
| 93 | **[pyvis](https://github.com/WestHealth/pyvis)** | رسوم تفاعلية HTML (قوائم فلترة/اختيار مدمجة) لتحسين «الخريطة» [2](https://osintteam.blog/osint-data-analysis-pyvis-and-networkx-24b00544e212) |
| 94 | [python-igraph](https://medium.com/top-python-libraries/top-15-python-tools-for-stunning-network-graphs-0603d26b5c7d) | أسرع لرسوم ضخمة (مجتمعات/ترميز) [3](https://medium.com/top-python-libraries/top-15-python-tools-for-stunning-network-graphs-0603d26b5c7d) |
| 95 | [pnat](https://github.com/nitinp14920914/pnat) | أدوات رسم جاهزة: تمركز Eigen/Betweenness + استخلاص مكوّنات عملاقة + تصدير GraphML [1](https://github.com/nitinp14920914/pnat) |

> يُعالج E-04/P-11: «العقدة الأنسب مركزياً» = مؤشر ارتباط إضافي لبوابة الصلة.

---

## 🔌 M — خوادم MCP إعداد صفري (4) — للتكامل مع وكلاء NEXUS

| # | الخادم | الأدوات | الأوامر |
|---|---|---|---|
| 96 | [osint-mcp-server (badchars)](https://github.com/badchars/osint-mcp-server) | 37 أداة · **21 بلا مفتاح** · استعلام متوازٍ 8 مصادر [1](https://github.com/badchars/osint-mcp-server) | `npx osint-mcp-server` [1](https://github.com/badchars/osint-mcp-server) |
| 97 | [osint-toolbox-mcp (renkagod)](https://github.com/renkagod/osint-toolbox-mcp) | 9 كلاسيكيات محلية | Docker/uvx [2](https://github.com/renkagod/osint-toolbox-mcp) |
| 98 | [osint-mcp (rjn32s)](https://github.com/rjn32s/osint-mcp) | **26 أداة · 15 بلا مفتاح** · «Single-command» [4](https://github.com/rjn32s/osint-mcp) | `uvx osint-mcp` [4](https://github.com/rjn32s/osint-mcp) |
| 99 | [osint-mcp (n5za)](https://github.com/n5za/osint-mcp) | **86 أداة** + **مخطط أدلة خاص (evidence graph)** + ملفات أشخاص + صور — «Most tools work without an API key» [5](https://github.com/n5za/osint-mcp) | venv + server.py [5](https://github.com/n5za/osint-mcp) |

> الأنسب هيكلياً لـ NEXUS: **#99** لأنه يقدّم *مخطط أدلة مستمر* — يطابق «الشجرة/الخريطة» لديك.

---

## 💻 N — استخبارات GitHub/الشيفرة (5)

| # | الأداة | الوصف |
|---|---|---|
| 100 | [GHNames](https://github.com/jivoi/awesome-osint) | تاريخ username + بريد مرتبط + مستودعات محذوفة [4](https://github.com/jivoi/awesome-osint) |
| 101 | [GitLeak](https://github.com/jivoi/awesome-osint) | بريد مخفي + مناطق زمنية commits عبر .patch [4](https://github.com/jivoi/awesome-osint) |
| 102 | [GithubRecon](https://github.com/jivoi/awesome-osint) | بحث مستخدم GitHub بالاسم أو البريد [4](https://github.com/jivoi/awesome-osint) |
| 103 | [Gitcolombo](https://github.com/osintshifu/awesome-osint-repos) | أسماء/بريد من تاريخ Git + GitHub (102 نجمة) [4](https://github.com/osintshifu/awesome-osint-repos) |
| 104 | [GitRecon](https://github.com/osintshifu/awesome-osint-repos) | مسح مستودعات مستخدم لتسريبات أسماء/بريد [4](https://github.com/osintshifu/awesome-osint-repos) |

> تعزّز وحدتي `dev_profiles` و`dev_deep` الحاليتين (7 أرقام صفرية كانت في 312).

---

## 🧰 O — إطار شامل وأدوات مساعدة (6)

| # | الأداة | الوصف |
|---|---|---|
| 105 | [SpiderFoot](https://github.com/smicallef/spiderfoot) | **200+ module** — مهارة محمّلة `performing-osint-with-spiderfoot` · Docker واحد · كثير من الوحدات بلا مفتاح |
| 106 | [Recon-ng](https://github.com/lanmaster53/recon-ng) | إطار وحدات كلاسيكي (مرجع مهارة الاستطلاع) |
| 107 | [osint-hub](https://github.com/topics/phoneinfoga) | واجهة موحّدة: exiftool+blackbird+phoneinfoga+maigret+holehe+theHarvester+whois-rdap [1](https://github.com/topics/phoneinfoga) |
| 108 | [ContrastAPI](https://github.com/eva420/Awesome-OSINT-List) | 23 أداة مجانية بلا مفتاح: domain recon · CVE · IP · subdomains [2](https://github.com/eva420/Awesome-OSINT-List) |
| 109 | [ScanMalware](https://github.com/eva420/Awesome-OSINT-List) | فحص URL بأرشيف عمومي + بصمات favicon/TLSH — «No account or API key» [2](https://github.com/eva420/Awesome-OSINT-List) |
| 110 | [WhisperBox-transcribe](https://osintech.substack.com/p/archive-bormaxi8080-osint-timeline-ffd) | تفريغ/ترجمة صوت وفيديو (Bellingcat) — لو أُضيف وحدة وسائط صوتية [4](https://osintech.substack.com/p/archive-bormaxi8080-osint-timeline-ffd) |

---

## ⚡ خارطة الدمج مع ثغرات NEXUS (Prioritized Backlog)

| الأولوية | الثغرة (من التدقيق السابق) | الأداة/الأدوات الحلّ |
|---|---|---|
| 🔴 1 | **E-04 ضجيج بلا هوية** (بريد kick.com، مشاهير TikTok) | #1 OsintHunter alias families · #18/#83–87 توليفات الأسماء · #56 Unfurl لعزل المضيف + deny-list |
| 🔴 2 | **P-09 لا إعدادات مثبّتة / P-28 لا تقرير نهائي** | #1 تقرير HTML/PDF · #2 Blackbird `--pdf` · #99 evidence graph |
| 🔴 3 | **P-12 المحركات البعيدة الفارغة** | #5/#96 `npx osint-mcp-server` (21 أداة فورية) · #4 toolbox-MCP |
| 🟠 4 | **P-03/P-11 لا مؤشرات أداء** | #1 لوحة KPIs جاهزة · #92–95 تحليل تمركز الشجرة |
| 🟠 5 | **P-26 لا خط زمني/متابعة** | #89 changedetection.io · #1 timeline · #90 github_monitor |
| 🟠 6 | **P-17 وسائط 564 مقابل 0** | #75 ExifTool · #76 ImageHash · #70 gallery-dl |
| 🟡 7 | وحدة بحث معتمدة على حصص | #57 ddgs (بديل بلا مفتاح + صور) |
| 🟡 8 | هاتف: وحدة Phone Intelligence ضعيفة | #37 PhoneInfoga + #38 Ignorant |
| 🟡 9 | بريد: تحليل داخلي محدود | #29 Holehe · #34 OpenLeads · تقنية Gravatar |
| 🟡 10 | YouTube/Telegram سطحية | #61–64 yt-dlp طبقة كاملة · #65 t.me/s/ |
| ⚪ 11 | نطاقات/بنية | #40 digga · #41 InternetDB · #42 ماسح سلبي 9 مصادر |
| ⚪ 12 | أرشيف عميق | #50 waymore (استجابات!) · #53 waybackpack (diff) |

---

## 📊 ملخص الأرقام

| البند | العدد |
|---|---|
| أداة/تقنية موثّقة برابط | **110** |
| تعمل **بلا API key إطلاقاً** | **~95%** (المستثناة: Osintgram/HikerAPI، Telepathy جلسة، خيارات اختيارية) |
| جولات بحث إنترنت/GitHub | 8 |
| فئات التكامل | 15 فئة |
| ثغرات NEXUS المُعالَجة | 12 من ثغرات التدقيق السابق |
| أوامر تثبيت بسطر واحد | 60+ (`pip`/`npx`/`uvx`/`docker`) |

---

## 🚀 خطة التبني في 3 دفعات

**الدفعة 1 — فوري (يوم واحد، بلا تعقيد):**
`ddgs` (#57) · `Maigret` (#3) · `Blackbird` (#2) · `Holehe` (#29) · `PhoneInfoga` (#37) · `ImageHash`+`ExifTool` (#76/#75) · `npx osint-mcp-server` (#5) لسدّ فجوة المحركات

**الدفعة 2 — أسبوع:**
`OsintHunter` كمرجع تصميم/دمج (#1) · `waymore`+`gau` (#50/#51) · `yt-dlp` طبقة يوتيوب (#61) · `t.me/s/` scraper (#65) · `changedetection.io` (#89) · مجموعة توليفات عربية CC0 (#83)

**الدفعة 3 — أسبوعان:**
`osint-mcp (n5za)` evidence graph (#99) · `NetworkX+pyvis` لتحليل الخريطة (#92/#93) · `CompreFace` مطابقة وجوه محلي (#79) · `OpenLeads` (#34) · `digga` (#40) · `theHarvester`+`subfinder` (#43/#44)

---

*كل الأدوات مُختارة من بحث حيّ على GitHub/الإنترنت (8 جولات) + قوائم Awesome OSINT المحدّثة 2026، ومُصفّاة بمعايير «بلا API · بسطر واحد · يعالج ثغرة NEXUS موثّقة». المهارات المحملة وظفت كإطار منهجي: الاستطلاع السلبي، ارتباط OSINT بالذكاء الاصطناعي، وتحليل الشبكات.*
