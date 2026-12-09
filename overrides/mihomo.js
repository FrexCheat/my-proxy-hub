const iconBaseUrl = "https://cdn.jsdmirror.com/gh/FrexCheat/my-proxy-hub@main/icons/";
const ruleSetBaseUrl = "https://cdn.jsdmirror.com/gh/FrexCheat/my-proxy-hub@main/rules/mihomo/";

const ruleProviderCommonDomain = {
  type: "http",
  format: "mrs",
  interval: 86400,
  behavior: "domain",
};
const ruleProviderCommonIpcidr = {
  type: "http",
  format: "mrs",
  interval: 86400,
  behavior: "ipcidr",
};

const groupCommonSelect = {
  type: "select",
  timeout: 5000,
  "max-failed-times": 3,
  "empty-fallback": "REJECT",
  url: "https://www.apple.com/library/test/success.html",
};

const regionFilters = {
  HK: { filter: "(?i)(🇭🇰|香港|(?<![A-Za-z])HKG?(?![A-Za-z])|hong\\s*kong)" },
  TW: { filter: "(?i)(🇹🇼|台湾|台北|高雄|(?<![A-Za-z])TWN?(?![A-Za-z])|taiwan)" },
  JP: { filter: "(?i)(🇯🇵|日本|东京|大阪|京都|(?<![A-Za-z])JPN?(?![A-Za-z])|japan)" },
  SG: { filter: "(?i)(🇸🇬|新加坡|狮城|(?<![A-Za-z])SGP?(?![A-Za-z])|singapore)" },
  US: {
    filter:
      "(?i)(🇺🇸|美国|纽约|洛杉矶|旧金山|芝加哥|休斯顿|迈阿密|西雅图|波士顿|华盛顿|拉斯维加斯|圣何塞|(?<![A-Za-z])USA?(?![A-Za-z])|america|united\\s*states)",
  },
};

const excludeFilter = {
  "exclude-filter":
    "(?i)(^-|👇|🛩|入口|官网|Expire|Traffic|🇭🇰|香港|(?<![A-Za-z])HKG?(?![A-Za-z])|hong\\s*kong|🇯🇵|日本|东京|大阪|京都|(?<![A-Za-z])JPN?(?![A-Za-z])|japan|🇺🇸|美国|纽约|洛杉矶|旧金山|芝加哥|休斯顿|迈阿密|西雅图|波士顿|华盛顿|拉斯维加斯|圣何塞|(?<![A-Za-z])USA?(?![A-Za-z])|america|united\\s*states|🇸🇬|新加坡|狮城|(?<![A-Za-z])SGP?(?![A-Za-z])|singapore|🇹🇼|台湾|台北|高雄|(?<![A-Za-z])TWN?(?![A-Za-z])|taiwan)",
};

const proxiesDefault = ["默认代理", "香港节点", "台湾节点", "美国节点", "日本节点", "新加坡节点", "其他节点"];
const proxiesDirect = ["DIRECT", "默认代理", "香港节点", "台湾节点", "美国节点", "日本节点", "新加坡节点", "其他节点"];
const proxiesReject = ["REJECT", "REJECT-DROP", "PASS"];

/**
 * 判断字符串是否为 IP 地址（IPv4 或 IPv6）。
 * 用于从节点域名集合中排除纯 IP 的 server。
 *
 * 例子：
 *   isIpAddress("1.2.3.4")          → true
 *   isIpAddress("2001:db8::1")      → true
 *   isIpAddress("example.com")      → false
 */
function isIpAddress(server) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(server) || server.includes(":");
}

/**
 * IPv6 地址归一化：展开压缩写法、统一小写，便于等价比较（如 2A09:: 与 2a09:0:0:0:0:0:0:0）；
 * 非 IPv6 或非法写法原样返回
 */
