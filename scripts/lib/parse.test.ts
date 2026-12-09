import { describe, expect, test } from "bun:test";
import { extractLines, parseEntryString, parseFile } from "./parse.ts";
import type { SourceType, TopicData } from "./types.ts";
import { Warnings } from "./warnings.ts";

function parse(text: string, ext: string, type: SourceType, file = "resources/v/t/x") {
  const data: TopicData = { domain: [], cidr: [], classical: [] };
  const warnings = new Warnings();
  parseFile(data, text, file, ext, type, warnings);
  return {
    data,
    warnings,
    domains: data.domain.map((e) => `${e.kind}:${e.value}`),
    cidrs: data.cidr.length,
    classical: data.classical.map((e) => `${e.type}:${e.value}`),
  };
}

describe("extractLines", () => {
  test("text files: comments, blanks, quotes, list dashes, CRLF, BOM", () => {
    const text = "\uFEFF# c\r\n\r\n// c2\r\n'a.com'\r\n- b.com\r\n\"+.c.com\"\r\n";
    expect(extractLines(text, ".list", "f").map((l) => [l.at, l.text])).toEqual([
      ["L4", "a.com"],
      ["L5", "b.com"],
      ["L6", "+.c.com"],
    ]);
  });

  test("yaml files: payload items, numbered", () => {
    const lines = extractLines("payload:\n  - 'a.com'\n  - +.b.com\n  - DOMAIN,c.com\n", ".yaml", "f");
    expect(lines.map((l) => [l.at, l.text])).toEqual([
      ["#1", "a.com"],
      ["#2", "+.b.com"],
      ["#3", "DOMAIN,c.com"],
    ]);
  });

  test("yaml without payload is an error", () => {
    expect(() => extractLines("rules: []\n", ".yml", "f.yml")).toThrow("no `payload`");
    expect(() => extractLines("- a\n", ".yaml", "f.yaml")).toThrow("no `payload`");
  });
});

describe("classical parsing", () => {
  test("maps supported rule types and ignores trailing parameters", () => {
    const r = parse(
      [
        "DOMAIN,Www.Example.com",
        "DOMAIN-SUFFIX,example.org,extended-matching",
        "DOMAIN-KEYWORD,Google",
        "DOMAIN-WILDCARD,*.wild.com",
        "DOMAIN-WILDCARD,a?.wild.com",
        "DOMAIN-WILDCARD,exact.wild.com",
        "IP-CIDR,1.1.1.0/24,no-resolve",
        "IP-CIDR6,2001:db8::/32,no-resolve",
      ].join("\n"),
      ".list",
      "classical",
    );
    expect(r.domains).toEqual([
      "exact:www.example.com",
      "suffix:example.org",
      "keyword:google",
      "sub:wild.com",
      "wildcard:a?.wild.com",
      "exact:exact.wild.com",
    ]);
    expect(r.cidrs).toBe(2);
    expect(r.warnings.total).toBe(0);
  });

  test("PROCESS-NAME and DOMAIN-REGEX are kept as written; a regex may contain commas", () => {
    const r = parse(
      ["PROCESS-NAME,curl", "process-name,Some App.exe", "DOMAIN-REGEX,^(a|b),c\\.example\\.com$", "DOMAIN-REGEX,^x$,extra"].join("\n"),
      ".list",
      "classical",
    );
    expect(r.classical).toEqual([
      "PROCESS-NAME:curl",
      "PROCESS-NAME:Some App.exe",
      "DOMAIN-REGEX:^(a|b),c\\.example\\.com$",
      "DOMAIN-REGEX:^x$,extra",
    ]);
    expect(r.domains).toEqual([]);
    expect(r.warnings.total).toBe(0);
  });

  test("an empty process name or regex is dropped", () => {
    const r = parse("PROCESS-NAME,\nDOMAIN-REGEX,", ".list", "classical");
    expect(r.classical).toEqual([]);
    expect(Object.keys(r.warnings.counts()).sort()).toEqual(["dropped: invalid domain regex", "dropped: invalid process name"]);
  });

  test("known but inexpressible types are dropped with a warning naming file and position", () => {
    const r = parse("IP-ASN,13335\nGEOIP,CN\nDOMAIN,a.com\nAND,((DOMAIN,a.com),(NETWORK,UDP))\nip-asn,15169", ".list", "classical", "resources/v/classical/t.list");
    expect(r.domains).toEqual(["exact:a.com"]);
    expect(r.warnings.counts()).toEqual({
      "dropped: unsupported rule type IP-ASN": { "resources/v/classical/t.list": 2 },
      "dropped: unsupported rule type GEOIP": { "resources/v/classical/t.list": 1 },
      "dropped: unsupported rule type AND": { "resources/v/classical/t.list": 1 },
    });
  });

  test("an unknown rule type aborts, naming the location", () => {
    expect(() => parse("DOMAIN,a.com\nDOMIAN-SUFFIX,b.com", ".list", "classical", "r.list")).toThrow('r.list:L2: unknown rule type "DOMIAN-SUFFIX"');
  });

  test("invalid values are dropped, not guessed", () => {
    const r = parse("DOMAIN-SUFFIX,.leading.com\nDOMAIN,a b.com\nDOMAIN-WILDCARD,cdn[0-9].x.com\nIP-CIDR,999.1.1.1/8\nDOMAIN-KEYWORD,", ".list", "classical");
    expect(r.domains).toEqual([]);
    expect(r.cidrs).toBe(0);
    expect(Object.keys(r.warnings.counts()).sort()).toEqual([
      "dropped: DOMAIN-WILDCARD with [...] character class",
      "dropped: invalid CIDR",
      "dropped: invalid domain",
    ]);
  });

  test("cidr host bits are cleared with a warning", () => {
    const r = parse("IP-CIDR,1.2.3.4/24", ".list", "classical");
    expect(r.data.cidr[0]?.addr).toBe(0x01020300n);
    expect(Object.keys(r.warnings.counts())).toEqual(["normalized: CIDR host bits cleared"]);
  });
});

