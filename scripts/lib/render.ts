import { formatCidr, mergeCidrs } from "./cidr.ts";
import { applyKeywordCover, dedupDomains, sortDomains } from "./domain.ts";
import type { CidrEntry, ClassicalType, DomainEntry, Origin, Platform, TopicData } from "./types.ts";
import type { Warnings } from "./warnings.ts";

/** Lines of each output file. An empty array means the file is not written. */
export interface RenderedTopic {
  mihomoDomain: string[];
  mihomoIpcidr: string[];
  /** What a domain rule set cannot hold: DOMAIN-KEYWORD, DOMAIN-WILDCARD, DOMAIN-REGEX, PROCESS-NAME. Text only, no `.mrs`. */
  mihomoClassical: string[];
  shadowrocketDomain: string[];
  /** `no-resolve` variant (`<topic>.list`). */
  shadowrocketIpcidr: string[];
  /** Variant without `no-resolve` (`<topic>-resolve.list`). */
  shadowrocketIpcidrResolve: string[];
}

export const STAR_DROPPED =
  "dropped (shadowrocket): `*` is exactly one label in mihomo but crosses dots in Shadowrocket, so there is no equivalent";
export const unsupportedInShadowrocket = (type: ClassicalType): string =>
  `dropped (shadowrocket): ${type} is not a supported rule type`;

function mihomoDomainLines(entries: DomainEntry[]): string[] {
  const lines: string[] = [];
  for (const e of sortDomains(entries)) {
    switch (e.kind) {
      case "exact":
      case "single":
        lines.push(e.value);
        break;
      case "suffix":
        lines.push(`+.${e.value}`);
        break;
      case "sub":
        lines.push(`.${e.value}`);
        break;
      // No domain rule-set form; they go to the classical list.
      case "keyword":
      case "wildcard":
        break;
    }
  }
  return lines;
}

const CLASSICAL_ORDER = ["DOMAIN-KEYWORD", "DOMAIN-WILDCARD", "DOMAIN-REGEX", "PROCESS-NAME"] as const;

/**
 * Mihomo classical rule set: the rules a domain/ipcidr set cannot express. Taken from the raw entries, not the
 * de-duplicated ones, so a keyword or wildcard is never dropped for being covered by a suffix in the domain set.
 * Only identical lines are merged.
 */
function mihomoClassicalLines(data: TopicData): string[] {
  const found: { type: (typeof CLASSICAL_ORDER)[number]; value: string }[] = [];
  for (const e of data.domain) {
    if (e.kind === "keyword") found.push({ type: "DOMAIN-KEYWORD", value: e.value });
    else if (e.kind === "wildcard") found.push({ type: "DOMAIN-WILDCARD", value: e.value });
  }
  for (const e of data.classical) found.push({ type: e.type, value: e.value });

  const lines = new Map<string, { rank: number; value: string }>();
  for (const f of found) lines.set(`${f.type},${f.value}`, { rank: CLASSICAL_ORDER.indexOf(f.type), value: f.value });
  return [...lines.entries()]
    .sort(([, a], [, b]) => a.rank - b.rank || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
    .map(([line]) => line);
}

function shadowrocketDomainLines(entries: DomainEntry[], warnings: Warnings): string[] {
  const lines: string[] = [];
  for (const e of sortDomains(applyKeywordCover(entries))) {
    // A whole-label `*` of the mihomo domain-set syntax (`*.x`, `a.*.x`, `+.stun.*.*`); classical DOMAIN-WILDCARD is not one.
    if (e.kind === "single" || ((e.kind === "suffix" || e.kind === "sub") && e.value.includes("*"))) {
      warnings.add(STAR_DROPPED, e.origin, e.value);
      continue;
    }
    switch (e.kind) {
      case "exact":
        lines.push(`DOMAIN,${e.value}`);
        break;
      case "keyword":
        lines.push(`DOMAIN-KEYWORD,${e.value}`);
        break;
      case "wildcard":
        lines.push(`DOMAIN-WILDCARD,${e.value}`);
        break;
      case "suffix":
        lines.push(`DOMAIN-SUFFIX,${e.value}`);
        break;
      // Shadowrocket's `*` crosses dots (verified on device), so `*.x` is exactly "subdomains of x".
      case "sub":
        lines.push(`DOMAIN-WILDCARD,*.${e.value}`);
        break;
    }
  }
  return lines;
}

/** Shadowrocket has one `IP-CIDR` type for both address families. */
function shadowrocketCidrLines(entries: CidrEntry[], noResolve: boolean): string[] {
  const suffix = noResolve ? ",no-resolve" : "";
  return entries.map((c) => `IP-CIDR,${formatCidr(c)}${suffix}`);
}

/** Header of a Shadowrocket file: topic, entry count, and the input files that contributed entries of this kind. */
function header(topic: string, kind: string, count: number, entries: { origin: Origin }[]): string[] {
  const files = [...new Set(entries.map((e) => e.origin.file))].sort();
  return [`# topic: ${topic}`, `# ${kind} entries: ${count}`, "# sources:", ...files.map((f) => `#   ${f}`)];
}

/**
 * Renders one topic for the platforms in `enabled`; the others get empty output and no warnings.
 * Normalization and de-duplication happen once, before the per-platform mapping.
 */
export function renderTopic(
  topic: string,
  data: TopicData,
  warnings: Warnings,
  enabled: Record<Platform, boolean> = { mihomo: true, shadowrocket: true },
): RenderedTopic {
  const out: RenderedTopic = {
    mihomoDomain: [],
    mihomoIpcidr: [],
    mihomoClassical: [],
    shadowrocketDomain: [],
    shadowrocketIpcidr: [],
    shadowrocketIpcidrResolve: [],
  };
  const domains = dedupDomains(data.domain);
  const cidrs = mergeCidrs(data.cidr);

  if (enabled.mihomo) {
    out.mihomoDomain = mihomoDomainLines(domains);
    out.mihomoIpcidr = cidrs.map(formatCidr);
    out.mihomoClassical = mihomoClassicalLines(data);
  }

  if (enabled.shadowrocket) {
    for (const e of data.classical) warnings.add(unsupportedInShadowrocket(e.type), e.origin, e.value);
    const srDomain = shadowrocketDomainLines(domains, warnings);
    const srCidr = shadowrocketCidrLines(cidrs, true);
    const srCidrResolve = shadowrocketCidrLines(cidrs, false);
    if (srDomain.length > 0)
      out.shadowrocketDomain = [...header(topic, "domain", srDomain.length, data.domain), ...srDomain];
    if (srCidr.length > 0) out.shadowrocketIpcidr = [...header(topic, "ipcidr", srCidr.length, data.cidr), ...srCidr];
    if (srCidrResolve.length > 0)
      out.shadowrocketIpcidrResolve = [...header(topic, "ipcidr", srCidrResolve.length, data.cidr), ...srCidrResolve];
  }
  return out;
}