function canonicalIp(ip) {
  if (typeof ip !== "string" || !ip.includes(":")) return ip;

  const halves = ip.trim().toLowerCase().split("::");
  if (halves.length > 2) return ip;

  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return ip;

  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill("0"), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return ip;

  const parts = groups.map((group) => parseInt(group, 16).toString(16));
  let bestStart = -1;
  let bestLength = 1;
  for (let i = 0; i < 8;) {
    if (parts[i] !== "0") {
      i++;
      continue;
    }
    let end = i;
    while (end < 8 && parts[end] === "0") end++;
    if (end - i > bestLength) {
      bestStart = i;
      bestLength = end - i;
    }
    i = end;
  }

  if (bestStart < 0) return parts.join(":");
  return `${parts.slice(0, bestStart).join(":")}::${parts.slice(bestStart + bestLength).join(":")}`;
}

/**
 * 统一 DNS 列表写法：数组原样、单值包成数组、空值忽略，并剔除空白项
 */
function toDnsList(raw) {
  return (Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw]).filter(
    (dns) => String(dns ?? "").trim() !== "",
  );
}

/**
 * 解析 DNS 地址的 host 与端口，兼容 scheme / userinfo / 方括号 IPv6 / 端口 / 路径 / 查询，
 * 并忽略 #策略组后缀；未写端口时统一按 53 处理
 */
function parseDnsAddress(dns) {
  const value = String(dns ?? "")
    .trim()
    .toLowerCase()
    .split("#", 1)[0]
    .trim();
  if (value.length === 0) return { host: "", port: "" };

  const schemeMatch = value.match(/^([a-z][a-z0-9+.-]*):\/\//);

  let rest = (schemeMatch ? value.slice(schemeMatch[0].length) : value).split(/[/?]/, 1)[0];
  rest = rest.slice(rest.lastIndexOf("@") + 1);
  if (rest.length === 0) return { host: "", port: "" };

  const bracketed = rest.match(/^\[([^\]]*)\](?::(\d+))?$/);
  if (bracketed) return { host: canonicalIp(bracketed[1]), port: bracketed[2] || "53" };

  if (rest.indexOf(":") === rest.lastIndexOf(":")) {
    const [host, port] = rest.split(":");
    return { host: canonicalIp(host), port: port || "53" };
  }

  return { host: canonicalIp(rest), port: "53" };
}

/**
 * 解析 listen 值（如 127.0.0.1:7874、[::1]:7874），返回归一化后的 { host, port }
 */
function parseListenValue(listenValue) {
  if (typeof listenValue !== "string") return { host: "", port: "" };

  const value = listenValue.trim().toLowerCase();
  if (value.length === 0) return { host: "", port: "" };

  const match = value.match(/^(?:\[([^\]]*)\]|([^:\]]*))(?::(\d+))?$/);
  if (!match) return { host: "", port: "" };

  return { host: canonicalIp((match[1] ?? match[2] ?? "").trim()), port: match[3] ?? "" };
}

/**
 * 回环地址：127.0.0.0/8、::1、::ffff:127.0.0.1、localhost
 */
function isLoopbackHost(host) {
  return (
    host === "localhost" ||
    host === "::1" ||
    host === "::ffff:127.0.0.1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
  );
}

/**
 * 判断已解析的 DNS 目标是否指向本地 listen 监听：
 * 1. listen 必须写成 host:port，未写端口时一律不判定为本地监听；
 * 2. DNS 端口需与 listen 端口一致（DNS 未写端口时按 53）；
 * 3. host 与 listen 的 host 相同；或 DNS 为回环地址且 listen 为通配（0.0.0.0 / ::）或回环地址。
 */
function isLocalListenTarget(target, listen) {
  if (!listen || listen.port.length === 0) return false;
  if (target.host.length === 0 || target.port !== listen.port) return false;
  if (target.host === listen.host) return true;

  const listenHost = listen.host;
  return (
    isLoopbackHost(target.host) &&
    (listenHost.length === 0 || listenHost === "0.0.0.0" || listenHost === "::" || isLoopbackHost(listenHost))
  );
}

/**
 * 判断单个 DNS 是否指向本地 listen 监听（解析后复用 isLocalListenTarget）
 */
function isLocalListenDns(dns, listen) {
  if (dns == null) return false;
  return isLocalListenTarget(parseDnsAddress(dns), listen);
}

