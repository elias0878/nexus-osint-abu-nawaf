// قاعدة منصات مسح اسم المستخدم الموثّقة (بأسلوب WhatsMyName + Maigret):
// تجمع بين استعلامات الـ API المباشرة (صفر إيجابيات كاذبة + استخراج فوري للبيانات) والفحص البنيوي المُطَبَّع.

export interface InlineProfile {
  exists: boolean;
  canonicalHandle?: string;
  profileUrl?: string;
  displayName?: string;
  bio?: string;
  avatar?: string;
  location?: string;
  website?: string;
  email?: string;
  followers?: number;
  posts?: number;
  created?: string;
  extraLinks?: string[];
}

export interface Platform {
  name: string;
  url: string; // {u} = اسم المستخدم (رابط الفحص)
  profileUrl?: string; // {u} = رابط العرض النهائي إن اختلف عن رابط الفحص
  cat: "social" | "dev" | "gaming" | "media" | "shop" | "forum" | "other";
  type?: string;
  re?: RegExp;
  method?: "GET" | "POST";
  body?: (u: string) => string;
  headers?: Record<string, string>;
  /** نمط يدل قطعاً على عدم وجود الحساب */
  missing?: RegExp;
  /** نمط يجب أن يوجد لتأكيد الحساب */
  present?: RegExp;
  /** محلل مخصص لواجهات JSON/XML يعيد تأكيداً قاطعاً مع البيانات المستخرجة */
  parse?: (text: string, status: number, u: string) => InlineProfile | null;
}

const j = <T = Record<string, unknown>>(t: string): T | null => {
  try {
    return JSON.parse(t) as T;
  } catch {
    return null;
  }
};

const P = (name: string, url: string, cat: Platform["cat"], extra: Partial<Platform> = {}): Platform => ({
  name,
  url,
  cat,
  ...extra,
});

