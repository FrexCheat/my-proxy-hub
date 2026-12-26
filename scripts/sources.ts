import type { Source } from "./lib/download-plan.ts";

/**
 * Upstream rule sets fetched by `bun run download` into resources/.
 *
 * A vendor/type/topic with one source is stored as <topic>.<ext>. With several, all of them are stored as
 * <topic>/<label>.<ext> and merged on build; <label> defaults to the file name in the URL path.
 * Set `ext` when the URL path has no .list/.txt/.yaml/.yml extension, and `label` when it has no usable file name.
 *
 *   { vendor: "acme", type: "classical", topic: "openai", url: "https://example.com/openai.yaml" },
 *   { vendor: "acme", type: "domain", topic: "api", url: "https://example.com/export?name=api", ext: ".txt" },
 */
export const sources: Source[] = [
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "private",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/private.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "private",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/private.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "category-ads",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/category-ads-all.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "fakeip-filter",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/fakeip-filter.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "connectivity-check",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/connectivity-check.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "games-cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/category-games@cn.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "games-download-cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/category-game-platforms-download@cn.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/cn.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/cn.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "nvidia-cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/nvidia@cn.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "apple-cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/apple@cn.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "microsoft-cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/microsoft@cn.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "geolocation-cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/geolocation-cn.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "ai",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/category-ai-!cn.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "github",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/github.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "google",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/google.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "google",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/google.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "googlefcm",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/googlefcm.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "microsoft",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/microsoft.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "microsoft",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/microsoft.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "apple",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/apple.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "apple",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/apple.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "telegram",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/telegram.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "telegram",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/telegram.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "twitter",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/x.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "twitter",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/twitter.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "twitter",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/twitter.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "meta",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/meta.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "discord",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/discord.list",
  },
  {
    vendor: "blackmatrix7",
    type: "classical",
    topic: "discord",
    url: "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Discord/Discord.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "spotify",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/spotify.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "spotify",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/spotify.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "netflix",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/netflix.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "netflix",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/netflix.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "emby",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/category-emby.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "youtube",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/youtube.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "tiktok",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/tiktok.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "tiktok",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/tiktok.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "twitch",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/twitch.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "steam",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/steam.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "steam",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/steam.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "cryptocurrency",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/category-cryptocurrency.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "paypal",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/paypal.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "stripe",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/stripe.list",
  },
  {
    vendor: "bett-rules",
    type: "domain",
    topic: "geolocation-!cn",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/geolocation-!cn.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "douyin",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/douyin.list",
  },

  {
    vendor: "bett-rules",
    type: "domain",
    topic: "bilibili",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geosite/bilibili.list",
  },
  {
    vendor: "bett-rules",
    type: "ipcidr",
    topic: "bilibili",
    url: "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/geoip/bilibili.list",
  },
  {
    vendor: "QuixoticHeart",
    type: "classical",
    topic: "bilibili",
    url: "https://cdn.jsdelivr.net/gh/QuixoticHeart/rule-set@ruleset/meta/bilibili.list",
  },
];
