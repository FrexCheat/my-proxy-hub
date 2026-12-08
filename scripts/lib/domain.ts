import type { DomainEntry, DomainKind } from "./types.ts";

/** A literal hostname: no wildcards, no empty labels, no whitespace or separators. Returns lowercase or null. */
export function parseLiteralName(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (s === "" || /[\s,/*?[\]+:]/.test(s)) return null;
  if (s.startsWith(".") || s.endsWith(".") || s.includes("..")) return null;
  return s;
}

export type SetSyntax = { kind: "exact" | "suffix" | "sub" | "single"; value: string };

/**
 * Labels of a mihomo domain-set pattern: each is a literal or a whole-label `*` (exactly one label).
 * Returns lowercase, or null for what mihomo skips (empty or trailing-dot labels, partial wildcards like `a*`, `+` inside).
 */
function parsePatternLabels(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (s === "" || /[\s,/?[\]+:]/.test(s)) return null;
  if (s.startsWith(".") || s.endsWith(".") || s.includes("..")) return null;
  for (const label of s.split(".")) {
    if (label.includes("*") && label !== "*") return null;
  }
  return s;
}

/**
 * Parses one line of a mihomo `domain` rule set: `x`, `+.x`, `.x`, `*.x`, `a.*.x`, and `+.` / `.` in front of
 * labels that include whole-label `*` (`+.stun.*.*`). Mirrors mihomo's own validation
 * (component/trie ValidAndSplitDomain); checked against `mihomo convert-ruleset`.
 */
export function parseSetEntry(raw: string): SetSyntax | null {
  const s = raw.trim().toLowerCase();
  if (s.startsWith("+.")) {
    const labels = parsePatternLabels(s.slice(2));
    return labels ? { kind: "suffix", value: labels } : null;
  }
  if (s.startsWith(".")) {
    const labels = parsePatternLabels(s.slice(1));
    return labels ? { kind: "sub", value: labels } : null;
  }
  const labels = parsePatternLabels(s);
  if (!labels) return null;
  return { kind: labels.includes("*") ? "single" : "exact", value: labels };
}

/**
 * Maps a classical `DOMAIN-WILDCARD` pattern (`*` crosses dots, `?` is one char) to the
 * lossless internal form, or reports why it cannot be represented.
 */
export function parseWildcard(
  raw: string,
): { kind: "exact" | "sub" | "wildcard"; value: string } | { error: "invalid" | "char-class" } {
  const s = raw.trim().toLowerCase();
  if (/[[\]]/.test(s)) return { error: "char-class" };
  if (!/^[a-z0-9._*?-]+$/.test(s) || s === "") return { error: "invalid" };
  if (!/[*?]/.test(s)) {
    const name = parseLiteralName(s);
    return name ? { kind: "exact", value: name } : { error: "invalid" };
  }
  // `*.x` with a literal x matches exactly the subdomains of x at any depth, same as mihomo `.x`.
  if (s.startsWith("*.")) {
    const name = parseLiteralName(s.slice(2));
    if (name) return { kind: "sub", value: name };
  }
  return { kind: "wildcard", value: s };
}

export function parseKeyword(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (s === "" || /[\s,/*?[\]]/.test(s)) return null;
  return s;
}

export const domainKey = (kind: DomainKind, value: string): string => `${kind}:${value}`;

/**
 * Removes entries that cannot change match results, within one topic:
 * duplicates; `x` + `.x` merged into `+.x`; entries under a suffix/sub-only ancestor.
 * Keywords are left alone (see {@link applyKeywordCover}).
 */
export function dedupDomains(entries: DomainEntry[]): DomainEntry[] {
  const map = new Map<string, DomainEntry>();
  for (const e of entries) {
    const k = domainKey(e.kind, e.value);
    if (!map.has(k)) map.set(k, e);
  }

  for (const e of [...map.values()]) {
    if (e.kind !== "exact") continue;
    const subKey = domainKey("sub", e.value);
    if (!map.has(subKey)) continue;
    map.delete(domainKey("exact", e.value));
    map.delete(subKey);
    const sk = domainKey("suffix", e.value);
    if (!map.has(sk)) map.set(sk, { kind: "suffix", value: e.value, origin: e.origin });
  }

  const suffixes = new Set<string>();
  const subs = new Set<string>();
  for (const e of map.values()) {
    if (e.kind === "suffix") suffixes.add(e.value);
    else if (e.kind === "sub") subs.add(e.value);
  }

  const out: DomainEntry[] = [];
  for (const e of map.values()) {
    if (e.kind === "keyword") {
      out.push(e);
      continue;
    }
    // A suffix `x` also covers exact `x` and sub-only `x`.
    if ((e.kind === "exact" || e.kind === "sub") && suffixes.has(e.value)) continue;
    let covered = false;
    let rest = e.value;
    for (let i = rest.indexOf("."); i >= 0; i = rest.indexOf(".")) {
      rest = rest.slice(i + 1);
      if (suffixes.has(rest) || subs.has(rest)) {
        covered = true;
        break;
      }
    }
    if (!covered) out.push(e);
  }
  return out;
}

/** Shadowrocket only: a keyword makes every entry containing it, and every longer keyword, redundant. */
export function applyKeywordCover(entries: DomainEntry[]): DomainEntry[] {
  const keywords = entries.filter((e) => e.kind === "keyword").map((e) => e.value);
  if (keywords.length === 0) return entries;
  keywords.sort((a, b) => a.length - b.length);
  const minimal: string[] = [];
  for (const k of keywords) if (!minimal.some((m) => k.includes(m))) minimal.push(k);

  return entries.filter((e) => {
    if (e.kind === "keyword") return minimal.includes(e.value);
    return !minimal.some((k) => e.value.includes(k));
  });
}

/** Sort key that groups entries of the same registrable domain together. */
function sortKey(e: DomainEntry): string {
  return e.value.split(".").reverse().join(".");
}

export function sortDomains(entries: DomainEntry[]): DomainEntry[] {
  return [...entries].sort((a, b) => {
    const ka = sortKey(a);
    const kb = sortKey(b);
    if (ka !== kb) return ka < kb ? -1 : 1;
    return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
  });
}