/**
 * 计算 hosts 规则的匹配优先级（数字越大优先级越高）。
 * 精确匹配 > +.后缀匹配 > .后缀匹配 > 通配符匹配。
 *
 * 例子：
 *   hostSpecificity("example.com")   → 3  (精确)
 *   hostSpecificity("+.example.com") → 2  (+.后缀)
 *   hostSpecificity(".example.com")  → 1  (.后缀)
 *   hostSpecificity("*.example.com") → 0  (通配)
 */
function hostSpecificity(pattern) {
  if (pattern.startsWith("+.")) return 2;
  if (pattern.startsWith(".")) return 1;
  if (pattern.includes("*")) return 0;
  return 3;
}

/**
 * 判断一个域名规则（精确 / +. / . / *）是否匹配给定的域名集合。
 *
 * 例子：
 *   matchDomainPattern("example.com", "example.com")           → true
 *   matchDomainPattern("+.example.com", "a.b.example.com")     → true
 *   matchDomainPattern(".example.com", "a.example.com")        → true
 *   matchDomainPattern(".example.com", "example.com")          → false  (点开头不匹配自身)
 *   matchDomainPattern("*.example.com", "sub.example.com")     → true
 */
function matchDomainPattern(pattern, domains) {
  pattern = pattern.toLowerCase();
  if (!pattern.includes("*") && !pattern.startsWith("+.") && !pattern.startsWith(".")) {
    return typeof domains === "string"
      ? domains.toLowerCase() === pattern
      : [...domains].some((d) => d.toLowerCase() === pattern);
  }
  const domainList = typeof domains === "string" ? [domains.toLowerCase()] : [...domains].map((d) => d.toLowerCase());
  if (pattern.startsWith("+.")) {
    const suffix = pattern.slice(2);
    return domainList.some((domain) => domain === suffix || domain.endsWith(`.${suffix}`));
  }
  if (pattern.startsWith(".")) {
    const suffix = pattern.slice(1);
    return domainList.some((domain) => domain !== suffix && domain.endsWith(`.${suffix}`));
  }
  const patternParts = pattern.split(".");
  return domainList.some((domain) => {
    const domainParts = domain.split(".");
    return (
      patternParts.length === domainParts.length &&
      patternParts.every((part, index) => part === "*" || part === domainParts[index])
    );
  });
}

/**
 * 根据一组节点域名，预编译一个高效的匹配函数。
 * 返回的函数接收规则模式，快速判断该模式是否命中任何一个节点域名。
 *
 * 用途：过滤 nameserver-policy / fake-ip-filter 中与节点域名相关的条目。
 *
 * 例子：
 *   const match = createDomainMatcher(["a.example.com", "b.test.io"]);
 *   match("+.example.com")  → true
 *   match("test.io")        → false
 *   match("b.test.io")      → true
 */
function createDomainMatcher(domains) {
  const exact = new Set();
  const suffixes = new Set();
  const properSuffixes = new Set();
  const splitDomains = [];

  for (const raw of domains) {
    const domain = raw.toLowerCase();
    if (exact.has(domain)) continue;
    exact.add(domain);
    const parts = domain.split(".");
    splitDomains.push(parts);
    suffixes.add(domain);
    for (let i = 1; i < parts.length; i++) {
      const suffix = parts.slice(i).join(".");
      suffixes.add(suffix);
      properSuffixes.add(suffix);
    }
  }

  let wildcardIndex = null;
  const candidatesOf = (key) => {
    if (!wildcardIndex) {
      wildcardIndex = new Map();
      for (const parts of splitDomains) {
        for (let i = 0; i <= parts.length; i++) {
          const indexKey = `${parts.length}:${parts.slice(i).join(".")}`;
          const list = wildcardIndex.get(indexKey);
          if (list) list.push(parts);
          else wildcardIndex.set(indexKey, [parts]);
        }
      }
    }
    return wildcardIndex.get(key) || [];
  };

  return (rawPattern) => {
    const pattern = String(rawPattern).toLowerCase();
    if (pattern.startsWith("+.")) return suffixes.has(pattern.slice(2));
    if (pattern.startsWith(".")) return properSuffixes.has(pattern.slice(1));
    if (!pattern.includes("*")) return exact.has(pattern);
    const patternParts = pattern.split(".");
    const key = `${patternParts.length}:${patternParts.slice(patternParts.lastIndexOf("*") + 1).join(".")}`;
    return candidatesOf(key).some((parts) =>
      patternParts.every((part, index) => part === "*" || part === parts[index]),
    );
  };
}

