import { describe, expect, test } from "bun:test";
import { parseFile } from "./parse.ts";
import { renderTopic, STAR_DROPPED, unsupportedInShadowrocket } from "./render.ts";
import type { SourceType, TopicData } from "./types.ts";
import { Warnings } from "./warnings.ts";

function topic(files: { name: string; type: SourceType; text: string }[]): { data: TopicData; warnings: Warnings } {
  const data: TopicData = { domain: [], cidr: [], classical: [] };
  const warnings = new Warnings();
  for (const f of files) parseFile(data, f.text, f.name, ".list", f.type, warnings);
  return { data, warnings };
}

const body = (lines: string[]) => lines.filter((l) => !l.startsWith("#"));

describe("renderTopic", () => {
  test("domains: one normalized set, mapped per platform", () => {
    const { data, warnings } = topic([
      {
        name: "a/classical/t.list",
        type: "classical",
        text: [
          "DOMAIN,x.com", // covered by +.x.com from the other file
          "DOMAIN-SUFFIX,suffix.com",
          "DOMAIN,deep.suffix.com", // covered by suffix.com
          "DOMAIN-WILDCARD,*.sub.com", // lossless: same as .sub.com
          "DOMAIN-WILDCARD,cdn?.glob.com",
          "DOMAIN-KEYWORD,ads",
          "DOMAIN,ads.example.com", // kept for mihomo (no keyword there), covered for shadowrocket
        ].join("\n"),
      },
      { name: "b/domain/t.list", type: "domain", text: "+.x.com\n*.one.com\n.sub.com\n" },
    ]);
    const r = renderTopic("t", data, warnings);

    expect(r.mihomoDomain).toEqual(["ads.example.com", "*.one.com", ".sub.com", "+.suffix.com", "+.x.com"]);
    expect(r.mihomoClassical).toEqual(["DOMAIN-KEYWORD,ads", "DOMAIN-WILDCARD,cdn?.glob.com"]);
    expect(body(r.shadowrocketDomain)).toEqual([
      "DOMAIN-KEYWORD,ads",
      "DOMAIN-WILDCARD,cdn?.glob.com",
      "DOMAIN-WILDCARD,*.sub.com",
      "DOMAIN-SUFFIX,suffix.com",
      "DOMAIN-SUFFIX,x.com",
    ]);
    // `*.one.com` is mihomo's one-label `*`: dropped for shadowrocket. Keyword and wildcard are not lost for mihomo.
    expect(warnings.counts()).toEqual({ [STAR_DROPPED]: { "b/domain/t.list": 1 } });
  });

  test("mihomo's one-label `*` patterns are copied as written for mihomo and dropped for shadowrocket", () => {
    const { data, warnings } = topic([
      {
        name: "a/domain/f.list",
        type: "domain",
        text: [
          "*",
          "*.*",
          "*.lan",
          "time.*.com",
          "+.stun.*.*",
          ".turn.*.*",
          "xbox.*.*.microsoft.com",
          "+.plain.com",
          ".plain2.com",
        ].join("\n"),
      },
    ]);
    const r = renderTopic("f", data, warnings);

    expect(r.mihomoDomain).toEqual([
      "*",
      "*.*",
      "+.stun.*.*",
      ".turn.*.*",
      "time.*.com",
      "xbox.*.*.microsoft.com",
      "+.plain.com",
      ".plain2.com",
      "*.lan",
    ]);
    expect(body(r.shadowrocketDomain)).toEqual(["DOMAIN-SUFFIX,plain.com", "DOMAIN-WILDCARD,*.plain2.com"]);
    expect(warnings.counts()).toEqual({ [STAR_DROPPED]: { "a/domain/f.list": 7 } });
  });

  test("a topic whose only domains use one-label `*` has no shadowrocket domain file", () => {
    const { data, warnings } = topic([{ name: "a/domain/f.list", type: "domain", text: "*.lan\nstun.*.*\n" }]);
    const r = renderTopic("f", data, warnings);
    expect(r.shadowrocketDomain).toEqual([]);
    expect(r.mihomoDomain).toEqual(["stun.*.*", "*.lan"]);
  });

  test("classical DOMAIN-WILDCARD is kept as written; the same pattern from a domain file is a one-label `*`", () => {
    const { data, warnings } = topic([
      { name: "a/classical/t.list", type: "classical", text: "DOMAIN-WILDCARD,time.*.com\n" },
      { name: "b/domain/t.list", type: "domain", text: "time.*.com\n" },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(body(r.shadowrocketDomain)).toEqual(["DOMAIN-WILDCARD,time.*.com"]);
    expect(r.shadowrocketDomain[1]).toBe("# domain entries: 1");
    expect(r.mihomoDomain).toEqual(["time.*.com"]);
    expect(r.mihomoClassical).toEqual(["DOMAIN-WILDCARD,time.*.com"]);
    expect(warnings.counts()).toEqual({ [STAR_DROPPED]: { "b/domain/t.list": 1 } });
  });

  test("shadowrocket header lists topic, count and only the files that contributed entries of that kind", () => {
    const { data, warnings } = topic([
      { name: "b/domain/t.list", type: "domain", text: "b.com\n" },
      { name: "a/domain/t.list", type: "domain", text: "a.com\n" },
      { name: "c/ipcidr/t.list", type: "ipcidr", text: "1.1.1.1\n" },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(r.shadowrocketDomain).toEqual([
      "# topic: t",
      "# domain entries: 2",
      "# sources:",
      "#   a/domain/t.list",
      "#   b/domain/t.list",
      "DOMAIN,a.com",
      "DOMAIN,b.com",
    ]);
    expect(r.shadowrocketIpcidr).toEqual([
      "# topic: t",
      "# ipcidr entries: 1",
      "# sources:",
      "#   c/ipcidr/t.list",
      "IP-CIDR,1.1.1.1/32,no-resolve",
    ]);
  });

  test("ipcidr: bare for mihomo; IP-CIDR for both families with and without no-resolve for shadowrocket; v4 before v6", () => {
    const { data, warnings } = topic([
      {
        name: "c/classical/t.list",
        type: "classical",
        text: "IP-CIDR6,2001:db8::/33,no-resolve\nIP-CIDR,10.0.0.0/25\nIP-CIDR,10.0.0.128/25\nIP-CIDR6,2001:db8:8000::/33",
      },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoIpcidr).toEqual(["10.0.0.0/24", "2001:db8::/32"]);
    expect(body(r.shadowrocketIpcidr)).toEqual(["IP-CIDR,10.0.0.0/24,no-resolve", "IP-CIDR,2001:db8::/32,no-resolve"]);
    expect(body(r.shadowrocketIpcidrResolve)).toEqual(["IP-CIDR,10.0.0.0/24", "IP-CIDR,2001:db8::/32"]);
  });

  test("a category with nothing to write yields no lines at all", () => {
    const { data, warnings } = topic([{ name: "a/ipcidr/t.list", type: "ipcidr", text: "1.1.1.1\n" }]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoDomain).toEqual([]);
    expect(r.mihomoClassical).toEqual([]);
    expect(r.shadowrocketDomain).toEqual([]);
    expect(r.mihomoIpcidr).toEqual(["1.1.1.1/32"]);
  });

  test("a keyword-only topic is a classical rule for mihomo and a keyword rule for shadowrocket, with no warnings", () => {
    const { data, warnings } = topic([{ name: "a/classical/t.list", type: "classical", text: "DOMAIN-KEYWORD,tracker" }]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoDomain).toEqual([]);
    expect(r.mihomoClassical).toEqual(["DOMAIN-KEYWORD,tracker"]);
    expect(r.shadowrocketDomain.at(-1)).toBe("DOMAIN-KEYWORD,tracker");
    expect(warnings.total).toBe(0);
  });
});

describe("mihomo classical rule set", () => {
  test("holds keyword, wildcard, regex and process rules, grouped by type, sorted, identical lines once", () => {
    const { data, warnings } = topic([
      {
        name: "a/classical/t.list",
        type: "classical",
        text: [
          "PROCESS-NAME,curl",
          "DOMAIN-REGEX,^ad[0-9]+\\.example\\.com$",
          "DOMAIN-KEYWORD,zzz",
          "DOMAIN-KEYWORD,aaa",
          "DOMAIN-WILDCARD,cdn?.x.org",
          "PROCESS-NAME,curl",
          "DOMAIN-SUFFIX,plain.com",
          "IP-CIDR,1.1.1.0/24",
        ].join("\n"),
      },
      { name: "b/classical/t.list", type: "classical", text: "DOMAIN-KEYWORD,aaa\nPROCESS-NAME,Another App.exe\n" },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoClassical).toEqual([
      "DOMAIN-KEYWORD,aaa",
      "DOMAIN-KEYWORD,zzz",
      "DOMAIN-WILDCARD,cdn?.x.org",
      "DOMAIN-REGEX,^ad[0-9]+\\.example\\.com$",
      "PROCESS-NAME,Another App.exe",
      "PROCESS-NAME,curl",
    ]);
    // Plain domains and CIDRs stay in their own rule sets.
    expect(r.mihomoDomain).toEqual(["+.plain.com"]);
    expect(r.mihomoIpcidr).toEqual(["1.1.1.0/24"]);
  });

  test("keeps a keyword or wildcard that a suffix in the domain set covers", () => {
    const { data, warnings } = topic([
      {
        name: "a/classical/t.list",
        type: "classical",
        text: "DOMAIN-SUFFIX,x.com\nDOMAIN-WILDCARD,a?.x.com\nDOMAIN-KEYWORD,x.com",
      },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoDomain).toEqual(["+.x.com"]);
    expect(r.mihomoClassical).toEqual(["DOMAIN-KEYWORD,x.com", "DOMAIN-WILDCARD,a?.x.com"]);
  });

  test("regex and process rules are dropped for shadowrocket with a warning each", () => {
    const { data, warnings } = topic([
      { name: "a/classical/t.list", type: "classical", text: "PROCESS-NAME,curl\nDOMAIN-REGEX,^a$\nDOMAIN,a.com" },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(body(r.shadowrocketDomain)).toEqual(["DOMAIN,a.com"]);
    expect(warnings.counts()).toEqual({
      [unsupportedInShadowrocket("PROCESS-NAME")]: { "a/classical/t.list": 1 },
      [unsupportedInShadowrocket("DOMAIN-REGEX")]: { "a/classical/t.list": 1 },
    });
  });
});

describe("renderTopic platforms", () => {
  const input = () =>
    topic([
      { name: "a/classical/t.list", type: "classical", text: "PROCESS-NAME,curl\nDOMAIN-KEYWORD,k\nDOMAIN,a.com\nIP-CIDR,1.1.1.0/24" },
      { name: "b/domain/t.list", type: "domain", text: "*.lan\n" },
    ]);

  test("a disabled platform gets no lines and no warnings", () => {
    const off = input();
    const noSr = renderTopic("t", off.data, off.warnings, { mihomo: true, shadowrocket: false });
    expect(noSr.shadowrocketDomain).toEqual([]);
    expect(noSr.shadowrocketIpcidr).toEqual([]);
    expect(noSr.shadowrocketIpcidrResolve).toEqual([]);
    expect(noSr.mihomoClassical).toEqual(["DOMAIN-KEYWORD,k", "PROCESS-NAME,curl"]);
    expect(off.warnings.total).toBe(0);

    const noMihomo = input();
    const r = renderTopic("t", noMihomo.data, noMihomo.warnings, { mihomo: false, shadowrocket: true });
    expect(r.mihomoDomain).toEqual([]);
    expect(r.mihomoIpcidr).toEqual([]);
    expect(r.mihomoClassical).toEqual([]);
    expect(body(r.shadowrocketDomain)).toEqual(["DOMAIN,a.com", "DOMAIN-KEYWORD,k"]);
    expect(Object.keys(noMihomo.warnings.counts()).sort()).toEqual(
      [STAR_DROPPED, unsupportedInShadowrocket("PROCESS-NAME")].sort(),
    );
  });

  test("both platforms are rendered by default", () => {
    const both = input();
    const r = renderTopic("t", both.data, both.warnings);
    expect(r.mihomoDomain.length).toBeGreaterThan(0);
    expect(r.shadowrocketDomain.length).toBeGreaterThan(0);
  });
});
