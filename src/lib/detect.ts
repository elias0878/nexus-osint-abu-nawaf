// منطق مشترك (عميل + خادم): تحليل الأهداف، كشف النوع، وتصنيف روابط الحسابات وتوحيد الصور.
import { parsePhoneNumberFromString } from "libphonenumber-js/min";

export const ENTITY_TYPES = [
  "username",
  "email",
  "phone",
  "domain",
  "url",
  "ip",
  "x_account",
  "tiktok_account",
  "github_account",
  "instagram_account",
  "telegram_account",
  "facebook_account",
  "youtube_channel",
  "bluesky_account",
  "mastodon_account",
  "steam_account",
  "account",
  "name",
  "location",
  "image",
  "crypto",
  "keyword",
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const TYPE_LABELS: Record<string, string> = {
  username: "اسم مستخدم",
  email: "بريد",
  phone: "هاتف",
  domain: "نطاق",
  url: "رابط",
  ip: "IP",
  x_account: "حساب X",
  tiktok_account: "حساب TikTok",
  github_account: "حساب GitHub",
  instagram_account: "حساب Instagram",
  telegram_account: "حساب Telegram",
  facebook_account: "حساب Facebook",
  youtube_channel: "قناة YouTube",
  bluesky_account: "حساب Bluesky",
  mastodon_account: "حساب Mastodon",
  steam_account: "حساب Steam",
  account: "حساب",
  name: "اسم",
  location: "موقع",
  image: "صورة",
  crypto: "عملة رقمية / Web3",
  keyword: "كلمة مفتاحية",
};

export const TYPE_COLORS: Record<string, string> = {
  username: "#22d3ee",
  email: "#f59e0b",
  phone: "#84cc16",
  domain: "#a78bfa",
  url: "#64748b",
  ip: "#f472b6",
  x_account: "#e2e8f0",
  tiktok_account: "#fb7185",
  github_account: "#94a3b8",
  instagram_account: "#e879f9",
  telegram_account: "#38bdf8",
  facebook_account: "#60a5fa",
  youtube_channel: "#f87171",
  bluesky_account: "#0ea5e9",
  mastodon_account: "#818cf8",
  steam_account: "#64748b",
  account: "#38bdf8",
  name: "#facc15",
  location: "#34d399",
  image: "#c084fc",
  crypto: "#fb923c",
  keyword: "#9ca3af",
};

export const TYPE_ICONS: Record<string, string> = {
  username: "👤",
  email: "✉",
  phone: "☎",
  domain: "🌐",
  url: "🔗",
  ip: "📡",
  x_account: "𝕏",
  tiktok_account: "♪",
  github_account: "⌥",
  instagram_account: "◎",
  telegram_account: "✈",
  facebook_account: "ƒ",
  youtube_channel: "▶",
  bluesky_account: "☁",
  mastodon_account: "🐘",
  steam_account: "♨",
  account: "◉",
  name: "🪪",
  location: "📍",
  image: "🖼",
  crypto: "₿",
  keyword: "#",
};

/** أنواع الحسابات المنصّية */
export const ACCOUNT_TYPES = new Set<string>([
  "x_account",
  "tiktok_account",
  "github_account",
  "instagram_account",
  "telegram_account",
  "facebook_account",
  "youtube_channel",
  "bluesky_account",
  "mastodon_account",
  "steam_account",
  "account",
]);

/** منصات تجميع الروابط الشخصية (Link-in-Bio) — عالية القيمة جداً في ربط الهويات */
export const LINKHUB_PLATFORMS = new Set([
  "linktree",
  "beacons",
  "biolink",
  "soloto",
  "lnkbio",
  "bento",
  "aboutme",
  "campsite",
  "taplink",
  "allmylinks",
  "carrd",
  "litlink",
  "heylink",
  "directme",
]);

export interface UrlClass {
  platform: string;
  type: EntityType;
  handle: string;
  /** القيمة المعيارية للكيان: المعرّف للحسابات المصنّفة، والرابط للحسابات العامة (account) */
  value: string;
  url: string;
  linkHub?: boolean;
}

interface UrlRule {
  re: RegExp;
  platform: string;
  type: EntityType;
  bad?: RegExp;
  linkHub?: boolean;
  url: (h: string) => string;
}

const RULES: UrlRule[] = [
  {
    re: /^(?:https?:\/\/)?(?:www\.|mobile\.|m\.)?(?:twitter|x)\.com\/(?:#!\/)?@?([A-Za-z0-9_]{1,15})(?:[/?#]|$)/i,
    platform: "x",
    type: "x_account",
    bad: /^(home|search|share|intent|i|hashtag|explore|settings|login|signup|messages|notifications|tos|privacy|status|compose|about|en|ar|account|oauth|download|jobs|help|rules|elonmusk_status)$/i,
    url: (h) => `https://x.com/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/@([A-Za-z0-9_.]{2,24})(?:[/?#]|$)/i,
    platform: "tiktok",
    type: "tiktok_account",
    url: (h) => `https://www.tiktok.com/@${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9\-]{1,39})(?:[/?#]|$)/i,
    platform: "github",
    type: "github_account",
    bad: /^(features|about|pricing|login|join|topics|orgs|sponsors|marketplace|explore|settings|collections|trending|enterprise|security|site|apps|readme|customer-stories|team|search|notifications|pulls|issues|new|contact|events|codespaces|copilot|solutions|resources|partners|mobile|skills|mcp|newsletter|education|services|sitemap|git-guides|advisories|account|why-github|open-source|platform|trust-center|signup|blog|status)$/i,
    url: (h) => `https://github.com/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{1,30})(?:[/?#]|$)/i,
    platform: "instagram",
    type: "instagram_account",
    bad: /^(p|reel|reels|explore|accounts|stories|about|developer|legal|direct|tv|web|data|popular|directory|em|challenge|api|graphql|static|scontent|ar|en|lite|threads)$/i,
    url: (h) => `https://www.instagram.com/${h}/`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/(?:s\/)?([A-Za-z0-9_]{4,32})(?:[/?#]|$)/i,
    platform: "telegram",
    type: "telegram_account",
    bad: /^(joinchat|share|addstickers|addlist|proxy|socks|login|iv|c|s|blog|apps|faq|privacy|tos|contact)$/i,
    url: (h) => `https://t.me/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.|m\.|mbasic\.|web\.)?(?:facebook|fb)\.com\/(?:profile\.php\?id=(\d{5,25})|([A-Za-z0-9.\-]{3,60}))(?:[/?#]|$)/i,
    platform: "facebook",
    type: "facebook_account",
    bad: /^(sharer|sharer\.php|share|login|login\.php|recover|checkpoint|r\.php|l\.php|dialog|plugins|tr|policies|help|pages|groups|events|watch|marketplace|gaming|reel|reels|photo|photos|story\.php|permalink\.php|hashtag|public|legal|business|privacy|ads|friends|bookmarks|memories|messages|notifications|settings|images|image|reco|people|search|home|home\.php|video|videos|profile|profile\.php|stories|story|media|ajax|common|connect|composer|places|pg|p|tr|offsite_redirect|fbml|static|rsrc\.php|badges|directory|apps|developers|careers|login_alerts|mobile|lite|whitehat|ads|campaign|v\d+\.\d+)$/i,
    url: (h) => (/^\d+$/.test(h) ? `https://www.facebook.com/profile.php?id=${h}` : `https://www.facebook.com/${h}`),
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(?:@([A-Za-z0-9_.\-]{3,40})|(?:c|user)\/([A-Za-z0-9_.\-]{3,40})|channel\/(UC[A-Za-z0-9_\-]{22}))(?:[/?#]|$)/i,
    platform: "youtube",
    type: "youtube_channel",
    bad: /^(watch|results|feed|playlist|shorts|live|gaming|music|premium|about|t|howyoutubeworks|creators|ads|account|redirect)$/i,
    url: (h) => (h.startsWith("UC") && h.length === 24 ? `https://www.youtube.com/channel/${h}` : `https://www.youtube.com/@${h}`),
  },
  {
    re: /^(?:https?:\/\/)?bsky\.app\/profile\/([A-Za-z0-9.:\-]{3,253})(?:[/?#]|$)/i,
    platform: "bluesky",
    type: "bluesky_account",
    url: (h) => `https://bsky.app/profile/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?steamcommunity\.com\/(?:id|profiles)\/([A-Za-z0-9_\-]{2,40})(?:[/?#]|$)/i,
    platform: "steam",
    type: "steam_account",
    url: (h) => (/^\d{17}$/.test(h) ? `https://steamcommunity.com/profiles/${h}` : `https://steamcommunity.com/id/${h}`),
  },
  // Link-in-Bio Hubs
  {
    re: /^(?:https?:\/\/)?(?:www\.)?linktr\.ee\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "linktree",
    type: "account",
    linkHub: true,
    bad: /^(s|blog|help|login|register|admin|marketplace|discover|pricing|about|privacy|terms|cookie)$/i,
    url: (h) => `https://linktr.ee/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?beacons\.ai\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "beacons",
    type: "account",
    linkHub: true,
    bad: /^(i|home|pricing|login|signup|blog|about|terms|privacy)$/i,
    url: (h) => `https://beacons.ai/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?bento\.me\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "bento",
    type: "account",
    linkHub: true,
    bad: /^(home|login|signup|explore|about|privacy)$/i,
    url: (h) => `https://bento.me/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?bio\.link\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "biolink",
    type: "account",
    linkHub: true,
    bad: /^(login|signup|pricing|privacy|terms)$/i,
    url: (h) => `https://bio.link/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?solo\.to\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "soloto",
    type: "account",
    linkHub: true,
    bad: /^(login|register|pricing|brand|portals|privacy|terms)$/i,
    url: (h) => `https://solo.to/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?lnk\.bio\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "lnkbio",
    type: "account",
    linkHub: true,
    bad: /^(login|signup|agency|pricing|about|privacy)$/i,
    url: (h) => `https://lnk.bio/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?about\.me\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "aboutme",
    type: "account",
    linkHub: true,
    bad: /^(features|pricing|login|signup|pro|privacy|terms)$/i,
    url: (h) => `https://about.me/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?allmylinks\.com\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "allmylinks",
    type: "account",
    linkHub: true,
    bad: /^(login|register|terms|privacy|contact)$/i,
    url: (h) => `https://allmylinks.com/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?campsite\.bio\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "campsite",
    type: "account",
    linkHub: true,
    bad: /^(login|signup|pricing|features|blog)$/i,
    url: (h) => `https://campsite.bio/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?taplink\.cc\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "taplink",
    type: "account",
    linkHub: true,
    bad: /^(en|ru|tariffs|login|auth)$/i,
    url: (h) => `https://taplink.cc/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?([A-Za-z0-9\-]{2,40})\.carrd\.co(?:\/)?(?:[?#]|$)/i,
    platform: "carrd",
    type: "account",
    linkHub: true,
    bad: /^(www|app|auth|pro|try|build)$/i,
    url: (h) => `https://${h.toLowerCase()}.carrd.co`,
  },
  // مجتمعات ومنصات مطوّرين
  {
    re: /^(?:https?:\/\/)?(?:www\.|old\.)?reddit\.com\/(?:u|user)\/([A-Za-z0-9_\-]{3,20})(?:[/?#]|$)/i,
    platform: "reddit",
    type: "account",
    url: (h) => `https://www.reddit.com/user/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([A-Za-z0-9_\-%]{3,100})(?:[/?#]|$)/i,
    platform: "linkedin",
    type: "account",
    url: (h) => `https://www.linkedin.com/in/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?keybase\.io\/([A-Za-z0-9_]{2,16})(?:[/?#]|$)/i,
    platform: "keybase",
    type: "account",
    bad: /^(download|docs|blog|jobs|team|encrypt|verify|sign|_)$/i,
    url: (h) => `https://keybase.io/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?gitlab\.com\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "gitlab",
    type: "account",
    bad: /^(explore|users|groups|projects|help|about|pricing|sales|security|solutions|topics|gitlab-org|gitlab-com|-)$/i,
    url: (h) => `https://gitlab.com/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?codeberg\.org\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "codeberg",
    type: "account",
    bad: /^(explore|user|org|repo|about|docs|Codeberg|security|api|assets)$/i,
    url: (h) => `https://codeberg.org/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?huggingface\.co\/([A-Za-z0-9_\-]{2,42})(?:[/?#]|$)/i,
    platform: "huggingface",
    type: "account",
    bad: /^(models|datasets|spaces|docs|pricing|login|join|tasks|organizations|blog|posts|papers|collections|chat|enterprise|settings|api)$/i,
    url: (h) => `https://huggingface.co/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?dev\.to\/([A-Za-z0-9_]{2,30})(?:[/?#]|$)/i,
    platform: "devto",
    type: "account",
    bad: /^(t|top|latest|videos|podcasts|tags|about|contact|privacy|terms|enter|new|search|settings|api)$/i,
    url: (h) => `https://dev.to/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?news\.ycombinator\.com\/user\?id=([A-Za-z0-9_\-]{2,20})(?:[&#]|$)/i,
    platform: "hackernews",
    type: "account",
    url: (h) => `https://news.ycombinator.com/user?id=${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?npmjs\.com\/~([A-Za-z0-9_.\-]{2,50})(?:[/?#]|$)/i,
    platform: "npm",
    type: "account",
    url: (h) => `https://www.npmjs.com/~${h}`,
  },
  {
    re: /^(?:https?:\/\/)?crates\.io\/users\/([A-Za-z0-9_\-]{2,40})(?:[/?#]|$)/i,
    platform: "crates",
    type: "account",
    url: (h) => `https://crates.io/users/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?pypi\.org\/user\/([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "pypi",
    type: "account",
    url: (h) => `https://pypi.org/user/${h}/`,
  },
  {
    re: /^(?:https?:\/\/)?orcid\.org\/(\d{4}-\d{4}-\d{4}-\d{3}[0-9X])(?:[/?#]|$)/i,
    platform: "orcid",
    type: "account",
    url: (h) => `https://orcid.org/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.|[a-z]{2}\.)?pinterest\.(?:com|[a-z]{2}|co\.uk|com\.au)\/([A-Za-z0-9_]{3,30})(?:[/?#]|$)/i,
    platform: "pinterest",
    type: "account",
    bad: /^(pin|search|ideas|today|login|business|about|_)$/i,
    url: (h) => `https://www.pinterest.com/${h}/`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?twitch\.tv\/([A-Za-z0-9_]{3,25})(?:[/?#]|$)/i,
    platform: "twitch",
    type: "account",
    bad: /^(directory|videos|settings|login|downloads|p|turbo|jobs|subs|wallet)$/i,
    url: (h) => `https://www.twitch.tv/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?threads\.net\/@([A-Za-z0-9_.]{1,30})(?:[/?#]|$)/i,
    platform: "threads",
    type: "account",
    url: (h) => `https://www.threads.net/@${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?medium\.com\/@([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "medium",
    type: "account",
    url: (h) => `https://medium.com/@${h}`,
  },
  {
    re: /^(?:https?:\/\/)?([A-Za-z0-9\-]{2,40})\.substack\.com(?:\/)?(?:[?#]|$)/i,
    platform: "substack",
    type: "account",
    bad: /^(www|on|support|api|open|substack)$/i,
    url: (h) => `https://${h.toLowerCase()}.substack.com`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?patreon\.com\/(?:c\/)?([A-Za-z0-9_.\-]{2,40})(?:[/?#]|$)/i,
    platform: "patreon",
    type: "account",
    bad: /^(home|login|signup|apps|policy|privacy|terms|about|create|explore|posts)$/i,
    url: (h) => `https://www.patreon.com/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?ko-fi\.com\/([A-Za-z0-9_]{2,40})(?:[/?#]|$)/i,
    platform: "kofi",
    type: "account",
    bad: /^(home|about|gold|account|manage|explore|post|s|i)$/i,
    url: (h) => `https://ko-fi.com/${h}`,
  },
  {
    re: /^(?:https?:\/\/)?(?:www\.)?snapchat\.com\/(?:add\/|@)([A-Za-z0-9._\-]{3,30})(?:[/?#]|$)/i,
    platform: "snapchat",
    type: "account",
    url: (h) => `https://www.snapchat.com/add/${h}`,
  },
  // منصات تُذكر كثيراً في السير ونتائج البحث وكانت تُعامل كرابط عام فلا تتفرّع كحساب
  { re: /^(?:https?:\/\/)?(?:www\.|m\.)?vk\.(?:com|ru)\/([A-Za-z0-9_.]{3,40})(?:[/?#]|$)/i, platform: "vk", type: "account", bad: /^(feed|login|join|away(?:\.php)?|share(?:\.php)?|video|videos|video-?\d+.*|wall-?\d+.*|photo-?\d+.*|album-?\d+.*|topic-?\d+.*|doc-?\d+.*|market.*|music|audio.*|apps?|app\d+.*|search|groups|friends|im|about|help|terms|privacy|dev|jobs|support|business|ads|page-?\d+.*|clip-?\d+.*|images|widget.*|js|css|id0)$/i, url: (h) => `https://vk.com/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.|m\.)?ok\.ru\/profile\/(\d{5,20})(?:[/?#]|$)/i, platform: "ok.ru", type: "account", url: (h) => `https://ok.ru/profile/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.|m\.)?soundcloud\.com\/([A-Za-z0-9_-]{3,40})(?:[/?#]|$)/i, platform: "soundcloud", type: "account", bad: /^(discover|search|stream|upload|you|pages|tags|charts|people|messages|settings|jobs|terms-of-use|imprint|popular|mobile|pro|go|premium|artists|notifications|logout|signin|login|embed|oembed|player)$/i, url: (h) => `https://soundcloud.com/${h}` },
  { re: /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z]{2}\/)?user\/([A-Za-z0-9_.%-]{3,60})(?:[/?#]|$)/i, platform: "spotify", type: "account", bad: /^spotify$/i, url: (h) => `https://open.spotify.com/user/${h}` },
  { re: /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z]{2}\/)?artist\/([A-Za-z0-9]{15,30})(?:[/?#]|$)/i, platform: "spotify_artist", type: "account", url: (h) => `https://open.spotify.com/artist/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?kick\.com\/([A-Za-z0-9_-]{3,30})(?:[/?#]|$)/i, platform: "kick", type: "account", bad: /^(categories|category|browse|following|video|clips|about|community-guidelines|terms-of-service|privacy-policy|dashboard|settings|search|login|signup)$/i, url: (h) => `https://kick.com/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9]{15,40})(?:[/?#]|$)/i, platform: "whatsapp_channel", type: "account", url: (h) => `https://whatsapp.com/channel/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.|ptb\.|canary\.)?discord(?:app)?\.com\/users\/(\d{15,22})(?:[/?#]|$)/i, platform: "discord", type: "account", url: (h) => `https://discord.com/users/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?behance\.net\/([A-Za-z0-9_-]{3,40})(?:[/?#]|$)/i, platform: "behance", type: "account", bad: /^(gallery|search|galleries|joblist|assets|live|blog|collection|moodboard|onboarding|login|hire|for_you|pro|about|misc|dev|adobe)$/i, url: (h) => `https://www.behance.net/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?dribbble\.com\/([A-Za-z0-9_-]{3,40})(?:[/?#]|$)/i, platform: "dribbble", type: "account", bad: /^(shots|search|designers|jobs|hiring|tags|pro|session|signup|about|contact|stories|courses|resources|following|recent|popular|animation|branding|terms|privacy|learn|teams|goods|projects|services)$/i, url: (h) => `https://dribbble.com/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?ask\.fm\/([A-Za-z0-9_]{3,40})(?:[/?#]|$)/i, platform: "askfm", type: "account", bad: /^(login|signup|about|account|trending|search|explore|terms|privacy)$/i, url: (h) => `https://ask.fm/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?tellonym\.me\/([A-Za-z0-9_.]{3,40})(?:[/?#]|$)/i, platform: "tellonym", type: "account", bad: /^(login|signup|about|terms|privacy|settings|explore)$/i, url: (h) => `https://tellonym.me/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?ngl\.link\/([A-Za-z0-9_.]{3,40})(?:[/?#]|$)/i, platform: "ngl", type: "account", bad: /^(p|about|terms|privacy|login|inbox)$/i, url: (h) => `https://ngl.link/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?likee\.video\/@([A-Za-z0-9_.]{3,40})(?:[/?#]|$)/i, platform: "likee", type: "account", url: (h) => `https://likee.video/@${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?wattpad\.com\/user\/([A-Za-z0-9_.-]{3,40})(?:[/?#]|$)/i, platform: "wattpad", type: "account", url: (h) => `https://www.wattpad.com/user/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?last\.fm\/(?:[a-z]{2}\/)?user\/([A-Za-z0-9_-]{2,30})(?:[/?#]|$)/i, platform: "lastfm", type: "account", url: (h) => `https://www.last.fm/user/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?quora\.com\/profile\/([A-Za-z0-9_\-%]{3,60})(?:[/?#]|$)/i, platform: "quora", type: "account", url: (h) => `https://www.quora.com/profile/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?researchgate\.net\/profile\/([A-Za-z0-9_-]{3,60})(?:[/?#]|$)/i, platform: "researchgate", type: "account", url: (h) => `https://www.researchgate.net/profile/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?flickr\.com\/(?:people|photos)\/([A-Za-z0-9_@-]{3,40})(?:[/?#]|$)/i, platform: "flickr", type: "account", bad: /^(tags|search|upload|friends|me)$/i, url: (h) => `https://www.flickr.com/people/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?codepen\.io\/([A-Za-z0-9_-]{2,40})(?:[/?#]|$)/i, platform: "codepen", type: "account", bad: /^(pen|pens|trending|search|topic|collection|collections|challenges|spark|features|pro|login|accounts|support|about|dashboard|your-work|team|embed|projects|posts)$/i, url: (h) => `https://codepen.io/${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?substack\.com\/@([A-Za-z0-9_-]{2,40})(?:[/?#]|$)/i, platform: "substack", type: "account", url: (h) => `https://substack.com/@${h}` },
  { re: /^(?:https?:\/\/)?(?:www\.)?deviantart\.com\/([A-Za-z0-9-]{3,30})(?:[/?#]|$)/i, platform: "deviantart", type: "account", bad: /^(tag|search|popular|watch|daily-deviations|groups|join|about|core-membership|users|topic|developers|submit|studio|settings|art|shop|commissions|team)$/i, url: (h) => `https://www.deviantart.com/${h}` },
  {
    re: /^(?:https?:\/\/)?([A-Za-z0-9.\-]+\.[a-z]{2,})\/@([A-Za-z0-9_]{1,40})(?:[/?#]|$)/i,
    platform: "mastodon",
    type: "mastodon_account",
    url: (h) => `https://${h}`,
  },
];

// خوادم Fediverse لا تستخدم www.* عادةً — ومنصات تجارية تستعمل نمط /@user وليست Mastodon
const NON_MASTODON_EXTRA =
  /^(www\.|m\.)|(^|\.)(snapchat\.com|kwai\.com|vk\.com|ok\.ru|behance\.net|dribbble\.com|tiktok\.com|youtube\.com|medium\.com|threads\.net|pinterest\.[a-z.]+|linktr\.ee|tumblr\.com|soundcloud\.com|spotify\.com|twitch\.tv|reddit\.com|vimeo\.com|dailymotion\.com|kick\.com|trovo\.live|likee\.video|imgur\.com|giphy\.com|deviantart\.com|figma\.com|codepen\.io|notion\.site|about\.me|carrd\.co|beacons\.ai|tellonym\.me|ask\.fm|cash\.app|venmo\.com|onlyfans\.com|fansly\.com|discord\.com|steamcommunity\.com|roblox\.com|chess\.com|duolingo\.com|kofi\.com|ko-fi\.com|patreon\.com|buymeacoffee\.com|gumroad\.com|etsy\.com|ebay\.[a-z.]+|amazon\.[a-z.]+)$/i;

const NON_MASTODON_HOSTS =
  /^(medium\.com|www\.medium\.com|tiktok\.com|www\.tiktok\.com|m\.tiktok\.com|vm\.tiktok\.com|youtube\.com|www\.youtube\.com|m\.youtube\.com|x\.com|twitter\.com|tumblr\.com|substack\.com|threads\.net|www\.threads\.net|instagram\.com|www\.instagram\.com|flipboard\.com|unsplash\.com|www\.unsplash\.com|replit\.com|glitch\.com|hashnode\.com|observablehq\.com|producthunt\.com|www\.producthunt\.com|gamejolt\.com|odysee\.com|teletype\.in|bento\.me)$/i;

/** رابط منشور X/Twitter، لا ملف الحساب. إبقاؤه رابطاً يمنع ترقية صاحب المنشور تلقائياً. */
export function isXPostUrl(input: string): boolean {
  const s = input.trim();
  return /^(?:https?:\/\/)?(?:www\.|mobile\.|m\.)?(?:twitter|x)\.com\/(?:(?:i\/web\/)?[A-Za-z0-9_]{1,15}\/status\/\d+|i\/status\/\d+)(?:[/?#]|$)/i.test(s);
}

/** يصنّف رابطاً (مع/بدون مخطط) إلى حساب منصّة إن أمكن */
export function classifyUrl(input: string): UrlClass | null {
  const s = input.trim();
  if (!s || /\s/.test(s) || isXPostUrl(s)) return null;
  for (const r of RULES) {
    const m = s.match(r.re);
    if (!m) continue;
    if (r.platform === "mastodon") {
      if (NON_MASTODON_HOSTS.test(m[1]) || NON_MASTODON_EXTRA.test(m[1])) continue;
      const handle = `${m[2]}@${m[1].toLowerCase()}`;
      return { platform: "mastodon", type: r.type, handle, value: handle, url: `https://${m[1].toLowerCase()}/@${m[2]}` };
    }
    const handle = m[1] || m[2] || m[3];
    if (!handle) continue;
    if (r.bad && r.bad.test(handle)) continue;
    const url = r.url(handle);
    return {
      platform: r.platform,
      type: r.type,
      handle,
      value: r.type === "account" ? url : handle,
      url,
      linkHub: r.linkHub ?? LINKHUB_PLATFORMS.has(r.platform),
    };
  }
  return null;
}

const EMAIL_RE = /^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,24}$/i;
const FEDIVERSE_RE = /^@([A-Za-z0-9_]{1,40})@([A-Za-z0-9.\-]+\.[A-Za-z]{2,24})$/;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6_RE = /^(?:[A-F0-9]{0,4}:){2,7}[A-F0-9]{0,4}$/i;
const DOMAIN_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9\-]{2,})$/i;
const IMG_EXT = /\.(?:jpe?g|png|gif|webp|bmp|avif|tiff?|heic)(?:[?#].*)?$/i;
const BTC_RE = /^(?:bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;
const ETH_RE = /^0x[a-fA-F0-9]{40}$/;
const ENS_RE = /^[a-z0-9\-]{3,64}\.eth$/i;
const FILE_TLDS = /\.(?:js|mjs|cjs|json|css|scss|html?|php|asp|aspx|jsp|png|jpe?g|gif|webp|svg|ico|txt|md|ts|tsx|jsx|py|rb|go|rs|java|c|cpp|h|exe|dll|so|zip|tar|gz|pdf|doc|docx|xls|xlsx|xml|yml|yaml|toml|ini|log|map|woff2?|ttf|eot|mp3|mp4|webm)$/i;

/** توحيد روابط الصور الشخصية لمنع تكرار نفس الصورة بأحجام مختلفة */
export function canonicalImageUrl(raw: string): string {
  let v = raw.trim().replace(/#.*$/, "");
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  // X / Twitter avatars & media
  v = v.replace(/^(https?:\/\/pbs\.twimg\.com\/profile_images\/[^?]+)_(?:normal|bigger|mini|200x200|400x400)(\.[a-z0-9]+)(?:\?.*)?$/i, "$1$2");
  v = v.replace(/^(https?:\/\/pbs\.twimg\.com\/media\/[A-Za-z0-9_\-]+)\?format=(jpg|jpeg|png|webp)(?:&name=\w+)?$/i, "$1.$2");
  v = v.replace(/^(https?:\/\/pbs\.twimg\.com\/media\/[A-Za-z0-9_\-]+\.[a-z0-9]+)\?name=\w+$/i, "$1");
  // GitHub avatars
  if (/avatars\.githubusercontent\.com/i.test(v)) {
    v = v.replace(/\?v=(\d+)\?s=\d+/, "?v=$1").replace(/([?&])(?:s|size)=\d+&?/gi, "$1").replace(/[?&]$/, "");
  }
  // Gravatar
  if (/gravatar\.com\/avatar\//i.test(v)) {
    const h = v.match(/gravatar\.com\/avatar\/([a-f0-9]{32,64})/i)?.[1];
    if (h) v = `https://www.gravatar.com/avatar/${h.toLowerCase()}?s=512&d=404`;
  }
  try {
    const u = new URL(v);
    u.hostname = u.hostname.toLowerCase();
    return u.toString();
  } catch {
    return v;
  }
}

/** يكشف نوع هدف نصي */
export function detectType(raw: string): EntityType {
  const s = raw.trim();
  if (!s) return "keyword";
  const prefix = s.match(/^(x|twitter|tiktok|github|instagram|telegram|facebook|youtube|bluesky|bsky|mastodon|steam|username|email|phone|domain|ip|name|crypto)\s*:\s*(\S.*)$/i);
  if (prefix) {
    const map: Record<string, EntityType> = {
      x: "x_account",
      twitter: "x_account",
      tiktok: "tiktok_account",
      github: "github_account",
      instagram: "instagram_account",
      telegram: "telegram_account",
      facebook: "facebook_account",
      youtube: "youtube_channel",
      bluesky: "bluesky_account",
      bsky: "bluesky_account",
      mastodon: "mastodon_account",
      steam: "steam_account",
      username: "username",
      email: "email",
      phone: "phone",
      domain: "domain",
      ip: "ip",
      name: "name",
      crypto: "crypto",
    };
    return map[prefix[1].toLowerCase()];
  }
  if (FEDIVERSE_RE.test(s)) return "mastodon_account";
  if (EMAIL_RE.test(s) && !FILE_TLDS.test(s)) return "email";
  if (ETH_RE.test(s) || BTC_RE.test(s) || ENS_RE.test(s)) return "crypto";
  if (IPV4_RE.test(s) || (s.includes(":") && IPV6_RE.test(s))) return "ip";
  const cls = classifyUrl(s);
  if (cls) return cls.type;
  if (/^https?:\/\//i.test(s)) return IMG_EXT.test(s) ? "image" : "url";
  if (/^\+?[\d\s().\-]{7,20}$/.test(s) && s.replace(/\D/g, "").length >= 8) {
    const pn = parsePhoneNumberFromString(s.startsWith("+") ? s : s.startsWith("00") ? `+${s.slice(2)}` : `+${s}`);
    if ((s.startsWith("+") || s.startsWith("00")) && pn?.isValid()) return "phone";
    if (pn && pn.isValid()) return "phone";
  }
  if (s.startsWith("@") && /^@[A-Za-z0-9._]{2,30}$/.test(s)) {
    return /\.bsky\.social$/i.test(s) ? "bluesky_account" : "username";
  }
  if (/^[A-Za-z0-9\-]{3,60}\.bsky\.social$/i.test(s)) return "bluesky_account";
  if (!/\s/.test(s) && s.includes("/") && DOMAIN_RE.test(s.split("/")[0])) return IMG_EXT.test(s) ? "image" : "url";
  if (!/\s/.test(s) && DOMAIN_RE.test(s) && !FILE_TLDS.test(s)) return "domain";
  if (/^[A-Za-z0-9._\-]{3,32}$/.test(s) && /[A-Za-z]/.test(s)) return "username";
  if (/^[\p{L}][\p{L}'.\-]+(?:\s+[\p{L}][\p{L}'.\-]+){1,3}$/u.test(s)) return "name";
  return "keyword";
}

/**
 * P-07: «لماذا صُنّف هكذا؟» — النوع المكتشف + ثقة تقديرية + السبب + بدائل معقولة للتصحيح
 */
export function detectTypeExplained(raw: string): { type: EntityType; confidence: number; reason: string; alternatives: EntityType[] } {
  const s = raw.trim();
  const type = detectType(s);
  const alt = new Set<EntityType>();
  let confidence = 70;
  let reason = "قاعدة عامة";
  if (/^(x|twitter|tiktok|github|instagram|telegram|facebook|youtube|bluesky|bsky|mastodon|steam|username|email|phone|domain|ip|name|crypto)\s*:/i.test(s)) {
    confidence = 99;
    reason = "بادئة صريحة في المدخل (type:value)";
  } else if (type === "email") {
    confidence = 97;
    reason = "صيغة بريد local@domain";
  } else if (type === "ip") {
    confidence = 98;
    reason = "صيغة عنوان IPv4/IPv6";
  } else if (type === "crypto") {
    confidence = 95;
    reason = "نمط عنوان محفظة (ETH/BTC/ENS)";
  } else if (type === "phone") {
    confidence = s.startsWith("+") || s.startsWith("00") ? 93 : 72;
    reason = s.startsWith("+") ? "رقم دولي صالح (libphonenumber)" : "رقم صالح بلا مفتاح دولي — تحقّق من الدولة";
    alt.add("username");
  } else if (type === "mastodon_account") {
    confidence = 90;
    reason = "صيغة @user@instance (فيديفرس)";
    alt.add("email");
  } else if (/^https?:\/\//i.test(s)) {
    confidence = type === "url" || type === "image" ? 88 : 95;
    reason = type === "url" ? "رابط ويب عام" : type === "image" ? "رابط بامتداد صورة" : "رابط منصة معروفة (مُطابقة المضيف والمسار)";
    alt.add("url");
    if (type !== "domain") alt.add("domain");
  } else if (type === "domain") {
    confidence = 85;
    reason = "اسم نطاق بامتداد معروف";
    alt.add("username");
    alt.add("url");
  } else if (type === "username") {
    confidence = s.startsWith("@") ? 90 : /[._\d]/.test(s) ? 78 : 64;
    reason = s.startsWith("@") ? "يبدأ بـ @" : "سلسلة بلا مسافات من حروف/أرقام — قد تكون اسماً أو كلمة";
    alt.add("name");
    alt.add("x_account");
    alt.add("instagram_account");
    alt.add("github_account");
    alt.add("tiktok_account");
    alt.add("keyword");
  } else if (type === "name") {
    confidence = 70;
    reason = "كلمتان إلى أربع كلمات بحروف — يُرجَّح اسم شخص";
    alt.add("keyword");
  } else if (type === "keyword") {
    confidence = 40;
    reason = "لم يطابق أي نمط محدد";
    alt.add("name");
    alt.add("username");
  }
  alt.delete(type);
  return { type, confidence, reason, alternatives: Array.from(alt).slice(0, 6) };
}

/** يفصل نصاً متعدد الأهداف (أسطر/فواصل/فاصلة منقوطة) — ويستخرج الكيانات الضمنية من الكتل الحرة */
export function parseSeeds(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (v: string) => {
    const k = v.trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(v.trim());
  };
  // (1) الأجزاء التقليدية: المصنَّفة أو القصيرة تبقى كما هي — والكتل غير المفيدة (فقرات ملصوقة) تُستبعد
  for (const part of text.split(/[\n\r;،,]+/)) {
    const v = part.trim();
    if (!v) continue;
    const typed = detectTypeExplained(v).type !== "keyword";
    if (typed || v.length <= 60) push(v);
  }
  // (2) منجم الكيانات العالمي (2026-12-21): نص حر (تقرير/ملف/صفحة ملصوقة) ← كل بريد/هاتف/رابط/نطاق/IP/محفظة/معرّف بداخله
  for (const m of mineTextEntities(text)) push(m.value);
  return out.slice(0, 20);
}

/* ----------------------------- منجم الكيانات العالمي ----------------------------- */

export interface MinedEntity {
  type: EntityType;
  value: string;
}

/**
 * يستخرج كل الكيانات المفيدة من نص حر (لصق يدوي · نص ملف · صفحة · تقرير):
 * رابط · بريد · هاتف دولي · IP · محفظة/ENS · معرّف @ · نطاق.
 * يعمل في المتصفح والخادم (بلا اعتماديات خادم) — تُستخدم في استيعاب البذور وتعدين المستندات والصفحات.
 */
export function mineTextEntities(text: string, cap = 60): MinedEntity[] {
  const out: MinedEntity[] = [];
  const seen = new Set<string>();
  const push = (type: EntityType, value: string) => {
    const v = value.trim();
    if (!v || v.length > 300) return;
    const k = `${type}:${v.toLowerCase()}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ type, value: v });
    return out.length >= cap;
  };
  if (!text) return out;
  const t = text.slice(0, 1_500_000);

  // روابط
  for (const m of t.matchAll(/https?:\/\/[^\s"'<>()\][\\]+/g)) {
    if (push("url", m[0].replace(/[.,;:!?)'"`]+$/, ""))) return out;
  }
  // بريد
  for (const m of t.matchAll(/(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}(?![A-Za-z0-9._%+-])/g)) {
    if (push("email", m[0].toLowerCase())) return out;
  }
  // هواتف دولية (+ / 00) — تحقق libphonenumber يمنع الإيجابيات الكاذبة
  for (const m of t.matchAll(/(?<![\w.])((?:\+|00)\d{1,3}[\s.\-()]?\d{2,4}(?:[\s.\-()]?\d{2,4}){2,4})(?!\w)/g)) {
    const cleaned = m[1].replace(/[^\d+]/g, "");
    const parsed = parsePhoneNumberFromString(cleaned);
    if (parsed?.isValid() && push("phone", parsed.number)) return out;
  }
  // IPv4 (مع استبعاد الأجزاء من سلاسل أطول)
  for (const m of t.matchAll(/(?<![\w.])(\d{1,3}(?:\.\d{1,3}){3})(?![\w.])/g)) {
    const parts = m[1].split(".");
    if (parts.every((p) => Number(p) <= 255) && m[1] !== "0.0.0.0" && push("ip", m[1])) return out;
  }
  // محافظ: ETH · BTC Bech32 · ENS
  for (const m of t.matchAll(/(?<![A-Za-z0-9/])(0x[a-fA-F0-9]{40})(?![A-Za-z0-9])/g)) {
    const a = m[1].toLowerCase();
    if (/^0x0+$|^0xdead0+|^0xffffffff/.test(a)) continue;
    if (push("crypto", a)) return out;
  }
  for (const m of t.matchAll(/(?<![A-Za-z0-9])(bc1[ac-hj-np-z02-9]{25,59})(?![A-Za-z0-9])/g)) {
    if (push("crypto", m[1])) return out;
  }
  for (const m of t.matchAll(/(?<![\w.-])([a-z0-9-]{3,40}\.eth)(?![\w-])/g)) {
    if (push("crypto", m[1])) return out;
  }
  // معرّفات @ (تستبعد أجزاء البريد تلقائياً عبر الشرط السابق)
  for (const m of t.matchAll(/(?:^|[\s(["'`])@([A-Za-z0-9_]{3,30})\b/g)) {
    if (push("username", m[1])) return out;
  }
  // نطاقات عارية (بامتدادات معروفة — تستبعد أسماء الملفات)
  for (const m of t.matchAll(/(?<![\w@./-])([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|me|dev|app|info|biz|xyz|online|site|store|tech|ai|ly|sh|tv|us|uk|de|fr|ru|cn|jp|sa|ae|ye|eg|ma|iq|jo|kw|qa|om|bh)\b)/gi)) {
    if (push("domain", m[1].toLowerCase())) return out;
  }
  return out;
}

/** تطبيع قيمة الكيان إلى صيغتها المعيارية + مفتاح فريد */
export function normalizeEntity(type: string, value: string): { type: string; value: string; key: string } {
  let v = String(value).trim();
  let t = type;
  if (t === "x_account" || t === "tiktok_account" || t === "instagram_account" || t === "telegram_account" || t === "github_account" || t === "steam_account") {
    const c = classifyUrl(v);
    if (c && c.type === t) v = c.handle;
    v = v.replace(/^@/, "").replace(/\/+$/, "");
  } else if (t === "bluesky_account") {
    const c = classifyUrl(v);
    if (c && c.type === t) v = c.handle;
    v = v.replace(/^@/, "").toLowerCase();
    if (!v.includes(".") && !v.startsWith("did:")) v = `${v}.bsky.social`;
  } else if (t === "mastodon_account") {
    const c = classifyUrl(v);
    if (c && c.type === t) v = c.handle;
    v = v.replace(/^@/, "").toLowerCase();
    if (!v.includes("@")) v = `${v}@mastodon.social`;
  } else if (t === "youtube_channel") {
    const c = classifyUrl(v);
    if (c && c.type === t) v = c.handle;
    v = v.replace(/^@/, "");
  } else if (t === "username") {
    v = v.replace(/^@/, "");
    if (/\.bsky\.social$/i.test(v)) v = v.replace(/\.bsky\.social$/i, "");
  } else if (t === "email") {
    v = v.toLowerCase();
  } else if (t === "domain") {
    v = v.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
  } else if (t === "image") {
    v = canonicalImageUrl(v);
  } else if (t === "url") {
    const c = classifyUrl(v);
    if (c) {
      t = c.type;
      v = c.value;
    } else {
      v = v.replace(/#.*$/, "");
      if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
      try {
        const u = new URL(v);
        u.hostname = u.hostname.toLowerCase();
        // إزالة معاملات التتبع الشائعة لمنع تكرار الروابط
        for (const p of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "igshid", "si", "s"]) u.searchParams.delete(p);
        v = u.toString();
        if (u.pathname === "/" && !u.search) v = v.replace(/\/$/, "");
      } catch {
        /* keep */
      }
    }
  } else if (t === "account") {
    const c = classifyUrl(v);
    if (c) {
      t = c.type;
      v = c.value;
    } else if (/^https?:\/\//i.test(v)) {
      try {
        const u = new URL(v);
        u.hash = "";
        u.hostname = u.hostname.toLowerCase();
        v = u.toString().replace(/\/$/, "");
      } catch {
        /* keep */
      }
    }
  } else if (t === "phone") {
    const raw = v.startsWith("00") ? `+${v.slice(2)}` : v.startsWith("+") ? v : `+${v}`;
    const pn = parsePhoneNumberFromString(raw);
    v = pn ? pn.number : `+${v.replace(/\D/g, "")}`;
  } else if (t === "crypto") {
    if (ETH_RE.test(v) || ENS_RE.test(v)) v = v.toLowerCase();
  } else if (t === "ip") {
    v = v.toLowerCase();
  } else if (t === "name" || t === "location" || t === "keyword") {
    v = v.replace(/\s+/g, " ");
  }
  const lower =
    t === "name" ||
    t === "location" ||
    t === "keyword" ||
    t === "username" ||
    t === "account" ||
    t.endsWith("_account") ||
    t === "youtube_channel" ||
    t === "domain" ||
    t === "email" ||
    t === "ip"
      ? v.toLowerCase()
      : v;
  return { type: t, value: v, key: `${t}:${lower}` };
}

/** رابط عرض/فتح للكيان */
export function entityUrl(type: string, value: string): string | null {
  switch (type) {
    case "x_account":
      return `https://x.com/${value}`;
    case "tiktok_account":
      return `https://www.tiktok.com/@${value}`;
    case "github_account":
      return `https://github.com/${value}`;
    case "instagram_account":
      return `https://www.instagram.com/${value}/`;
    case "telegram_account":
      return `https://t.me/${value}`;
    case "facebook_account":
      return /^\d+$/.test(value) ? `https://www.facebook.com/profile.php?id=${value}` : `https://www.facebook.com/${value}`;
    case "youtube_channel":
      return value.startsWith("UC") && value.length === 24 ? `https://www.youtube.com/channel/${value}` : `https://www.youtube.com/@${value}`;
    case "bluesky_account":
      return `https://bsky.app/profile/${value}`;
    case "steam_account":
      return /^\d{17}$/.test(value) ? `https://steamcommunity.com/profiles/${value}` : `https://steamcommunity.com/id/${value}`;
    case "mastodon_account": {
      const [u, h] = value.split("@");
      return h ? `https://${h}/@${u}` : `https://mastodon.social/@${u}`;
    }
    case "crypto":
      if (ETH_RE.test(value)) return `https://eth.blockscout.com/address/${value}`;
      if (ENS_RE.test(value)) return `https://app.ens.domains/${value}`;
      if (BTC_RE.test(value)) return `https://mempool.space/address/${value}`;
      return null;
    case "url":
    case "image":
    case "account":
      return /^https?:\/\//i.test(value) ? value : null;
    case "domain":
      return `https://${value}`;
    case "email":
      return `mailto:${value}`;
    default:
      return null;
  }
}