describe("domain and ipcidr files", () => {
  test("domain files use set syntax", () => {
    const r = parse("a.com\n+.b.com\n.c.com\n*.d.com\nbad..com\n", ".txt", "domain");
    expect(r.domains).toEqual(["exact:a.com", "suffix:b.com", "sub:c.com", "single:*.d.com"]);
    expect(r.warnings.total).toBe(1);
  });

  test("ipcidr files take bare addresses and prefixes, v4 and v6, and reject domains", () => {
    const r = parse("1.1.1.1\n2.0.0.0/8\n2001:db8::/32\nexample.com\n", ".list", "ipcidr");
    expect(r.cidrs).toBe(3);
    expect(r.warnings.counts()).toEqual({ "dropped: invalid CIDR": { "resources/v/t/x": 1 } });
  });
});

describe("parseEntryString", () => {
  test("accepts classical, bare cidr and set syntax, normalized", () => {
    expect(parseEntryString("DOMAIN-SUFFIX,Example.com").domain[0]).toMatchObject({ kind: "suffix", value: "example.com" });
    expect(parseEntryString("DOMAIN-WILDCARD,*.example.com").domain[0]).toMatchObject({ kind: "sub", value: "example.com" });
    expect(parseEntryString("+.example.com").domain[0]).toMatchObject({ kind: "suffix", value: "example.com" });
    expect(parseEntryString("example.com").domain[0]).toMatchObject({ kind: "exact" });
    expect(parseEntryString("1.2.3.4/24").cidr[0]).toMatchObject({ v: 4, len: 24, addr: 0x01020300n });
    expect(parseEntryString("IP-CIDR,10.0.0.0/8,no-resolve").cidr).toHaveLength(1);
    expect(parseEntryString("PROCESS-NAME,curl").classical[0]).toMatchObject({ type: "PROCESS-NAME", value: "curl" });
  });

  test("garbage is an error", () => {
    expect(() => parseEntryString("a b c")).toThrow("cannot parse");
    expect(() => parseEntryString("GEOIP,CN")).toThrow("cannot parse");
  });
});