export const PLATFORMS: Platform[] = [
  /* ==================== منصات بواجهات JSON/XML موثّقة (دقة 99.9% + استخراج بيانات فوري) ==================== */
  P("X (Twitter)", "https://api.fxtwitter.com/{u}", "social", {
    type: "x_account",
    profileUrl: "https://x.com/{u}",
    re: /^[A-Za-z0-9_]{1,15}$/,
    parse: (txt, st) => {
      if (st !== 200) return { exists: false };
      const d = j<{ user?: Record<string, unknown> }>(txt)?.user;
      if (!d || !d.screen_name) return { exists: false };
      const web = (d.website as { url?: string } | undefined)?.url;
      return {
        exists: true,
        canonicalHandle: String(d.screen_name),
        displayName: d.name ? String(d.name) : undefined,
        bio: d.description ? String(d.description) : undefined,
        avatar: d.avatar_url ? String(d.avatar_url).replace(/_normal(\.\w+)$/, "$1") : undefined,
        location: d.location ? String(d.location) : undefined,
        website: web,
        followers: typeof d.followers === "number" ? d.followers : undefined,
        posts: typeof d.tweets === "number" ? d.tweets : undefined,
        created: d.joined ? new Date(String(d.joined)).toISOString() : undefined,
      };
    },
  }),

  P("GitHub", "https://api.github.com/users/{u}", "dev", {
    type: "github_account",
    profileUrl: "https://github.com/{u}",
    re: /^[A-Za-z0-9](?:[A-Za-z0-9\-]{0,37}[A-Za-z0-9])?$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null; // قد يكون 403 rate limit فنفحصه لاحقاً
      const d = j<Record<string, unknown>>(txt);
      if (!d?.login) return { exists: false };
      const extra: string[] = [];
      if (d.twitter_username) extra.push(`https://x.com/${d.twitter_username}`);
      return {
        exists: true,
        canonicalHandle: String(d.login),
        displayName: d.name ? String(d.name) : undefined,
        bio: d.bio ? String(d.bio) : undefined,
        avatar: d.avatar_url ? String(d.avatar_url) : undefined,
        location: d.location ? String(d.location) : undefined,
        website: d.blog ? String(d.blog) : undefined,
        email: d.email ? String(d.email) : undefined,
        followers: typeof d.followers === "number" ? d.followers : undefined,
        posts: typeof d.public_repos === "number" ? d.public_repos : undefined,
        created: d.created_at ? String(d.created_at) : undefined,
        extraLinks: extra,
      };
    },
  }),

  P("GitLab", "https://gitlab.com/api/v4/users?username={u}", "dev", {
    profileUrl: "https://gitlab.com/{u}",
    re: /^[A-Za-z0-9_.\-]{2,40}$/,
    parse: (txt, st, u) => {
      if (st !== 200) return null;
      const arr = j<Record<string, unknown>[]>(txt);
      if (!Array.isArray(arr)) return null;
      const hit = arr.find((x) => String(x.username ?? "").toLowerCase() === u.toLowerCase());
      if (!hit) return { exists: false };
      return {
        exists: true,
        profileUrl: String(hit.web_url || `https://gitlab.com/${hit.username}`),
        displayName: hit.name ? String(hit.name) : undefined,
        avatar: hit.avatar_url ? String(hit.avatar_url) : undefined,
      };
    },
  }),

  P("Codeberg", "https://codeberg.org/api/v1/users/{u}", "dev", {
    profileUrl: "https://codeberg.org/{u}",
    re: /^[A-Za-z0-9_.\-]{2,40}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.login) return { exists: false };
      return {
        exists: true,
        profileUrl: `https://codeberg.org/${d.login}`,
        displayName: d.full_name ? String(d.full_name) : undefined,
        bio: d.description ? String(d.description) : undefined,
        avatar: d.avatar_url ? String(d.avatar_url) : undefined,
        location: d.location ? String(d.location) : undefined,
        website: d.website ? String(d.website) : undefined,
        email: d.email && !String(d.email).includes("noreply") ? String(d.email) : undefined,
        followers: typeof d.followers_count === "number" ? d.followers_count : undefined,
        created: d.created ? String(d.created) : undefined,
      };
    },
  }),

  P("HuggingFace", "https://huggingface.co/api/users/{u}/overview", "dev", {
    profileUrl: "https://huggingface.co/{u}",
    re: /^[A-Za-z0-9_\-]{2,42}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.user) return { exists: false };
      const extra: string[] = [];
      const details = d.details as Record<string, unknown> | undefined;
      if (d.github || details?.github) extra.push(`https://github.com/${d.github ?? details?.github}`);
      if (d.twitter || details?.twitter) extra.push(`https://x.com/${d.twitter ?? details?.twitter}`);
      if (d.bluesky || details?.bluesky) extra.push(`https://bsky.app/profile/${d.bluesky ?? details?.bluesky}`);
      if (d.linkedin || details?.linkedin) extra.push(`https://www.linkedin.com/in/${d.linkedin ?? details?.linkedin}`);
      return {
        exists: true,
        profileUrl: `https://huggingface.co/${d.user}`,
        displayName: d.fullname ? String(d.fullname) : undefined,
        bio: d.bio ? String(d.bio) : details?.bio ? String(details.bio) : undefined,
        avatar: d.avatarUrl ? String(d.avatarUrl) : undefined,
        website: d.websiteUrl ? String(d.websiteUrl) : undefined,
        followers: typeof d.numFollowers === "number" ? d.numFollowers : undefined,
        posts: typeof d.numModels === "number" ? d.numModels : undefined,
        extraLinks: extra,
      };
    },
  }),

  P("Keybase", "https://keybase.io/_/api/1.0/user/lookup.json?usernames={u}", "dev", {
    profileUrl: "https://keybase.io/{u}",
    re: /^[A-Za-z0-9_]{2,16}$/,
    parse: (txt, st) => {
      if (st !== 200) return null;
      const d = j<{ them?: (Record<string, unknown> | null)[] }>(txt);
      const me = d?.them?.[0];
      if (!me) return { exists: false };
      const basics = me.basics as Record<string, unknown> | undefined;
      const profile = me.profile as Record<string, unknown> | undefined;
      const pics = me.pictures as { primary?: { url?: string } } | undefined;
      const proofs = (me.proofs_summary as { all?: { service_url?: string; state?: number }[] } | undefined)?.all ?? [];
      return {
        exists: true,
        profileUrl: `https://keybase.io/${basics?.username}`,
        displayName: profile?.full_name ? String(profile.full_name) : undefined,
        bio: profile?.bio ? String(profile.bio) : undefined,
        location: profile?.location ? String(profile.location) : undefined,
        avatar: pics?.primary?.url,
        created: typeof basics?.ctime === "number" ? new Date(basics.ctime * 1000).toISOString() : undefined,
        extraLinks: proofs.filter((p) => p.state === 1 && p.service_url).map((p) => String(p.service_url)),
      };
    },
  }),

  P("Bluesky", "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor={u}.bsky.social", "social", {
    type: "bluesky_account",
    profileUrl: "https://bsky.app/profile/{u}.bsky.social",
    re: /^[A-Za-z0-9\-]{3,60}$/,
    parse: (txt, st) => {
      if (st === 400 || st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.handle) return { exists: false };
      return {
        exists: true,
        canonicalHandle: String(d.handle).toLowerCase(),
        displayName: d.displayName ? String(d.displayName) : undefined,
        bio: d.description ? String(d.description) : undefined,
        avatar: d.avatar ? String(d.avatar) : undefined,
        followers: typeof d.followersCount === "number" ? d.followersCount : undefined,
        posts: typeof d.postsCount === "number" ? d.postsCount : undefined,
        created: d.createdAt ? String(d.createdAt) : undefined,
      };
    },
  }),

  P("Mastodon.social", "https://mastodon.social/api/v1/accounts/lookup?acct={u}", "social", {
    type: "mastodon_account",
    profileUrl: "https://mastodon.social/@{u}",
    re: /^[A-Za-z0-9_]{1,30}$/,
    parse: (txt, st, u) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.username) return { exists: false };
      const fields = (d.fields as { value?: string; verified_at?: string | null }[] | undefined) ?? [];
      const verified = fields
        .filter((f) => f.verified_at && f.value)
        .flatMap((f) => [...String(f.value).matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0]));
      return {
        exists: true,
        canonicalHandle: `${String(d.username).toLowerCase()}@mastodon.social`,
        profileUrl: `https://mastodon.social/@${u}`,
        displayName: d.display_name ? String(d.display_name) : undefined,
        bio: d.note ? String(d.note).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : undefined,
        avatar: d.avatar && !String(d.avatar).includes("missing.png") ? String(d.avatar) : undefined,
        followers: typeof d.followers_count === "number" ? d.followers_count : undefined,
        posts: typeof d.statuses_count === "number" ? d.statuses_count : undefined,
        created: d.created_at ? String(d.created_at) : undefined,
        extraLinks: verified,
      };
    },
  }),

  P("Infosec.exchange", "https://infosec.exchange/api/v1/accounts/lookup?acct={u}", "social", {
    type: "mastodon_account",
    profileUrl: "https://infosec.exchange/@{u}",
    re: /^[A-Za-z0-9_]{1,30}$/,
    parse: (txt, st, u) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.username) return { exists: false };
      return {
        exists: true,
        canonicalHandle: `${String(d.username).toLowerCase()}@infosec.exchange`,
        profileUrl: `https://infosec.exchange/@${u}`,
        displayName: d.display_name ? String(d.display_name) : undefined,
        bio: d.note ? String(d.note).replace(/<[^>]+>/g, " ").trim() : undefined,
        avatar: d.avatar && !String(d.avatar).includes("missing.png") ? String(d.avatar) : undefined,
        followers: typeof d.followers_count === "number" ? d.followers_count : undefined,
        created: d.created_at ? String(d.created_at) : undefined,
      };
    },
  }),

  P("Dev.to", "https://dev.to/api/users/by_username?url={u}", "dev", {
    profileUrl: "https://dev.to/{u}",
    re: /^[A-Za-z0-9_]{2,30}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.username) return { exists: false };
      const extra: string[] = [];
      if (d.twitter_username) extra.push(`https://x.com/${d.twitter_username}`);
      if (d.github_username) extra.push(`https://github.com/${d.github_username}`);
      return {
        exists: true,
        profileUrl: `https://dev.to/${d.username}`,
        displayName: d.name ? String(d.name) : undefined,
        bio: d.summary ? String(d.summary) : undefined,
        avatar: d.profile_image ? String(d.profile_image) : undefined,
        location: d.location ? String(d.location) : undefined,
        website: d.website_url ? String(d.website_url) : undefined,
        created: d.joined_at ? new Date(String(d.joined_at)).toISOString() : undefined,
        extraLinks: extra,
      };
    },
  }),

  P("Hacker News", "https://hn.algolia.com/api/v1/users/{u}", "dev", {
    profileUrl: "https://news.ycombinator.com/user?id={u}",
    re: /^[A-Za-z0-9_\-]{2,20}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.username) return { exists: false };
      return {
        exists: true,
        profileUrl: `https://news.ycombinator.com/user?id=${d.username}`,
        bio: d.about ? String(d.about).replace(/<[^>]+>/g, " ").trim() : undefined,
        posts: typeof d.submission_count === "number" ? d.submission_count : undefined,
        created: d.created_at ? String(d.created_at) : undefined,
      };
    },
  }),

  P("Stack Overflow", "https://api.stackexchange.com/2.3/users?inname={u}&site=stackoverflow&pagesize=5", "dev", {
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    parse: (txt, st, u) => {
      if (st !== 200) return null;
      const items = j<{ items?: Record<string, unknown>[] }>(txt)?.items ?? [];
      const exact = items.find((x) => String(x.display_name ?? "").toLowerCase() === u.toLowerCase());
      if (!exact) return { exists: false };
      return {
        exists: true,
        profileUrl: String(exact.link || `https://stackoverflow.com/users/${exact.user_id}`),
        displayName: String(exact.display_name),
        avatar: exact.profile_image && !String(exact.profile_image).includes("gravatar.com/avatar") ? String(exact.profile_image) : undefined,
        location: exact.location ? String(exact.location) : undefined,
        website: exact.website_url ? String(exact.website_url) : undefined,
        created: typeof exact.creation_date === "number" ? new Date(exact.creation_date * 1000).toISOString() : undefined,
      };
    },
  }),

  P("npm", "https://registry.npmjs.org/-/v1/search?text=maintainer:{u}&size=3", "dev", {
    profileUrl: "https://www.npmjs.com/~{u}",
    re: /^[a-z0-9_\-]{2,40}$/i,
    parse: (txt, st, u) => {
      if (st !== 200) return null;
      const objs = j<{ objects?: { package?: { publisher?: { username?: string; email?: string }; maintainers?: { username?: string; email?: string }[] } }[] }>(txt)?.objects ?? [];
      for (const o of objs) {
        const pub = o.package?.publisher;
        const m = [pub, ...(o.package?.maintainers ?? [])].find((x) => x?.username?.toLowerCase() === u.toLowerCase());
        if (m) {
          return {
            exists: true,
            profileUrl: `https://www.npmjs.com/~${m.username}`,
            email: m.email && !m.email.includes("npmjs") ? m.email : undefined,
            posts: objs.length,
          };
        }
      }
      return { exists: false };
    },
  }),

  P("Crates.io", "https://crates.io/api/v1/users/{u}", "dev", {
    profileUrl: "https://crates.io/users/{u}",
    re: /^[A-Za-z0-9_\-]{2,39}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const usr = j<{ user?: Record<string, unknown> }>(txt)?.user;
      if (!usr?.login) return { exists: false };
      return {
        exists: true,
        profileUrl: `https://crates.io/users/${usr.login}`,
        displayName: usr.name ? String(usr.name) : undefined,
        avatar: usr.avatar ? String(usr.avatar) : undefined,
        extraLinks: usr.url ? [String(usr.url)] : undefined,
      };
    },
  }),

  P("RubyGems", "https://rubygems.org/api/v1/profiles/{u}.json", "dev", {
    profileUrl: "https://rubygems.org/profiles/{u}",
    re: /^[A-Za-z0-9_\-]{2,40}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.handle) return { exists: false };
      const extra: string[] = [];
      if (d.twitter) extra.push(`https://x.com/${String(d.twitter).replace(/^@/, "")}`);
      return { exists: true, profileUrl: `https://rubygems.org/profiles/${d.handle}`, extraLinks: extra };
    },
  }),

  P("Docker Hub", "https://hub.docker.com/v2/users/{u}/", "dev", {
    profileUrl: "https://hub.docker.com/u/{u}",
    re: /^[a-z0-9_]{4,30}$/i,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.username) return { exists: false };
      return {
        exists: true,
        profileUrl: `https://hub.docker.com/u/${d.username}`,
        displayName: d.full_name ? String(d.full_name) : undefined,
        location: d.location ? String(d.location) : undefined,
        website: d.profile_url ? String(d.profile_url) : undefined,
        avatar: d.gravatar_url && !String(d.gravatar_url).includes("d=mm") ? String(d.gravatar_url) : undefined,
        created: d.date_joined ? String(d.date_joined) : undefined,
      };
    },
  }),

  P("PyPI", "https://pypi.org/user/{u}/", "dev", {
    missing: /Page Not Found|404/i,
    present: /class="author-profile|projects maintained by/i,
    re: /^[A-Za-z0-9_.\-]{2,40}$/,
  }),

  P("Chess.com", "https://api.chess.com/pub/player/{u}", "gaming", {
    profileUrl: "https://www.chess.com/member/{u}",
    re: /^[A-Za-z0-9_\-]{3,25}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.username) return { exists: false };
      return {
        exists: true,
        profileUrl: String(d.url || `https://www.chess.com/member/${d.username}`),
        displayName: d.name ? String(d.name) : undefined,
        avatar: d.avatar ? String(d.avatar) : undefined,
        location: d.location ? String(d.location) : undefined,
        followers: typeof d.followers === "number" ? d.followers : undefined,
        created: typeof d.joined === "number" ? new Date(d.joined * 1000).toISOString() : undefined,
      };
    },
  }),

  P("Lichess", "https://lichess.org/api/user/{u}", "gaming", {
    profileUrl: "https://lichess.org/@/{u}",
    re: /^[A-Za-z0-9_\-]{2,20}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.id || d.disabled) return { exists: false };
      const prof = d.profile as Record<string, unknown> | undefined;
      const fullName = [prof?.firstName, prof?.lastName].filter(Boolean).join(" ").trim();
      return {
        exists: true,
        profileUrl: String(d.url || `https://lichess.org/@/${d.username}`),
        displayName: fullName || undefined,
        bio: prof?.bio ? String(prof.bio) : undefined,
        location: prof?.location ? String(prof.location) : undefined,
        website: prof?.links ? String(prof.links).split(/\s+/)[0] : undefined,
        created: typeof d.createdAt === "number" ? new Date(d.createdAt).toISOString() : undefined,
      };
    },
  }),

  P("Roblox", "https://users.roblox.com/v1/usernames/users", "gaming", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: (u) => JSON.stringify({ usernames: [u], excludeBannedUsers: false }),
    re: /^[A-Za-z0-9_]{3,20}$/,
    parse: (txt, st, u) => {
      if (st !== 200) return null;
      const arr = j<{ data?: { id?: number; name?: string; displayName?: string }[] }>(txt)?.data ?? [];
      const hit = arr.find((x) => x.name?.toLowerCase() === u.toLowerCase());
      if (!hit?.id) return { exists: false };
      return {
        exists: true,
        profileUrl: `https://www.roblox.com/users/${hit.id}/profile`,
        displayName: hit.displayName && hit.displayName.toLowerCase() !== u.toLowerCase() ? hit.displayName : undefined,
      };
    },
  }),

  P("Minecraft (Mojang)", "https://api.mojang.com/users/profiles/minecraft/{u}", "gaming", {
    profileUrl: "https://namemc.com/profile/{u}",
    re: /^[A-Za-z0-9_]{3,16}$/,
    parse: (txt, st) => {
      if (st === 404 || st === 204) return { exists: false };
      if (st !== 200) return null;
      const d = j<{ id?: string; name?: string }>(txt);
      if (!d?.id) return { exists: false };
      return { exists: true, profileUrl: `https://namemc.com/profile/${d.name}` };
    },
  }),

  P("Steam", "https://steamcommunity.com/id/{u}?xml=1", "gaming", {
    type: "steam_account",
    profileUrl: "https://steamcommunity.com/id/{u}",
    re: /^[A-Za-z0-9_\-]{2,32}$/,
    parse: (txt, st, u) => {
      if (st !== 200) return null;
      if (/<error>|<title>Error/i.test(txt) || !/<steamID64>\d+<\/steamID64>/.test(txt)) return { exists: false };
      const g = (tag: string) => txt.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`))?.[1]?.trim();
      return {
        exists: true,
        canonicalHandle: u,
        displayName: g("realname") || g("steamID"),
        bio: g("summary")?.replace(/<[^>]+>/g, " ").trim(),
        avatar: g("avatarFull"),
        location: g("location"),
        created: g("memberSince"),
      };
    },
  }),

  P("Modrinth", "https://api.modrinth.com/v2/user/{u}", "gaming", {
    profileUrl: "https://modrinth.com/user/{u}",
    re: /^[A-Za-z0-9_\-]{2,32}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<Record<string, unknown>>(txt);
      if (!d?.username) return { exists: false };
      return {
        exists: true,
        profileUrl: `https://modrinth.com/user/${d.username}`,
        displayName: d.name ? String(d.name) : undefined,
        bio: d.bio ? String(d.bio) : undefined,
        avatar: d.avatar_url ? String(d.avatar_url) : undefined,
        created: d.created ? String(d.created) : undefined,
      };
    },
  }),

  P("Speedrun.com", "https://www.speedrun.com/api/v1/users/{u}", "gaming", {
    profileUrl: "https://www.speedrun.com/users/{u}",
    re: /^[A-Za-z0-9_\-]{2,25}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const d = j<{ data?: Record<string, unknown> }>(txt)?.data;
      if (!d?.id) return { exists: false };
      const extra: string[] = [];
      for (const k of ["twitch", "youtube", "twitter", "hitbox"]) {
        const uri = (d[k] as { uri?: string } | undefined)?.uri;
        if (uri) extra.push(uri);
      }
      const loc = (d.location as { country?: { names?: { international?: string } } } | undefined)?.country?.names?.international;
      return {
        exists: true,
        profileUrl: String(d.weblink || ""),
        location: loc,
        created: d.signup ? String(d.signup) : undefined,
        extraLinks: extra,
      };
    },
  }),

  P("Wikipedia (EN)", "https://en.wikipedia.org/w/api.php?action=query&list=users&ususers={u}&usprop=editcount|registration&format=json", "forum", {
    profileUrl: "https://en.wikipedia.org/wiki/User:{u}",
    parse: (txt, st) => {
      if (st !== 200) return null;
      const u0 = j<{ query?: { users?: Record<string, unknown>[] } }>(txt)?.query?.users?.[0];
      if (!u0 || "missing" in u0 || "invalid" in u0) return { exists: false };
      return {
        exists: true,
        posts: typeof u0.editcount === "number" ? u0.editcount : undefined,
        created: u0.registration ? String(u0.registration) : undefined,
      };
    },
  }),

  P("Wikipedia (AR)", "https://ar.wikipedia.org/w/api.php?action=query&list=users&ususers={u}&usprop=editcount|registration&format=json", "forum", {
    profileUrl: "https://ar.wikipedia.org/wiki/مستخدم:{u}",
    parse: (txt, st) => {
      if (st !== 200) return null;
      const u0 = j<{ query?: { users?: Record<string, unknown>[] } }>(txt)?.query?.users?.[0];
      if (!u0 || "missing" in u0 || "invalid" in u0) return { exists: false };
      return {
        exists: true,
        posts: typeof u0.editcount === "number" ? u0.editcount : undefined,
        created: u0.registration ? String(u0.registration) : undefined,
      };
    },
  }),

  P("Duolingo", "https://www.duolingo.com/2017-06-30/users?username={u}", "other", {
    profileUrl: "https://www.duolingo.com/profile/{u}",
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    parse: (txt, st, u) => {
      if (st !== 200) return null;
      const u0 = j<{ users?: Record<string, unknown>[] }>(txt)?.users?.find((x) => String(x.username ?? "").toLowerCase() === u.toLowerCase());
      if (!u0) return { exists: false };
      return {
        exists: true,
        displayName: u0.name ? String(u0.name) : undefined,
        bio: u0.bio ? String(u0.bio) : undefined,
        created: typeof u0.creationDate === "number" ? new Date(u0.creationDate * 1000).toISOString() : undefined,
      };
    },
  }),

  P("Gravatar", "https://en.gravatar.com/{u}.json", "social", {
    profileUrl: "https://gravatar.com/{u}",
    re: /^[A-Za-z0-9_\-]{3,32}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const e = j<{ entry?: Record<string, unknown>[] }>(txt)?.entry?.[0];
      if (!e) return { exists: false };
      const accs = (e.accounts as { url?: string }[] | undefined)?.map((a) => String(a.url || "")).filter(Boolean) ?? [];
      return {
        exists: true,
        displayName: e.displayName ? String(e.displayName) : undefined,
        bio: e.aboutMe ? String(e.aboutMe) : undefined,
        location: e.currentLocation ? String(e.currentLocation) : undefined,
        avatar: e.thumbnailUrl ? `${String(e.thumbnailUrl).split("?")[0]}?s=512` : undefined,
        extraLinks: accs,
      };
    },
  }),

  /* ==================== منصات HTML ببصمات تحقق صارمة ==================== */
  P("Telegram", "https://t.me/{u}", "social", {
    type: "telegram_account",
    re: /^[A-Za-z][A-Za-z0-9_]{4,31}$/,
    parse: (txt, st, u) => {
      if (st !== 200) return null;
      // صفحة تيليجرام الفارغة لحساب غير موجود لا تحتوي على tgme_page_title
      const title = txt.match(/<div class="tgme_page_title"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/i)?.[1]?.replace(/<[^>]+>/g, "").trim();
      if (!title) return { exists: false };
      const desc = txt.match(/<div class="tgme_page_description[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1]?.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim();
      const photo = txt.match(/class="tgme_page_photo_image"[^>]*src="([^"]+)"/i)?.[1];
      return {
        exists: true,
        canonicalHandle: u,
        displayName: title,
        bio: desc,
        avatar: photo && !photo.startsWith("data:") ? photo : undefined,
      };
    },
  }),

  P("TikTok", "https://www.tiktok.com/@{u}", "social", {
    type: "tiktok_account",
    re: /^[A-Za-z0-9_.]{2,24}$/,
    parse: (txt, st, u) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const m = txt.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
      if (!m) return null;
      const d = j<{ __DEFAULT_SCOPE__?: { "webapp.user-detail"?: { statusCode?: number; userInfo?: { user?: Record<string, unknown>; stats?: Record<string, number> } } } }>(m[1])?.__DEFAULT_SCOPE__?.["webapp.user-detail"];
      if (!d || d.statusCode === 10221 || !d.userInfo?.user?.uniqueId) return { exists: false };
      const usr = d.userInfo.user;
      if (String(usr.uniqueId).toLowerCase() !== u.toLowerCase()) return { exists: false };
      const bioLink = (usr.bioLink as { link?: string } | undefined)?.link;
      return {
        exists: true,
        canonicalHandle: String(usr.uniqueId),
        displayName: usr.nickname ? String(usr.nickname) : undefined,
        bio: usr.signature ? String(usr.signature) : undefined,
        avatar: usr.avatarLarger ? String(usr.avatarLarger) : undefined,
        website: bioLink,
        followers: d.userInfo.stats?.followerCount,
        posts: d.userInfo.stats?.videoCount,
      };
    },
  }),

  P("YouTube", "https://www.youtube.com/@{u}", "media", {
    type: "youtube_channel",
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    parse: (txt, st, u) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      if (/"404 Not Found"|This page isn't available/i.test(txt)) return { exists: false };
      const cid = txt.match(/"externalId":"(UC[A-Za-z0-9_\-]{22})"/)?.[1];
      if (!cid) return { exists: false };
      const name = txt.match(/<meta property="og:title" content="([^"]+)"/)?.[1];
      const desc = txt.match(/<meta property="og:description" content="([^"]*)"/)?.[1];
      const img = txt.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
      return {
        exists: true,
        canonicalHandle: u,
        displayName: name,
        bio: desc,
        avatar: img,
      };
    },
  }),

  P("Linktree", "https://linktr.ee/{u}", "social", {
    re: /^[A-Za-z0-9_.\-]{2,30}$/,
    parse: (txt, st) => {
      if (st === 404) return { exists: false };
      if (st !== 200) return null;
      const m = txt.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      if (!m) return { exists: false };
      const pp = j<{ props?: { pageProps?: { account?: Record<string, unknown>; links?: { url?: string }[]; statusCode?: number } } }>(m[1])?.props?.pageProps;
      if (!pp?.account || pp.statusCode === 404) return { exists: false };
      const acc = pp.account;
      const links = (pp.links ?? []).map((l) => String(l.url || "")).filter((x) => /^https?:\/\//i.test(x));
      return {
        exists: true,
        profileUrl: `https://linktr.ee/${acc.username}`,
        displayName: acc.pageTitle ? String(acc.pageTitle) : undefined,
        bio: acc.description ? String(acc.description) : undefined,
        avatar: acc.profilePictureUrl ? String(acc.profilePictureUrl) : undefined,
        extraLinks: links,
      };
    },
  }),

  P("Instagram", "https://www.instagram.com/{u}/", "social", {
    type: "instagram_account",
    re: /^[A-Za-z0-9_.]{1,30}$/,
    present: /property="og:title" content="[^"]*\(@/i,
    missing: /Page Not Found|isn't available|"HttpErrorPage"/i,
  }),
  P("Threads", "https://www.threads.net/@{u}", "social", {
    re: /^[A-Za-z0-9_.]{1,30}$/,
    present: /property="og:title" content="[^"]*\(@/i,
    missing: /Page not found|isn't available/i,
  }),
  P("Medium", "https://medium.com/@{u}", "social", {
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    present: /property="profile:username"/i,
    missing: /Page not found|404|Out of nothing, something/i,
  }),
  P("Substack", "https://{u}.substack.com/", "social", {
    re: /^[A-Za-z0-9\-]{3,32}$/,
    present: /substackcdn\.com|substack-post-media/i,
    missing: /Page not found|doesn't exist/i,
  }),
  P("About.me", "https://about.me/{u}", "social", {
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    present: /"user_name"\s*:\s*"/i,
    missing: /Page Not Found|404/i,
  }),
  P("Bento", "https://bento.me/{u}", "social", {
    re: /^[A-Za-z0-9_\-]{2,30}$/,
    present: /property="og:title" content="[^"]+ - Bento"/i,
    missing: /404|not found|Claim your Bento/i,
  }),
  P("Solo.to", "https://solo.to/{u}", "social", {
    re: /^[A-Za-z0-9_.\-]{2,30}$/,
    present: /class="profile-name|solo-bio/i,
    missing: /Page Not Found|This page does not exist/i,
  }),
  P("Bitbucket", "https://bitbucket.org/{u}/", "dev", {
    re: /^[A-Za-z0-9_\-]{2,30}$/,
    present: /bitbucket\.org\/{u}/i,
    missing: /Page not found|404/i,
  }),
  P("Replit", "https://replit.com/@{u}", "dev", {
    re: /^[A-Za-z0-9_\-]{2,30}$/,
    present: /"@?{u}"[\s\S]{0,200}"bio"|profile-header/i,
    missing: /Not Found|404|Page not found/i,
  }),
  P("CodePen", "https://codepen.io/{u}", "dev", {
    re: /^[A-Za-z0-9_\-]{2,30}$/,
    present: /class="profile-header|codepen\.io\/{u}/i,
    missing: /404|Page Not Found/i,
  }),
  P("Kaggle", "https://www.kaggle.com/{u}", "dev", {
    re: /^[A-Za-z0-9_\-]{3,30}$/,
    present: /"userName"\s*:\s*"{u}"/i,
    missing: /404|Not Found|We can't find that page/i,
  }),
  P("HackerOne", "https://hackerone.com/{u}", "dev", {
    re: /^[A-Za-z0-9_\-]{3,30}$/,
    present: /property="og:title" content="[^"]*HackerOne/i,
    missing: /Page not found|404/i,
  }),
  P("LeetCode", "https://leetcode.com/u/{u}/", "dev", {
    re: /^[A-Za-z0-9_\-]{3,30}$/,
    present: /"{u}"/i,
    missing: /Page Not Found|user does not exist/i,
  }),
  P("Codeforces", "https://codeforces.com/profile/{u}", "dev", {
    re: /^[A-Za-z0-9_.\-]{3,24}$/,
    present: /class="main-info/i,
    missing: /not found|No such user/i,
  }),
  P("Launchpad", "https://launchpad.net/~{u}", "dev", {
    re: /^[a-z0-9.\-]{2,30}$/i,
    present: /id="launchpad-context"|Karma:/i,
    missing: /Page not found|does not exist/i,
  }),
  P("SourceForge", "https://sourceforge.net/u/{u}/profile/", "dev", {
    re: /^[a-z0-9_\-]{3,30}$/i,
    present: /Public Profile|User Profile/i,
    missing: /404|Whoops, we can't find that page/i,
  }),
  P("itch.io", "https://{u}.itch.io/", "gaming", {
    re: /^[a-z0-9\-]{2,30}$/i,
    present: /class="user_profile|itch\.io\/profile/i,
    missing: /We couldn't find that page|404/i,
  }),
  P("osu!", "https://osu.ppy.sh/users/{u}", "gaming", {
    re: /^[A-Za-z0-9_\-\[\] ]{3,15}$/,
    present: /data-initial-data=/i,
    missing: /User not found!|404/i,
  }),
  P("MyAnimeList", "https://myanimelist.net/profile/{u}", "media", {
    re: /^[A-Za-z0-9_\-]{2,16}$/,
    present: /'s Profile - MyAnimeList\.net/i,
    missing: /404 Not Found|Could not find/i,
  }),
  P("SoundCloud", "https://soundcloud.com/oembed?url=https://soundcloud.com/{u}&format=json", "media", {
    profileUrl: "https://soundcloud.com/{u}",
    re: /^[a-z0-9_\-]{3,30}$/i,
    parse: (txt, st) => {
      if (st !== 200) return { exists: false };
      const d = j<{ title?: string; author_name?: string; thumbnail_url?: string }>(txt);
      if (!d?.author_name) return { exists: false };
      return { exists: true, displayName: d.author_name, avatar: d.thumbnail_url };
    },
  }),
  P("Vimeo", "https://vimeo.com/{u}", "media", {
    re: /^[A-Za-z0-9_\-]{3,30}$/,
    present: /property="og:type" content="profile"/i,
    missing: /Sorry, we couldn’t find that page|Page not found/i,
  }),
  P("Last.fm", "https://www.last.fm/user/{u}", "media", {
    re: /^[A-Za-z0-9_\-]{2,15}$/,
    present: /class="header-title/i,
    missing: /Page Not Found|404/i,
  }),
  P("Bandcamp", "https://bandcamp.com/{u}", "media", {
    re: /^[a-z0-9_\-]{3,30}$/i,
    present: /class="fan-bio|bandcamp\.com\/{u}/i,
    missing: /Sorry, that something isn’t here|404/i,
  }),
  P("DeviantArt", "https://www.deviantart.com/{u}", "media", {
    re: /^[A-Za-z0-9\-]{3,20}$/,
    present: /DeviantArt<\/title>/i,
    missing: /Page Not Found|404|Llama Not Found/i,
  }),
  P("Behance", "https://www.behance.net/{u}", "media", {
    re: /^[A-Za-z0-9_\-]{3,30}$/,
    present: /property="og:type" content="profile"|behance\.net\/{u}/i,
    missing: /Oops! We can’t find that page|404/i,
  }),
  P("Dribbble", "https://dribbble.com/{u}", "media", {
    re: /^[A-Za-z0-9_\-]{3,30}$/,
    present: /class="profile-masthead|Available for work|Followers/i,
    missing: /Whoops, that page is gone|404/i,
  }),
  P("Unsplash", "https://unsplash.com/@{u}", "media", {
    re: /^[A-Za-z0-9_]{3,30}$/,
    present: /Photos by .* on Unsplash/i,
    missing: /Page not found|404/i,
  }),
  P("Flickr", "https://www.flickr.com/people/{u}/", "media", {
    re: /^[A-Za-z0-9_@.\-]{3,30}$/,
    present: /class="person-card|photostream/i,
    missing: /Page Not Found|404/i,
  }),
  P("Letterboxd", "https://letterboxd.com/{u}/", "media", {
    re: /^[A-Za-z0-9_]{2,15}$/,
    present: /’s profile • Letterboxd/i,
    missing: /Sorry, we can’t find the page|Letterboxd - Not Found/i,
  }),
  P("Goodreads", "https://www.goodreads.com/{u}", "media", {
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    present: /userProfileName/i,
    missing: /Page not found/i,
  }),
  P("Patreon", "https://www.patreon.com/{u}", "media", {
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    present: /"creator"\s*:\s*\{/i,
    missing: /404|This page could not be found|Page Not Found/i,
  }),
  P("Ko-fi", "https://ko-fi.com/{u}", "media", {
    re: /^[A-Za-z0-9_]{3,30}$/,
    present: /ko-fi\.com\/{u}/i,
    missing: /404|Page Not Found|creator doesn't exist/i,
  }),
  P("BuyMeACoffee", "https://buymeacoffee.com/{u}", "media", {
    re: /^[A-Za-z0-9_.\-]{3,30}$/,
    present: /is creating|Support .* on Buy Me a Coffee/i,
    missing: /Page not found|404/i,
  }),
  P("Gumroad", "https://{u}.gumroad.com/", "shop", {
    re: /^[a-z0-9_\-]{3,30}$/i,
    present: /gumroad\.com|creator_profile/i,
    missing: /404|Page not found/i,
  }),
  P("Fiverr", "https://www.fiverr.com/{u}", "shop", {
    re: /^[A-Za-z0-9_]{3,15}$/,
    present: /seller_card|member-since/i,
    missing: /Page Not Found|404/i,
  }),
  P("Pastebin", "https://pastebin.com/u/{u}", "forum", {
    re: /^[A-Za-z0-9_\-]{3,20}$/,
    present: /'s Pastebin/i,
    missing: /Not Found \(#404\)/i,
  }),
  P("SlideShare", "https://www.slideshare.net/{u}", "forum", {
    re: /^[A-Za-z0-9_\-]{3,30}$/,
    present: /Presentations by/i,
    missing: /404|Page Not Found/i,
  }),
];