/**
 * 根据 hosts 条目预编译一个查找函数。
 * 返回的函数接收一个域名，按优先级返回命中的 hosts 条目（精确 > +. > . > *）。
 *
 * 例子：
 *   const find = createHostFinder([
 *     ["example.com", "1.2.3.4"],
 *     ["+.cdn.com", "5.6.7.8"],
 *   ]);
 *   find("example.com")     → ["example.com", "1.2.3.4"]
 *   find("a.b.cdn.com")     → ["+.cdn.com", "5.6.7.8"]
 *   find("unknown.com")     → undefined
 */
function createHostFinder(hostEntries) {
  const exact = new Map();
  const plus = new Map();
  const dot = new Map();
  const wildcards = [];

  hostEntries.forEach((entry, index) => {
    const pattern = entry[0].toLowerCase();
    const level = hostSpecificity(pattern);
    if (level === 0) {
      wildcards.push(entry);
      return;
    }
    const [map, key] =
      level === 3 ? [exact, pattern] : level === 2 ? [plus, pattern.slice(2)] : [dot, pattern.slice(1)];
    if (!map.has(key)) map.set(key, { entry, index });
  });

  const firstOf = (map, keys) => {
    let found = null;
    for (const key of keys) {
      const item = map.get(key);
      if (item && (!found || item.index < found.index)) found = item;
    }
    return found?.entry;
  };

  return (domain) => {
    const exactEntry = exact.get(domain)?.entry;
    if (exactEntry) return exactEntry;
    const parts = domain.split(".");
    const suffixes = parts.map((_, i) => parts.slice(i).join("."));
    return (
      firstOf(plus, suffixes) ??
      firstOf(dot, suffixes.slice(1)) ??
      wildcards.find(([pattern]) => matchDomainPattern(pattern, domain))
    );
  };
}

/**
 * 用订阅配置中的 hosts 映射，改写节点的 server 字段。
 * 支持链式映射（a → b → c），并防止循环。
 *
 * 例子：
 *   hosts = { "node.example.com": "real.cdn.com", "real.cdn.com": "1.2.3.4" }
 *   节点 server 为 "node.example.com"
 *   → 最终被改写为 "1.2.3.4"
 */
function applyHostsToProxies(proxies, hosts) {
  if (!hosts || typeof hosts !== "object") return proxies;

  const hostEntries = Object.entries(hosts)
    .filter(
      ([, value]) => (typeof value === "string" && value.length > 0) || (Array.isArray(value) && value.length > 0),
    )
    .sort((a, b) => hostSpecificity(b[0]) - hostSpecificity(a[0]));

  if (hostEntries.length === 0) return proxies;

  const targetOf = (value) => {
    if (Array.isArray(value)) value = value.find((v) => typeof v === "string" && v.length > 0);
    return typeof value === "string" && value.length > 0 ? value : null;
  };

  const findHost = createHostFinder(hostEntries);
  const resolveCache = new Map();
  const resolve = (server) => {
    const cached = resolveCache.get(server);
    if (cached !== undefined) return cached;
    const seen = new Set();
    let current = server.toLowerCase();
    let result = server;
    while (!seen.has(current)) {
      seen.add(current);
      const entry = findHost(current);
      const target = entry && targetOf(entry[1]);
      if (!target) break;
      result = target;
      current = target.toLowerCase();
    }
    resolveCache.set(server, result);
    return result;
  };

  return proxies.map((proxy) => {
    if (typeof proxy.server !== "string") return proxy;
    const server = resolve(proxy.server);
    return server === proxy.server ? proxy : { ...proxy, server };
  });
}

