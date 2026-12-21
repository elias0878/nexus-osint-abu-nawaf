// كتالوج الأدوات والتقنيات بلا API — 110 أداة في 15 فئة (A–O) مع حالة دمجها في NEXUS.
// المصدر: NEXUS_كتالوج_الأدوات_بلا_API.md (2026-11-26) — منقول بلا حذف.
//
// integration:
//  native    = منفَّذ أصلياً داخل المحرّك (وحدة TypeScript) — يعمل دائماً بلا تثبيت
//  bridge    = جسر CLI: يُشغَّل تلقائياً عبر وحدة external_tools إن كان مثبّتاً (يُكشف آلياً)
//  mcp       = محرك بعيد عبر بروتوكول MCP (وحدة mcp_engine + قسم «المحركات البعيدة»)
//  optional  = يعمل عند ضبط عنوان خدمة ذاتية الاستضافة في الإعدادات
//  reference = مرجع تصميم/رابط خارجي (يحتاج Docker/جلسة/ويب فقط) — موثّق بصدق
//  excluded  = مُستبعد (معطوب/يحتاج حساباً مدفوعاً) — موثّق بسبب الاستبعاد

export type Integration = "native" | "bridge" | "mcp" | "optional" | "reference" | "excluded";

export interface CatalogTool {
  n: number;
  cat: string;
  name: string;
  url: string;
  desc: string;
  install?: string;
  integration: Integration[];
  /** معرّفات وحدات NEXUS التي تنفّذه */
  modules?: string[];
  /** الثغرات التي يعالجها (P-xx / E-xx) */
  fixes?: string[];
  batch?: 1 | 2 | 3;
  /** اسم الأمر للجسر */
  bin?: string;
}

export const CATALOG_CATEGORIES: Record<string, string> = {
  A: "🏆 حزم جاهزة للدمج عالي الأثر",
  B: "🕵️ هوية وأسماء مستخدمين",
  C: "📧 بريد إلكتروني",
  D: "📱 هواتف",
  E: "🌐 نطاقات وبنية تحتية",
  F: "🗃️ أرشيف الويب والروابط التاريخية",
  G: "🔍 بحث ويب بلا مفاتيح",
  H: "📺 وسائط ومنصات محدّدة",
  I: "🖼️ صور ووسائط بصرية",
  J: "🌍 أسماء عربية وتوليفات",
  K: "📡 مراقبة وتغيّر",
  L: "🕸️ رسوم وتحليل شبكة",
  M: "🔌 خوادم MCP إعداد صفري",
  N: "💻 استخبارات GitHub/الشيفرة",
  O: "🧰 إطار شامل وأدوات مساعدة",
};

export const INTEGRATION_LABELS: Record<Integration, { t: string; c: string }> = {
  native: { t: "مدمج أصلياً", c: "text-emerald-300 bg-emerald-500/10 ring-emerald-500/30" },
  bridge: { t: "جسر CLI", c: "text-cyan-300 bg-cyan-500/10 ring-cyan-500/30" },
  mcp: { t: "محرك MCP", c: "text-violet-300 bg-violet-500/10 ring-violet-500/30" },
  optional: { t: "خدمة اختيارية", c: "text-amber-300 bg-amber-500/10 ring-amber-500/30" },
  reference: { t: "مرجع", c: "text-slate-300 bg-slate-500/10 ring-slate-500/30" },
  excluded: { t: "مُستبعد", c: "text-rose-300 bg-rose-500/10 ring-rose-500/30" },
};

const T = (
  n: number,
  cat: string,
  name: string,
  url: string,
  desc: string,
  integration: Integration[],
  extra: Partial<CatalogTool> = {},
): CatalogTool => ({ n, cat, name, url, desc, integration, ...extra });

