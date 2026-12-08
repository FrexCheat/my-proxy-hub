import { describe, expect, test } from "bun:test";
import { applyKeywordCover, dedupDomains, parseKeyword, parseSetEntry, parseWildcard, sortDomains } from "./domain.ts";
import type { DomainEntry, DomainKind } from "./types.ts";

const origin = { file: "t", at: "L1" };
const d = (kind: DomainKind, value: string): DomainEntry => ({ kind, value, origin });
const show = (entries: DomainEntry[]) => entries.map((e) => `${e.kind}:${e.value}`).sort();

describe("parseSetEntry", () => {
  test("recognizes every mihomo domain-set form", () => {
    expect(parseSetEntry("Example.COM")).toEqual({ kind: "exact", value: "example.com" });
    expect(parseSetEntry("+.example.com")).toEqual({ kind: "suffix", value: "example.com" });
    expect(parseSetEntry(".example.com")).toEqual({ kind: "sub", value: "example.com" });
    expect(parseSetEntry("*.example.com")).toEqual({ kind: "single", value: "*.example.com" });
    expect(parseSetEntry("a.*.example.com")).toEqual({ kind: "single", value: "a.*.example.com" });
    expect(parseSetEntry("*")).toEqual({ kind: "single", value: "*" });
  });

  test("`+.` and `.` take labels with whole-label `*`, as mihomo does", () => {
    expect(parseSetEntry("+.stun.*.*")).toEqual({ kind: "suffix", value: "stun.*.*" });
    expect(parseSetEntry("+.*.com")).toEqual({ kind: "suffix", value: "*.com" });
    expect(parseSetEntry(".stun.*.*")).toEqual({ kind: "sub", value: "stun.*.*" });
  });

  test("rejects what mihomo would silently skip", () => {
    const bad = [
      "", "a..b.com", "a.com.", "+.", "+", ".", "..com", "a.com/path", "a b.com", "http://a.com",
      "a*.com", "*a.com", "a.+.com", "+.+.com", "+.a*.com", "+.stun.a*b.com", ".a*.com",
    ];
    for (const entry of bad) expect(parseSetEntry(entry)).toBeNull();
  });
});

describe("parseWildcard", () => {
  test("lossless forms are normalized", () => {
    expect(parseWildcard("example.com")).toEqual({ kind: "exact", value: "example.com" });
    expect(parseWildcard("*.example.com")).toEqual({ kind: "sub", value: "example.com" });
  });

  test("anything with an inner or partial wildcard stays a glob", () => {
    expect(parseWildcard("a*.example.com")).toEqual({ kind: "wildcard", value: "a*.example.com" });
    expect(parseWildcard("cdn?.example.com")).toEqual({ kind: "wildcard", value: "cdn?.example.com" });
    expect(parseWildcard("*.*.example.com")).toEqual({ kind: "wildcard", value: "*.*.example.com" });
    expect(parseWildcard("*.example.*")).toEqual({ kind: "wildcard", value: "*.example.*" });
  });

  test("character classes and junk are rejected", () => {
    expect(parseWildcard("cdn[0-9].example.com")).toEqual({ error: "char-class" });
    expect(parseWildcard("a b.com")).toEqual({ error: "invalid" });
  });
});

describe("parseKeyword", () => {
  test("is literal", () => {
    expect(parseKeyword("Google")).toBe("google");
    expect(parseKeyword("goo*gle")).toBeNull();
  });
});

describe("dedupDomains", () => {
  test("removes duplicates", () => {
    expect(show(dedupDomains([d("exact", "a.com"), d("exact", "a.com")]))).toEqual(["exact:a.com"]);
  });

  test("a suffix covers itself and everything below it, but not look-alikes", () => {
    const out = dedupDomains([
      d("suffix", "x.com"),
      d("exact", "x.com"),
      d("exact", "a.x.com"),
      d("sub", "x.com"),
      d("suffix", "b.a.x.com"),
      d("single", "*.x.com"),
      d("wildcard", "cdn*.x.com"),
      d("exact", "ax.com"),
      d("suffix", "notx.com"),
      d("wildcard", "a*x.com"),
    ]);
    expect(show(out)).toEqual(["exact:ax.com", "suffix:notx.com", "suffix:x.com", "wildcard:a*x.com"]);
  });

  test("a sub-only entry covers everything below it", () => {
    const out = dedupDomains([d("sub", "x.com"), d("exact", "a.x.com"), d("suffix", "a.x.com"), d("sub", "b.a.x.com"), d("single", "*.x.com")]);
    expect(show(out)).toEqual(["sub:x.com"]);
  });

  test("labels with `*` are compared as written: only an identical tail covers", () => {
    const out = dedupDomains([d("suffix", "stun.*.*"), d("single", "a.stun.*.*"), d("exact", "a.stun.b.c"), d("sub", "stun.*.*")]);
    expect(show(out)).toEqual(["exact:a.stun.b.c", "suffix:stun.*.*"]);
  });

  test("apex + sub-only merge into a suffix, which then covers the rest", () => {
    const out = dedupDomains([d("exact", "x.com"), d("sub", "x.com"), d("exact", "a.x.com")]);
    expect(show(out)).toEqual(["suffix:x.com"]);
  });

  test("unrelated entries survive and keywords are untouched", () => {
    const out = dedupDomains([d("suffix", "a.com"), d("suffix", "b.com"), d("keyword", "a.com")]);
    expect(show(out)).toEqual(["keyword:a.com", "suffix:a.com", "suffix:b.com"]);
  });

  test("scope is the given list only", () => {
    // Callers pass one topic at a time; entries of other topics must never be able to cover these.
    expect(show(dedupDomains([d("exact", "a.x.com")]))).toEqual(["exact:a.x.com"]);
  });
});

describe("applyKeywordCover", () => {
  test("drops entries containing a keyword and longer keywords", () => {
    const out = applyKeywordCover([
      d("keyword", "google"),
      d("keyword", "googleapis"),
      d("exact", "www.google.com"),
      d("suffix", "gstatic.com"),
      d("sub", "mygoogle.net"),
      d("wildcard", "g*.example.com"),
      d("wildcard", "google*.example.com"),
    ]);
    expect(show(out)).toEqual(["keyword:google", "suffix:gstatic.com", "wildcard:g*.example.com"]);
  });

  test("is a no-op without keywords", () => {
    const list = [d("exact", "a.com")];
    expect(applyKeywordCover(list)).toBe(list);
  });
});

describe("sortDomains", () => {
  test("groups by registrable domain via reversed labels", () => {
    const out = sortDomains([d("exact", "b.org"), d("exact", "a.example.com"), d("suffix", "example.com"), d("exact", "z.com")]);
    expect(out.map((e) => e.value)).toEqual(["example.com", "a.example.com", "z.com", "b.org"]);
  });
});