function buildPrivateDnsAndHosts(config) {
  const originalDns = config.dns || {};
  const listen = parseListenValue(originalDns.listen);

  const proxyServerNameservers = toDnsList(originalDns["proxy-server-nameserver"]);

  const originalProxies = Array.isArray(config.proxies) ? config.proxies : [];

  // 判断 proxy-server-nameserver 是否指向本地监听
  const shouldRewriteByPsn = proxyServerNameservers.length === 1 && isLocalListenDns(proxyServerNameservers[0], listen);

  // 只依据 proxy-server-nameserver 判断是否需要 Hosts 改写
  // 不再读取或解析 nameserver-policy
  const shouldRewriteByHosts = proxyServerNameservers.length === 0 || shouldRewriteByPsn;

  // 使用机场原始 Hosts 改写代理节点
  const mappedProxies = shouldRewriteByHosts ? applyHostsToProxies(originalProxies, config.hosts) : originalProxies;

  // 同时保留改写前后的节点域名，防止 Hosts 将域名改成 IP 后
  // 原来与节点域名匹配的 fake-ip-filter 被遗漏
  const proxyDomains = new Set(
    [...originalProxies, ...mappedProxies]
      .filter((proxy) => typeof proxy.server === "string")
      .map((proxy) => proxy.server.toLowerCase())
      .filter((server) => !isIpAddress(server)),
  );

  const matchProxyDomain = createDomainMatcher(proxyDomains);

  // 提取与代理节点域名有关的机场 fake-ip-filter
  const originalFakeIpFilter = Array.isArray(originalDns["fake-ip-filter"]) ? originalDns["fake-ip-filter"] : [];

  const proxyFakeIpFilter = originalFakeIpFilter.filter((pattern) => matchProxyDomain(pattern));

  return {
    proxies: mappedProxies,
    proxyFakeIpFilter,
  };
}

// ========== Rule Providers ==========