export const CATALOG: CatalogTool[] = [
  // A
  T(1, "A", "OsintHunter", "https://github.com/letox4/OsintHunter", "49 وحدة · 400+ موقع بلا مفاتيح · رسم حيّ + درجة ثقة 0-100 + عائلات الأسماء المستعارة + خط زمني + تقرير HTML/PDF", ["native", "reference"], { modules: ["alias_families", "graph_analytics"], fixes: ["P-09", "E-04", "P-27", "P-26"], batch: 2, install: "git clone" }),
  T(2, "A", "blackbird", "https://github.com/blackbird-app/blackbird", "username + email عبر 600+ منصة (قائمة WhatsMyName) · PDF/CSV/JSON · فلترة NSFW", ["native", "bridge"], { modules: ["wmn_enum", "external_tools"], fixes: ["P-14"], batch: 1, install: "pip install blackbird-osint", bin: "blackbird" }),
  T(3, "A", "Maigret", "https://github.com/nittey/OSINT_maigret", "3000+ موقع · تحليل صفحات الملفات · بحث تعاودي · كشف CAPTCHA", ["bridge"], { modules: ["external_tools"], fixes: ["P-06"], batch: 1, install: "pip install maigret", bin: "maigret" }),
  T(4, "A", "osint-toolbox-mcp", "https://github.com/renkagod/osint-toolbox-mcp", "MCP واحد: Sherlock · Maigret · Holehe · GHunt · theHarvester · SpiderFoot · Blackbird · PhoneInfoga · ExifTool", ["mcp", "reference"], { modules: ["mcp_engine"], fixes: ["P-12"], install: "docker run -i --rm ghcr.io/renkagod/osint-toolbox-mcp" }),
  T(5, "A", "osint-mcp-server (badchars)", "https://github.com/badchars/osint-mcp-server", "37 أداة/12 مصدراً — 21 بلا مفاتيح (DNS · RDAP · crt.sh · GeoIP · BGP · Wayback · HackerTarget · M365)", ["mcp"], { modules: ["mcp_engine"], fixes: ["P-12"], batch: 1, install: "npx osint-mcp-server" }),
  // B
  T(6, "B", "sherlock", "https://github.com/sherlock-project/sherlock", "مئات المنصات، الأوسع شهرة، CSV/JSON", ["bridge"], { modules: ["external_tools"], install: "pip install sherlock-project", bin: "sherlock" }),
  T(7, "B", "Social-Analyzer", "https://github.com/owasp-social-analyzer", "API/CLI/web · 1000+ موقع", ["reference"], { install: "npm i social-analyzer" }),
  T(8, "B", "Snoop", "https://github.com/snoophunter/snoop", "4000+ موقع للألقاب", ["reference"]),
  T(9, "B", "Nexfil", "https://github.com/megadose/nexfil", "بحث ملفات بالـusername", ["reference"]),
  T(10, "B", "socialscan", "https://github.com/socialscan/socialscan", "فحص بريد/اسم مستخدم بدقة عبر المنصات", ["bridge"], { modules: ["external_tools"], install: "pip install socialscan", bin: "socialscan" }),
  T(11, "B", "WhatsMyName", "https://github.com/whats-my-name-project/whats-my-name", "قائمة المجتمع (wmn-data.json) — تُحمَّل حيّة وتُفحص أصلياً", ["native"], { modules: ["wmn_enum"], batch: 1 }),
  T(12, "B", "Profil3r", "https://github.com/ProspectPyxis/profil3r", "بحث ملفات تلقائي متعدد المنصات", ["reference"]),
  T(13, "B", "UserRecon", "https://github.com/zeddeddie/UserRecon", "75+ شبكة اجتماعية", ["reference"]),
  T(14, "B", "Wiwok", "https://github.com/osintshifu/awesome-osint-repos", "usernames, emails, phones, names بلا مفاتيح إلزامية", ["reference"]),
  T(15, "B", "OSINT AI Agent", "https://github.com/osintshifu/awesome-osint-repos", "منسّق Holehe+Sherlock+GHunt (يحاكي بنية NEXUS)", ["reference"]),
  T(16, "B", "Trace", "https://github.com/osintshifu/awesome-osint-repos", "600+ منصة + كشف تسريبات + تقييم مخاطر AI", ["reference"]),
  T(17, "B", "Datasploit", "https://github.com/infobybit/datasploit", "username/بريد/نطاق متعدد التقنيات", ["reference"]),
  T(18, "B", "Bellingcat Name Variant Search", "https://bellingcat.github.io/name-variant-search/", "توليف تهجئات وتوليفات الأسماء + روابط بحث جاهزة", ["native"], { modules: ["name_variants"], fixes: ["E-04"] }),
  T(19, "B", "NAMINT", "https://seintpl.github.io/NAMINT/", "توليف أسماء → أسماء مستخدمين وبريديات", ["native"], { modules: ["name_variants"] }),
  T(20, "B", "Blackbird ويب", "https://cranefomo.github.io/blackbird/", "تشغيل على GitHub Actions بلا تثبيت", ["reference"]),
  T(21, "B", "AccountFinder", "https://alternativeto.net/software/osint-industries/?license=free", "بريد → 170+ خدمة في <15 ثانية (freemium)", ["reference"]),
  T(22, "B", "Epieos", "https://epieos.com/", "بحث بريد (Google/Gaia) — رابط تحقق يدوي في وحدة البريد", ["reference"], { modules: ["holehe_email"] }),
  T(23, "B", "GHunt", "https://github.com/mxrch/GHunt", "استخبارات حسابات Google — يحتاج جلسة محلية", ["reference"]),
  T(24, "B", "Prying Deep", "https://alternativeto.net/software/osint-industries/?license=free", "بديل حزمي Docker", ["reference"]),
  T(25, "B", "Usersearch.org", "https://usersearch.com/", "username/بريد/هاتف/صورة عبر 3000+ موقع (ويب)", ["reference"], { modules: ["wmn_enum"] }),
  T(26, "B", "Search4Faces", "https://search4faces.com/", "بحث عكسي بالوجوه — رابط في تحليل الصورة", ["reference"], { modules: ["image_forensics"] }),
  T(27, "B", "SearXNG", "https://github.com/searxng/searxng", "محرك تجميعي ذاتي الاستضافة — يُستخدم إن ضُبط SEARXNG_URL", ["optional"], { modules: ["ddg_search"], install: "docker run searxng/searxng" }),
  T(28, "B", "otlite", "https://osintverse.com/otlite", "مُثبّت موحّد لأدوات كثيرة بأمر واحد", ["reference"]),
  // C
  T(29, "C", "Holehe", "https://github.com/megadose/holehe", "بريد ← حسابات في ~120 موقع عبر «نسيت كلمة المرور»", ["native", "bridge"], { modules: ["holehe_email", "external_tools"], batch: 1, install: "pip install holehe", bin: "holehe" }),
  T(30, "C", "Mailcat", "https://github.com/jwong93/mailcat", "بريد محتمل من username (مزوّدون شائعون)", ["native"], { modules: ["wmn_enum"] }),
  T(31, "C", "mosint", "https://github.com/ospfranco/mosint", "بريد OSINT تلقائي متعدد الوحدات", ["reference"]),
  T(32, "C", "h8mail", "https://github.com/khast3x/h8mail", "بحث بريد/تسريبات محلياً", ["reference"]),
  T(33, "C", "EmailPermutator+", "https://github.com/evonide/emailpermutator", "توليد تباديل البريد (first.last…)", ["native"], { modules: ["name_variants"] }),
  T(34, "C", "OpenLeads", "https://github.com/xmejl/openleads", "بريد عمل مع تصنيف found/pattern/guessed بلا مفاتيح", ["native"], { modules: ["name_variants"], batch: 3 }),
  T(35, "C", "Crosslinked", "https://github.com/m8r0wn/crosslinked", "أسماء موظفين ← توليد بريد مؤسسي", ["reference"]),
  T(36, "C", "GitLeak", "https://github.com/jivoi/awesome-osint", "بريد مخفي + مناطق زمنية للـcommits من .patch", ["native"], { modules: ["github_patch"] }),
  // D
  T(37, "D", "PhoneInfoga", "https://github.com/sundowndev/phoneinfoga", "تحقق E.164 + حامل/نوع خط/بلد + ماسحات بلا مفتاح (local, googlesearch, OVH)", ["native", "bridge"], { modules: ["phone_scan", "external_tools"], batch: 1, install: "go install github.com/sundowndev/phoneinfoga/v2@latest", bin: "phoneinfoga" }),
  T(38, "D", "Ignorant", "https://maxintel.org/osint-tools.html", "فحص تسجيل حسابات بالهاتف عبر منصات", ["bridge"], { modules: ["external_tools"], install: "pip install ignorant", bin: "ignorant" }),
  T(39, "D", "email2phonenumber", "https://github.com/megadose/email2phonenumber", "بريد ← رقم هاتف", ["reference"]),
  // E
  T(40, "E", "digga", "https://github.com/Fariacool/digga", "DNS + RDAP + WHOIS + نطاقات فرعية + ASN + شهادات", ["native"], { modules: ["domain_intel", "subdomain_passive"], batch: 3 }),
  T(41, "E", "internetdb_lookup", "https://github.com/HackfutSecRoot/internetdb_lookup", "Shodan InternetDB بلا مفتاح: منافذ/وسوم/CPE/CVE + crt.sh", ["native"], { modules: ["ip_intel", "subdomain_passive"] }),
  T(42, "E", "Subdomain-port-scanner-passive", "https://github.com/ahmadscience/Subdomain-port-scanner-passive", "9 مصادر مجانية متوازية + InternetDB — سلبي بالكامل", ["native"], { modules: ["subdomain_passive"] }),
  T(43, "E", "theHarvester", "https://github.com/laramies/theHarvester", "بريد + نطاقات فرعية من 30+ مصدر", ["native", "bridge"], { modules: ["subdomain_passive", "external_tools"], batch: 3, install: "pip install theHarvester", bin: "theHarvester" }),
  T(44, "E", "subfinder", "https://github.com/projectdiscovery/subfinder", "نطاقات فرعية سلبية", ["native", "bridge"], { modules: ["subdomain_passive", "external_tools"], batch: 3, install: "go install github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest", bin: "subfinder" }),
  T(45, "E", "dnstwist", "https://github.com/elceef/dnstwist", "تمويه نطاقات/typosquatting", ["native", "bridge"], { modules: ["typosquat", "external_tools"], install: "pip install dnstwist", bin: "dnstwist" }),
  T(46, "E", "CC.LA", "https://github.com/jivoi/awesome-osint", "WHOIS/RDAP/DNS/IP/تاريخ NS — بلا تسجيل", ["reference"]),
  T(47, "E", "Validin", "https://github.com/jivoi/awesome-osint", "DNS تاريخي مجاناً", ["reference"]),
  T(48, "E", "Domain Intelligence", "https://github.com/jivoi/awesome-osint", "DNS+WHOIS+SSL+نطاقات فرعية+SPF/DMARC بنداء واحد", ["native"], { modules: ["domain_intel"] }),
  T(49, "E", "Domain Hunter", "https://github.com/jivoi/awesome-osint", "تحقق RDAP مباشرة، 148 TLD", ["native"], { modules: ["domain_intel", "page_watch"] }),
  // F
  T(50, "F", "waymore", "https://github.com/xnl-h4ck3r/waymore", "روابط + الاستجابات المؤرشفة من Wayback+CommonCrawl+OTX+URLScan", ["native", "bridge"], { modules: ["url_harvest", "archive_content", "external_tools"], batch: 2, install: "pip install waymore", bin: "waymore" }),
  T(51, "F", "gau", "https://github.com/lc/gau", "Wayback+CC+OTX+URLScan بسرعة + JSON", ["native", "bridge"], { modules: ["url_harvest", "external_tools"], batch: 2, install: "go install github.com/lc/gau/v2/cmd/gau@latest", bin: "gau" }),
  T(52, "F", "waybackurls", "https://github.com/tomnomnom/waybackurls", "خطوط أنابيب بلا مفتاح", ["native"], { modules: ["url_harvest"] }),
  T(53, "F", "waybackpack", "https://github.com/maxteil/waybackpack", "كل لقطات URL للتفريق الزمني (diff) — قراءة محتوى اللقطات وفروقاتها", ["native"], { modules: ["page_watch", "archive_content"] }),
  T(54, "F", "waybackpy", "https://github.com/Ridd1kulusC0d3r/waybackmachine", "Availability+CDX+Save Page Now", ["native"], { modules: ["wayback", "archive_deep", "archive_content"] }),
  T(55, "F", "ArchiveBox", "https://github.com/ArchiveBox/ArchiveBox", "أرشفة متعددة المصادر — منطق القراءة مطبّق: Wayback id_ + arquivo.pt + ghostarchive", ["native"], { modules: ["archive_content"] }),
  T(56, "F", "Unfurl", "https://github.com/tomnomnom/unfurl", "تفكيك URL لمكوّنات (عزل مضيف/مسار — P-19)", ["native"], { modules: ["url_harvest"], fixes: ["P-19", "E-04"] }),
  // G
  T(57, "G", "ddgs (duckduckgo-search)", "https://github.com/deedy5/duckduckgo_search", "نص/أخبار/صور/فيديو بلا حساب ولا حصص", ["native"], { modules: ["ddg_search"], batch: 1 }),
  T(58, "G", "LibreX", "https://alternativeto.net/software/sherlock/", "نتائج Google/Qwant بلا تتبّع", ["reference"]),
  T(59, "G", "marginalia / SearXNG instances", "https://alternativeto.net/software/sherlock/", "محركات تجميعية عامة — عبر SEARXNG_URL", ["optional"], { modules: ["ddg_search"] }),
  T(60, "G", "Metabigor", "https://github.com/eva420/Awesome-OSINT-List", "OSINT بلا API key", ["reference"]),
  // H
  T(61, "H", "yt-dlp", "https://github.com/yt-dlp/yt-dlp", "88 حقل metadata/فيديو + تعليقات + نصوص بلا مفتاح", ["native", "bridge"], { modules: ["youtube_deep", "external_tools"], batch: 2, install: "pip install yt-dlp", bin: "yt-dlp" }),
  T(62, "H", "youtube-comment-downloader", "https://github.com/engeneit/youtube-comment-downloader", "تعليقات JSONL بلا Data API — عبر yt-dlp --write-comments", ["bridge"], { modules: ["external_tools"], bin: "yt-dlp" }),
  T(63, "H", "scrapetube", "https://github.com/dermasmid/scrapetube", "قوائم قنوات خفيفة بلا مفتاح", ["native"], { modules: ["youtube_osint", "youtube_deep"] }),
  T(64, "H", "youtube-transcript-api", "https://github.com/jdepoix/youtube-transcript-api", "نصوص/ترجمات الفيديوهات بلا مفتاح", ["native"], { modules: ["youtube_deep"] }),
  T(65, "H", "ماسحات t.me/s/", "https://apify.com/ntriqpro/telegram-channel-osint", "قنوات عامة عبر المعاينة العامة بلا مفتاح ولا رقم", ["native"], { modules: ["telegram_osint"], batch: 2 }),
  T(66, "H", "Telepathy", "https://osintcompass.com/tools/telepathy-community/", "أرشفة قنوات + أعضاء — يحتاج جلسة حساب", ["reference"]),
  T(67, "H", "Instaloader", "https://github.com/instaloader/instaloader", "منشورات/قصص/metadata — مطبّق بلا تسجيل دخول عبر بوابة عارض مجهول + لقطات _sharedData المؤرشفة", ["native"], { modules: ["instagram_osint", "archive_content"] }),
  T(68, "H", "Osintgram", "https://github.com/Datalux/Osintgram", "يحتاج حساب IG أو HikerAPI مدفوع", ["excluded"]),
  T(69, "H", "instagram_monitor", "https://osintverse.com/otlite", "مراقبة تغييرات ملف إنستغرام — سجل المتابعين/المنشورات اليومي + تاريخ السيرة من الأرشيف", ["native"], { modules: ["instagram_osint", "archive_content"] }),
  T(70, "H", "gallery-dl", "https://github.com/mikf/gallery-dl", "تنزيل وسائط شامل — الاستخراج الأصلي للوسائط من الصفحات واللقطات", ["native", "bridge"], { modules: ["web_content", "external_tools"], install: "pip install gallery-dl", bin: "gallery-dl", fixes: ["P-17"] }),
  T(71, "H", "socid-extractor", "https://osintverse.com/otlite", "استخراج معرّفات وبيانات الحساب من الحالة المضمّنة في الصفحات (JSON-LD/NEXT_DATA/_sharedData…)", ["native"], { modules: ["web_content", "archive_content"] }),
  T(72, "H", "reddit via JSON API", "https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp", "Reddit العام .json بلا مفتاح", ["native"], { modules: ["reddit_osint"] }),
  T(73, "H", "Keybase lookup", "https://glama.ai/mcp/servers/fitzypopper/osint-pelican-mcp", "هويات Keybase العامة بلا مفتاح", ["native"], { modules: ["keybase_pgp"] }),
  T(74, "H", "snscrape", "https://github.com/ywchiu/awesome-OSINT", "مُعلَّم مكسور في القوائم — لا يُعتمد", ["excluded"]),
  // I
  T(75, "I", "ExifTool", "https://exiftool.org/", "EXIF·IPTC·GPS لكل الصيغ", ["native", "bridge"], { modules: ["image_forensics", "web_content", "external_tools"], batch: 1, bin: "exiftool", install: "apt install libimage-exiftool-perl", fixes: ["P-17"] }),
  T(76, "I", "ImageHash", "https://github.com/JohannesBuchner/imagehash", "aHash/dHash/pHash للتكرارات القريبة", ["native"], { modules: ["image_forensics", "image_osint"], batch: 1, fixes: ["P-17"] }),
  T(77, "I", "imagededup", "https://github.com/idealo/imagededup", "استرجاع تكرارات بإدراك حسي", ["native"], { modules: ["image_forensics"] }),
  T(78, "I", "Sherloq", "https://github.com/GuidoDiaz/Sherloq", "ELA + ضجيج + استنساخ", ["native"], { modules: ["image_forensics"] }),
  T(79, "I", "CompreFace", "https://github.com/exadel-inc/CompreFace", "كشف/مطابقة وجوه ذاتي الاستضافة REST", ["optional"], { modules: ["image_forensics"], batch: 3, install: "docker compose up (CompreFace)" }),
  T(80, "I", "docTR", "https://github.com/mindee/doctr", "OCR عميق للوثائق", ["reference"]),
  T(81, "I", "TraceLens", "https://github.com/srishtiprajapati22/Tracelens", "EXIF + OCR + كشف صور AI + pHash", ["reference"]),
  T(82, "I", "image-osint", "https://github.com/mr-virus148/image-osint", "EXIF→محركات عكسية + ELA + steghide + بيانات بعد EOI", ["native"], { modules: ["image_forensics"] }),
  // J
  T(83, "J", "arabic-latin-name-variants (Bayanat Labs)", "https://www.bayanatlabs.com/open/arabic-latin-name-variants", "أزواج عربية↔لاتينية CC0 + مُتّجات تهجئة", ["native"], { modules: ["name_variants"], batch: 2 }),
  T(84, "J", "arabic-name-transliterator", "https://github.com/omar-haris/arabic-name-transliterator", "توليف عربي→إنجليزي (قاموس+تخطيطات جهوية)", ["native"], { modules: ["name_variants"] }),
  T(85, "J", "ISM", "https://github.com/SaharCreations/ISM", "إطار ساكنات (Mohammed/Muhammad → MHMD) + ثقة", ["native"], { modules: ["name_variants"] }),
  T(86, "J", "Cookieoil/research-tool", "https://github.com/Cookieoil/research-tool", "كشف خط الكتابة + romanisation عربية + مطابقة صوتية", ["native"], { modules: ["name_variants"] }),
  T(87, "J", "AfricaPEP arabic-transliteration", "https://github.com/PatrickAttankurugu/AfricaPEP/pull/80", "قوالب Mohammed/Muhammad, Abdel/Abdul, El/Al, Kh/Ch", ["native"], { modules: ["name_variants"] }),
  T(88, "J", "Bellingcat tool", "https://bellingcat.github.io/name-variant-search/", "(مذكور #18) يعمل من المتصفح", ["native"], { modules: ["name_variants"] }),
  // K
  T(89, "K", "changedetection.io", "https://github.com/dgtlmoon/changedetection.io", "مراقبة تغييرات صفحات", ["native"], { modules: ["page_watch"], fixes: ["P-26"], batch: 2, install: "pip3 install changedetection.io" }),
  T(90, "K", "github_monitor", "https://github.com/jivoi/awesome-osint", "تتبع تغييرات ملف GitHub", ["native"], { modules: ["page_watch"] }),
  T(91, "K", "Vacato", "https://github.com/jivoi/awesome-osint", "مراقبة حالة نطاقات RDAP", ["native"], { modules: ["page_watch"] }),
  // L
  T(92, "L", "NetworkX", "https://github.com/networkx/networkx", "تمركز، مجتمعات، مسارات + GraphML", ["native"], { modules: ["graph_analytics"], fixes: ["E-04", "P-11"], batch: 3 }),
  T(93, "L", "pyvis", "https://github.com/WestHealth/pyvis", "رسوم تفاعلية HTML مع فلترة — تحسين «الخريطة»", ["native"], { modules: ["graph_analytics"], batch: 3 }),
  T(94, "L", "python-igraph", "https://medium.com/top-python-libraries/top-15-python-tools-for-stunning-network-graphs-0603d26b5c7d", "رسوم ضخمة", ["reference"]),
  T(95, "L", "pnat", "https://github.com/nitinp14920914/pnat", "Eigen/Betweenness + مكوّنات عملاقة + GraphML", ["native"], { modules: ["graph_analytics"] }),
  // M
  T(96, "M", "osint-mcp-server (badchars)", "https://github.com/badchars/osint-mcp-server", "37 أداة · 21 بلا مفتاح", ["mcp"], { modules: ["mcp_engine"], install: "npx osint-mcp-server" }),
  T(97, "M", "osint-toolbox-mcp (renkagod)", "https://github.com/renkagod/osint-toolbox-mcp", "9 كلاسيكيات محلية — أضفه كمحرك MCP مخصص", ["mcp", "reference"], { modules: ["mcp_engine"], install: "docker/uvx" }),
  T(98, "M", "osint-mcp (rjn32s)", "https://github.com/rjn32s/osint-mcp", "26 أداة · 15 بلا مفتاح — أضفه كمحرك MCP مخصص", ["mcp", "reference"], { modules: ["mcp_engine"], install: "uvx osint-mcp" }),
  T(99, "M", "osint-mcp (n5za)", "https://github.com/n5za/osint-mcp", "86 أداة + مخطط أدلة (evidence graph)", ["native", "reference"], { modules: ["graph_analytics"], batch: 3, fixes: ["P-09", "P-28"] }),
  // N
  T(100, "N", "GHNames", "https://github.com/jivoi/awesome-osint", "تاريخ username + بريد + مستودعات محذوفة", ["reference"]),
  T(101, "N", "GitLeak", "https://github.com/jivoi/awesome-osint", "بريد مخفي + مناطق زمنية عبر .patch", ["native"], { modules: ["github_patch"] }),
  T(102, "N", "GithubRecon", "https://github.com/jivoi/awesome-osint", "بحث مستخدم GitHub بالاسم أو البريد", ["native"], { modules: ["github", "email_osint", "name_pivot"] }),
  T(103, "N", "Gitcolombo", "https://github.com/osintshifu/awesome-osint-repos", "أسماء/بريد من تاريخ Git", ["native"], { modules: ["github_patch"] }),
  T(104, "N", "GitRecon", "https://github.com/osintshifu/awesome-osint-repos", "مسح مستودعات مستخدم لتسريبات أسماء/بريد", ["native"], { modules: ["github_patch"] }),
  // O
  T(105, "O", "SpiderFoot", "https://github.com/smicallef/spiderfoot", "200+ module — Docker واحد", ["reference"]),
  T(106, "O", "Recon-ng", "https://github.com/lanmaster53/recon-ng", "إطار وحدات كلاسيكي", ["reference"]),
  T(107, "O", "osint-hub", "https://github.com/topics/phoneinfoga", "واجهة موحّدة: exiftool+blackbird+phoneinfoga+maigret+holehe+theHarvester", ["reference"]),
  T(108, "O", "ContrastAPI", "https://github.com/eva420/Awesome-OSINT-List", "23 أداة مجانية: domain recon · CVE · IP", ["reference"]),
  T(109, "O", "ScanMalware", "https://github.com/eva420/Awesome-OSINT-List", "فحص URL بأرشيف عمومي + favicon/TLSH", ["reference"]),
  T(110, "O", "WhisperBox-transcribe", "https://osintech.substack.com/p/archive-bormaxi8080-osint-timeline-ffd", "تفريغ/ترجمة صوت وفيديو", ["reference"]),
];

