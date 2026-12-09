/** Where an entry came from. `at` is `L<line>` for text files, `#<n>` for the n-th YAML payload item. */
export interface Origin {
  file: string;
  at: string;
}

/**
 * exact    `x`            DOMAIN,x
 * suffix   `x` + subs     DOMAIN-SUFFIX,x            mihomo `+.x`
 * sub      subs only      DOMAIN-WILDCARD,*.x        mihomo `.x`
 * single   Clash pattern  `*.x`, `a.*.x`             (`*` = exactly one label; mihomo's own form)
 * keyword  substring      DOMAIN-KEYWORD,k           (Shadowrocket only)
 * wildcard glob           DOMAIN-WILDCARD,p          (`*` crosses dots, `?` = one char; Shadowrocket only)
 *
 * `suffix` and `sub` values may contain whole-label `*` (mihomo `+.stun.*.*`); like `single`, those are
 * one-label wildcards, which Shadowrocket can only approximate.
 */
export type DomainKind = "exact" | "suffix" | "sub" | "single" | "keyword" | "wildcard";

export interface DomainEntry {
  kind: DomainKind;
  value: string;
  origin: Origin;
}

/**
 * Rule types that have no domain/ipcidr rule-set form and are kept only for Mihomo's classical rule set.
 * (DOMAIN-KEYWORD and DOMAIN-WILDCARD go there too, but live in {@link DomainEntry} because Shadowrocket supports them.)
 */
export type ClassicalType = "PROCESS-NAME" | "DOMAIN-REGEX";

export interface ClassicalEntry {
  type: ClassicalType;
  value: string;
  origin: Origin;
}

export interface CidrEntry {
  v: 4 | 6;
  addr: bigint;
  len: number;
  origin: Origin;
}

export interface TopicData {
  domain: DomainEntry[];
  cidr: CidrEntry[];
  classical: ClassicalEntry[];
}

export type Platform = "mihomo" | "shadowrocket";
export const PLATFORMS: readonly Platform[] = ["mihomo", "shadowrocket"];

export type SourceType = "classical" | "domain" | "ipcidr";
export const SOURCE_TYPES: readonly SourceType[] = ["classical", "domain", "ipcidr"];
export const SOURCE_EXTS = [".list", ".txt", ".yaml", ".yml"] as const;
export const isSourceExt = (ext: string): boolean => (SOURCE_EXTS as readonly string[]).includes(ext);