function buildRuleProviders() {
  return {
    private: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/private.mrs`,
      path: "./ruleset/private.mrs",
    },
    private_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/private.mrs`,
      path: "./ruleset/private-ip.mrs",
    },
    fakeip_filter: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/fakeip-filter.mrs`,
      path: "./ruleset/fakeip-filter.mrs",
    },
    category_ads: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/category-ads.mrs`,
      path: "./ruleset/category-ads.mrs",
    },
    bilibili: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/bilibili.mrs`,
      path: "./ruleset/bilibili.mrs",
    },
    bilibili_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/bilibili.mrs`,
      path: "./ruleset/bilibili-ip.mrs",
    },
    douyin: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/douyin.mrs`,
      path: "./ruleset/douyin.mrs",
    },
    games_cn: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/games-cn.mrs`,
      path: "./ruleset/games-cn.mrs",
    },
    games_download_cn: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/games-download-cn.mrs`,
      path: "./ruleset/games-download-cn.mrs",
    },
    nvidia_cn: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/nvidia-cn.mrs`,
      path: "./ruleset/nvidia-cn.mrs",
    },
    apple_cn: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/apple-cn.mrs`,
      path: "./ruleset/apple-cn.mrs",
    },
    microsoft_cn: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/microsoft-cn.mrs`,
      path: "./ruleset/microsoft-cn.mrs",
    },
    cn: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/cn.mrs`,
      path: "./ruleset/cn.mrs",
    },
    cn_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/cn.mrs`,
      path: "./ruleset/cn-ip.mrs",
    },
    ai: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/ai.mrs`,
      path: "./ruleset/ai.mrs",
    },
    github: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/github.mrs`,
      path: "./ruleset/github.mrs",
    },
    apple: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/apple.mrs`,
      path: "./ruleset/apple.mrs",
    },
    apple_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/apple.mrs`,
      path: "./ruleset/apple-ip.mrs",
    },
    googlefcm: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/googlefcm.mrs`,
      path: "./ruleset/googlefcm.mrs",
    },
    google: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/google.mrs`,
      path: "./ruleset/google.mrs",
    },
    google_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/google.mrs`,
      path: "./ruleset/google-ip.mrs",
    },
    microsoft: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/microsoft.mrs`,
      path: "./ruleset/microsoft.mrs",
    },
    microsoft_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/microsoft.mrs`,
      path: "./ruleset/microsoft-ip.mrs",
    },
    cryptocurrency: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/cryptocurrency.mrs`,
      path: "./ruleset/cryptocurrency.mrs",
    },
    steam: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/steam.mrs`,
      path: "./ruleset/steam.mrs",
    },
    steam_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/steam.mrs`,
      path: "./ruleset/steam-ip.mrs",
    },
    tiktok: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/tiktok.mrs`,
      path: "./ruleset/tiktok.mrs",
    },
    tiktok_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/tiktok.mrs`,
      path: "./ruleset/tiktok-ip.mrs",
    },
    youtube: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/youtube.mrs`,
      path: "./ruleset/youtube.mrs",
    },
    twitch: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/twitch.mrs`,
      path: "./ruleset/twitch.mrs",
    },
    netflix: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/netflix.mrs`,
      path: "./ruleset/netflix.mrs",
    },
    netflix_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/netflix.mrs`,
      path: "./ruleset/netflix-ip.mrs",
    },
    spotify: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/spotify.mrs`,
      path: "./ruleset/spotify.mrs",
    },
    spotify_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/spotify.mrs`,
      path: "./ruleset/spotify-ip.mrs",
    },
    telegram: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/telegram.mrs`,
      path: "./ruleset/telegram.mrs",
    },
    telegram_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/telegram.mrs`,
      path: "./ruleset/telegram-ip.mrs",
    },
    twitter: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/twitter.mrs`,
      path: "./ruleset/twitter.mrs",
    },
    twitter_ip: {
      ...ruleProviderCommonIpcidr,
      url: `${ruleSetBaseUrl}ipcidr/twitter.mrs`,
      path: "./ruleset/twitter-ip.mrs",
    },
    discord: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/discord.mrs`,
      path: "./ruleset/discord.mrs",
    },
    meta: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/meta.mrs`,
      path: "./ruleset/meta.mrs",
    },
    paypal: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/paypal.mrs`,
      path: "./ruleset/paypal.mrs",
    },
    stripe: {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/stripe.mrs`,
      path: "./ruleset/stripe.mrs",
    },
    "geolocation-!cn": {
      ...ruleProviderCommonDomain,
      url: `${ruleSetBaseUrl}domain/geolocation-!cn.mrs`,
      path: "./ruleset/geolocation-!cn.mrs",
    },
  };
}

// ========== Proxy Groups ==========

function buildProxyGroups() {
  return [
    {
      name: "默认代理",
      ...groupCommonSelect,
      proxies: ["香港节点", "台湾节点", "美国节点", "日本节点", "新加坡节点", "其他节点"],
    },
    {
      name: "香港节点",
      ...groupCommonSelect,
      ...regionFilters.HK,
      "include-all": true,
      icon: `${iconBaseUrl}HongKong.svg`,
    },
    {
      name: "台湾节点",
      ...groupCommonSelect,
      ...regionFilters.TW,
      "include-all": true,
      icon: `${iconBaseUrl}Taiwan.svg`,
    },
    {
      name: "美国节点",
      ...groupCommonSelect,
      ...regionFilters.US,
      "include-all": true,
      icon: `${iconBaseUrl}America.svg`,
    },
    {
      name: "日本节点",
      ...groupCommonSelect,
      ...regionFilters.JP,
      "include-all": true,
      icon: `${iconBaseUrl}Japan.svg`,
    },
    {
      name: "新加坡节点",
      ...groupCommonSelect,
      ...regionFilters.SG,
      "include-all": true,
      icon: `${iconBaseUrl}Singapore.svg`,
    },
    {
      name: "其他节点",
      ...groupCommonSelect,
      ...excludeFilter,
      "include-all": true,
      "exclude-type": "DIRECT",
      icon: `${iconBaseUrl}WorldMap.svg`,
    },
    {
      name: "Final",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      "default-selected": "默认代理",
    },
    {
      name: "AdBlock",
      ...groupCommonSelect,
      proxies: proxiesReject,
      icon: `${iconBaseUrl}AdBlock.svg`,
    },
    {
      name: "Douyin",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      "default-selected": "DIRECT",
      icon: `${iconBaseUrl}Douyin.svg`,
    },
    {
      name: "BiliBili",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      "default-selected": "DIRECT",
      icon: `${iconBaseUrl}BiliBili.svg`,
    },
    {
      name: "AI",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      "default-selected": "美国节点",
      icon: `${iconBaseUrl}OpenAI.svg`,
    },
    {
      name: "GitHub",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}GitHub.svg`,
    },
    {
      name: "Steam",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      "default-selected": "DIRECT",
      icon: `${iconBaseUrl}Steam.svg`,
    },
    {
      name: "Apple",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      "default-selected": "DIRECT",
      icon: `${iconBaseUrl}Apple.svg`,
    },
    {
      name: "GoogleFCM",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      "default-selected": "DIRECT",
      icon: `${iconBaseUrl}FCM.svg`,
    },
    {
      name: "Google",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}Google.svg`,
    },
    {
      name: "Microsoft",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      "default-selected": "DIRECT",
      icon: `${iconBaseUrl}Microsoft.svg`,
    },
    {
      name: "Telegram",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}Telegram.svg`,
    },
    {
      name: "X",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}X.svg`,
    },
    {
      name: "Discord",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}Discord.svg`,
    },
    {
      name: "Meta",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}Meta.svg`,
    },
    {
      name: "TikTok",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      "default-selected": "美国节点",
      icon: `${iconBaseUrl}TikTok.svg`,
    },
    {
      name: "YouTube",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}YouTube.svg`,
    },
    {
      name: "Twitch",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}Twitch.svg`,
    },
    {
      name: "Netflix",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      icon: `${iconBaseUrl}Netflix.svg`,
    },
    {
      name: "Spotify",
      ...groupCommonSelect,
      proxies: proxiesDirect,
      icon: `${iconBaseUrl}Spotify.svg`,
    },
    {
      name: "PayPal",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      "default-selected": "美国节点",
      icon: `${iconBaseUrl}PayPal.svg`,
    },
    {
      name: "Stripe",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      "default-selected": "美国节点",
      icon: `${iconBaseUrl}Stripe.svg`,
    },
    {
      name: "Crypto",
      ...groupCommonSelect,
      proxies: proxiesDefault,
      "default-selected": "日本节点",
      icon: `${iconBaseUrl}Bitcoin.svg`,
    },
  ];
}

// ========== Rules ==========

function buildRules() {
  return [
    "RULE-SET,category_ads,AdBlock",

    "DOMAIN-SUFFIX,hellogithub.com,DIRECT",
    "DOMAIN-SUFFIX,alibabacloud.com,DIRECT",
    "DOMAIN-SUFFIX,zed.dev,默认代理",
    "DOMAIN-SUFFIX,moyuu.cc,默认代理",
    "DOMAIN-SUFFIX,kedaya.ai,默认代理",
    "DOMAIN-SUFFIX,context7.com,默认代理",

    "RULE-SET,private,DIRECT",

    "RULE-SET,douyin,Douyin",
    "RULE-SET,bilibili,BiliBili",

    "RULE-SET,cn,DIRECT",
    "RULE-SET,games_cn,DIRECT",
    "RULE-SET,games_download_cn,DIRECT",
    "RULE-SET,apple_cn,DIRECT",
    "RULE-SET,nvidia_cn,DIRECT",
    "RULE-SET,microsoft_cn,DIRECT",

    "RULE-SET,ai,AI",
    "RULE-SET,github,GitHub",

    "RULE-SET,steam,Steam",

    "RULE-SET,tiktok,TikTok",
    "RULE-SET,youtube,YouTube",
    "RULE-SET,twitch,Twitch",
    "RULE-SET,netflix,Netflix",

    "RULE-SET,spotify,Spotify",

    "RULE-SET,telegram,Telegram",
    "RULE-SET,twitter,X",
    "RULE-SET,discord,Discord",
    "RULE-SET,meta,Meta",

    "RULE-SET,paypal,PayPal",
    "RULE-SET,stripe,Stripe",
    "RULE-SET,cryptocurrency,Crypto",

    "RULE-SET,apple,Apple",
    "RULE-SET,googlefcm,GoogleFCM",
    "RULE-SET,google,Google",
    "RULE-SET,microsoft,Microsoft",

    "RULE-SET,geolocation-!cn,默认代理",

    // IP 规则集
    "RULE-SET,private_ip,DIRECT,no-resolve",
    "RULE-SET,private_ip,DIRECT",

    "RULE-SET,bilibili_ip,BiliBili",

    "RULE-SET,cn_ip,DIRECT",

    "RULE-SET,steam_ip,Steam",

    "RULE-SET,telegram_ip,Telegram",
    "RULE-SET,twitter_ip,X",

    "RULE-SET,tiktok_ip,TikTok",
    "RULE-SET,netflix_ip,Netflix",

    "RULE-SET,spotify_ip,Spotify",

    "RULE-SET,apple_ip,Apple",
    "RULE-SET,google_ip,Google",
    "RULE-SET,microsoft_ip,Microsoft",

    "MATCH,Final",
  ];
}

const chinaDns = ["https://223.5.5.5/dns-query#DIRECT", "https://1.12.12.12/dns-query#DIRECT"];

const trustDns = ["https://1.1.1.1/dns-query#默认代理", "https://8.8.8.8/dns-query#默认代理"];

function main(config) {
  const { proxies, proxyFakeIpFilter } = buildPrivateDnsAndHosts(config);

  config["mixed-port"] = 7890;
  config["socks-port"] = 0;
  config["redir-port"] = 0;
  config["port"] = 0;
  config["ipv6"] = false;
  config["mode"] = "rule";
  config["log-level"] = "info";
  config["bind-address"] = "*";
  config["unified-delay"] = true;
  config["tcp-concurrent"] = true;
  config["find-process-mode"] = "strict";

  config["profile"] = {
    "store-selected": true,
    "store-fake-ip": true,
  };

  config["dns"] = {
    enable: true,
    listen: "0.0.0.0:1053",
    ipv6: false,
    "prefer-h3": true,
    "use-hosts": true,
    "use-system-hosts": true,
    "respect-rules": false,
    "cache-algorithm": "arc",
    "default-nameserver": chinaDns,
    "proxy-server-nameserver": chinaDns,
    nameserver: trustDns,
    "direct-nameserver": chinaDns,
    "direct-nameserver-follow-policy": true,
    "nameserver-policy": {
      "rule-set:cn": chinaDns,
      "rule-set:private": "system",
    },
    "enhanced-mode": "fake-ip",
    "fake-ip-range": "198.18.0.1/15",
    "fake-ip-filter-mode": "blacklist",
    "fake-ip-filter": [
      "rule-set:cn",
      "rule-set:private",
      "rule-set:googlefcm",
      "rule-set:fakeip_filter",
      ...proxyFakeIpFilter,
    ],
    fallback: null,
    "fallback-filter": null,
  };

  config["hosts"] = {
    "services.googleapis.cn": "services.googleapis.com",
    "+.mcdn.bilivideo.com": ["0.0.0.0"],
    "+.mcdn.bilivideo.cn": ["0.0.0.0"],
    "+.edge.mountaintoys.cn": ["0.0.0.0"],
    "+.h2.smtcdns.net": ["0.0.0.0"],
  };

  config["sniffer"] = {
    enable: true,
    "parse-pure-ip": false,
    "force-dns-mapping": true,
    "override-destination": true,
    "skip-domain": ["Mijia Cloud", "+.push.apple.com"],
    sniff: {
      TLS: {
        ports: ["443", "8443"],
        "override-destination": true,
      },
      HTTP: {
        ports: ["80", "8080-8880"],
        "override-destination": true,
      },
      QUIC: {
        ports: ["443", "8443"],
      },
    },
  };

  if (proxies && proxies.length) {
    config["proxies"] = proxies;
  }

  config["rule-providers"] = buildRuleProviders();
  config["proxy-groups"] = buildProxyGroups();
  config["rules"] = buildRules();

  return config;
}