/** خارطة الدمج مع ثغرات NEXUS (Prioritized Backlog) — كما وردت + حالة التنفيذ */
export const BACKLOG: { p: string; gap: string; tools: string; done: string }[] = [
  { p: "🔴 1", gap: "E-04 ضجيج بلا هوية", tools: "#1 alias families · #18/#83–87 توليفات · #56 Unfurl + deny-list", done: "alias_families + name_variants + فلتر suggested_by_platform/deny-list" },
  { p: "🔴 2", gap: "P-09 لا إعدادات مثبّتة / P-28 لا تقرير نهائي", tools: "#1 تقرير · #2 --pdf · #99 evidence graph", done: "config_snapshot + PIR + تقرير HTML قابل للطباعة PDF + evidence_graph.json" },
  { p: "🔴 3", gap: "P-12 المحركات البعيدة الفارغة", tools: "#5/#96 npx osint-mcp-server · #4", done: "mcp_engine + قسم محركات حيّ بحالة اتصال وقائمة أدوات" },
  { p: "🟠 4", gap: "P-03/P-11 لا مؤشرات أداء", tools: "#1 KPIs · #92–95 تمركز", done: "شريط تقدّم+ETA + لوحة أداء الوحدات + graph_analytics" },
  { p: "🟠 5", gap: "P-26 لا خط زمني/متابعة", tools: "#89 · #1 · #90", done: "تبويب الخط الزمني + page_watch" },
  { p: "🟠 6", gap: "P-17 وسائط 564 مقابل 0", tools: "#75 · #76 · #70", done: "مصدر أرقام واحد (/metrics) + image_forensics" },
  { p: "🟡 7", gap: "وحدة بحث معتمدة على حصص", tools: "#57 ddgs", done: "ddg_search (نص/أخبار/صور/فيديو)" },
  { p: "🟡 8", gap: "هاتف ضعيف", tools: "#37 PhoneInfoga + #38 Ignorant", done: "phone_scan + جسر CLI" },
  { p: "🟡 9", gap: "بريد محدود", tools: "#29 Holehe · #34 OpenLeads · Gravatar", done: "holehe_email + name_variants(OpenLeads) + Gravatar قائم" },
  { p: "🟡 10", gap: "YouTube/Telegram سطحية", tools: "#61–64 yt-dlp · #65 t.me/s/", done: "youtube_deep + telegram_osint قائم" },
  { p: "⚪ 11", gap: "نطاقات/بنية", tools: "#40 · #41 · #42", done: "subdomain_passive (9 مصادر + InternetDB)" },
  { p: "⚪ 12", gap: "أرشيف عميق", tools: "#50 waymore · #53 waybackpack", done: "url_harvest + page_watch (diff أرشيفي)" },
];

export const ADOPTION_BATCHES: { batch: 1 | 2 | 3; title: string; items: string }[] = [
  { batch: 1, title: "الدفعة 1 — فوري", items: "ddgs (#57) · Maigret (#3) · Blackbird (#2) · Holehe (#29) · PhoneInfoga (#37) · ImageHash+ExifTool (#76/#75) · npx osint-mcp-server (#5)" },
  { batch: 2, title: "الدفعة 2 — أسبوع", items: "OsintHunter (#1) · waymore+gau (#50/#51) · yt-dlp (#61) · t.me/s/ (#65) · changedetection.io (#89) · توليفات عربية CC0 (#83)" },
  { batch: 3, title: "الدفعة 3 — أسبوعان", items: "osint-mcp (n5za) evidence graph (#99) · NetworkX+pyvis (#92/#93) · CompreFace (#79) · OpenLeads (#34) · digga (#40) · theHarvester+subfinder (#43/#44)" },
];
