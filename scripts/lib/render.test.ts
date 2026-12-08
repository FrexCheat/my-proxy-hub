import { describe, expect, test } from "bun:test";
import { parseFile } from "./parse.ts";
import { ALL_STAR, APPROXIMATED, renderTopic } from "./render.ts";
import type { SourceType, TopicData } from "./types.ts";
import { Warnings } from "./warnings.ts";

function topic(files: { name: string; type: SourceType; text: string }[]): { data: TopicData; warnings: Warnings } {
  const data: TopicData = { domain: [], cidr: [] };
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
    expect(body(r.shadowrocketDomain)).toEqual([
      "DOMAIN-KEYWORD,ads",
      "DOMAIN-WILDCARD,cdn?.glob.com",
      "DOMAIN-WILDCARD,*.one.com",
      "DOMAIN-WILDCARD,*.sub.com",
      "DOMAIN-SUFFIX,suffix.com",
      "DOMAIN-SUFFIX,x.com",
    ]);
    expect(warnings.counts()).toEqual({
      "dropped (mihomo): DOMAIN-KEYWORD has no domain rule-set form": { "a/classical/t.list": 1 },
      "dropped (mihomo): DOMAIN-WILDCARD has no lossless domain rule-set form": { "a/classical/t.list": 1 },
      [APPROXIMATED]: { "b/domain/t.list": 1 },
    });
  });

  test("one-label `*` patterns: copied as written for mihomo, DOMAIN-WILDCARD (a superset) for shadowrocket", () => {
    const { data, warnings } = topic([
      {
        name: "a/domain/f.list",
        type: "domain",
        text: ["*", "*.*", "*.lan", "time.*.com", "+.stun.*.*", ".turn.*.*", "xbox.*.*.microsoft.com", "+.plain.com", ".plain2.com"].join("\n"),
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
    expect(body(r.shadowrocketDomain)).toEqual([
      "DOMAIN-WILDCARD,stun.*.*",
      "DOMAIN-WILDCARD,*.stun.*.*",
      "DOMAIN-WILDCARD,*.turn.*.*",
      "DOMAIN-WILDCARD,time.*.com",
      "DOMAIN-WILDCARD,xbox.*.*.microsoft.com",
      "DOMAIN-SUFFIX,plain.com",
      "DOMAIN-WILDCARD,*.plain2.com",
      "DOMAIN-WILDCARD,*.lan",
    ]);
    // `.plain2.com` is exact in Shadowrocket (its `*` crosses dots), so only the one-label patterns are reported.
    expect(warnings.counts()).toEqual({
      [APPROXIMATED]: { "a/domain/f.list": 5 },
      [ALL_STAR]: { "a/domain/f.list": 2 },
    });
  });

  test("entries that map to the same shadowrocket line are written once", () => {
    const { data, warnings } = topic([
      { name: "a/classical/t.list", type: "classical", text: "DOMAIN-WILDCARD,time.*.com\n" },
      { name: "b/domain/t.list", type: "domain", text: "time.*.com\n" },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(body(r.shadowrocketDomain)).toEqual(["DOMAIN-WILDCARD,time.*.com"]);
    expect(r.shadowrocketDomain[1]).toBe("# domain entries: 1");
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

  test("ipcidr: bare for mihomo; typed with and without no-resolve for shadowrocket; v4 before v6", () => {
    const { data, warnings } = topic([
      {
        name: "c/classical/t.list",
        type: "classical",
        text: "IP-CIDR6,2001:db8::/33,no-resolve\nIP-CIDR,10.0.0.0/25\nIP-CIDR,10.0.0.128/25\nIP-CIDR6,2001:db8:8000::/33",
      },
    ]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoIpcidr).toEqual(["10.0.0.0/24", "2001:db8::/32"]);
    expect(body(r.shadowrocketIpcidr)).toEqual(["IP-CIDR,10.0.0.0/24,no-resolve", "IP-CIDR6,2001:db8::/32,no-resolve"]);
    expect(body(r.shadowrocketIpcidrResolve)).toEqual(["IP-CIDR,10.0.0.0/24", "IP-CIDR6,2001:db8::/32"]);
  });

  test("a category with nothing to write yields no lines at all", () => {
    const { data, warnings } = topic([{ name: "a/ipcidr/t.list", type: "ipcidr", text: "1.1.1.1\n" }]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoDomain).toEqual([]);
    expect(r.shadowrocketDomain).toEqual([]);
    expect(r.mihomoIpcidr).toEqual(["1.1.1.1/32"]);
  });

  test("a keyword-only topic is empty for mihomo and a keyword rule for shadowrocket", () => {
    const { data, warnings } = topic([{ name: "a/classical/t.list", type: "classical", text: "DOMAIN-KEYWORD,tracker" }]);
    const r = renderTopic("t", data, warnings);
    expect(r.mihomoDomain).toEqual([]);
    expect(r.shadowrocketDomain.at(-1)).toBe("DOMAIN-KEYWORD,tracker");
  });
});
