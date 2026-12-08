import { formatCidr, mergeCidrs } from "./cidr.ts";
import { applyKeywordCover, dedupDomains, sortDomains } from "./domain.ts";
import type { CidrEntry, DomainEntry, Origin, TopicData } from "./types.ts";
import type { Warnings } from "./warnings.ts";

/** Lines of each output file. An empty array means the file is not written. */
export interface RenderedTopic {
  mihomoDomain: string[];
  mihomoIpcidr: string[];
  shadowrocketDomain: string[];
  /** `no-resolve` variant (`<topic>.list`). */
  shadowrocketIpcidr: string[];
  /** Variant without `no-resolve` (`<topic>-resolve.list`). */
  shadowrocketIpcidrResolve: string[];
}

function mihomoDomainLines(entries: DomainEntry[], warnings: Warnings): string[] {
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
      case "keyword":
        warnings.add("dropped (mihomo): DOMAIN-KEYWORD has no domain rule-set form", e.origin, e.value);
        break;
      case "wildcard":
        warnings.add("dropped (mihomo): DOMAIN-WILDCARD has no lossless domain rule-set form", e.origin, e.value);
        break;
    }
  }
  return lines;
}

export const APPROXIMATED =
  "approximated (shadowrocket): `*` is one label in mihomo but crosses dots in DOMAIN-WILDCARD, so this matches more";
export const ALL_STAR = "dropped (shadowrocket): a pattern of only `*` labels would match (nearly) every host";

const isAllStar = (value: string): boolean => value.split(".").every((label) => label === "*");

/**
 * Shadowrocket lines for a `suffix`, `sub` or `single` entry whose value has whole-label `*`.
 * mihomo's `*` is exactly one label and Shadowrocket's crosses dots, so DOMAIN-WILDCARD matches a superset of the original.
 */
function wildcardLabelLines(e: DomainEntry, warnings: Warnings): string[] {
  if (isAllStar(e.value)) {
    warnings.add(ALL_STAR, e.origin, e.value);
    return [];
  }
  warnings.add(APPROXIMATED, e.origin, e.value);
  if (e.kind === "suffix") return [`DOMAIN-WILDCARD,${e.value}`, `DOMAIN-WILDCARD,*.${e.value}`];
  if (e.kind === "sub") return [`DOMAIN-WILDCARD,*.${e.value}`];
  return [`DOMAIN-WILDCARD,${e.value}`];
}

function shadowrocketDomainLines(entries: DomainEntry[], warnings: Warnings): string[] {
  // A Set: several entries can map to the same line (`*.x` and `.x`, or `+.x.*` next to `.x.*`).
  const lines = new Set<string>();
  const add = (...more: string[]) => {
    for (const line of more) lines.add(line);
  };
  for (const e of sortDomains(applyKeywordCover(entries))) {
    switch (e.kind) {
      case "exact":
        add(`DOMAIN,${e.value}`);
        break;
      case "keyword":
        add(`DOMAIN-KEYWORD,${e.value}`);
        break;
      case "wildcard":
        add(`DOMAIN-WILDCARD,${e.value}`);
        break;
      case "suffix":
        add(...(e.value.includes("*") ? wildcardLabelLines(e, warnings) : [`DOMAIN-SUFFIX,${e.value}`]));
        break;
      // Shadowrocket's `*` crosses dots (verified on device), so `*.x` is exactly "subdomains of x".
      case "sub":
        add(...(e.value.includes("*") ? wildcardLabelLines(e, warnings) : [`DOMAIN-WILDCARD,*.${e.value}`]));
        break;
      case "single":
        add(...wildcardLabelLines(e, warnings));
        break;
    }
  }
  return [...lines];
}

function shadowrocketCidrLines(entries: CidrEntry[], noResolve: boolean): string[] {
  const suffix = noResolve ? ",no-resolve" : "";
  return entries.map((c) => `${c.v === 4 ? "IP-CIDR" : "IP-CIDR6"},${formatCidr(c)}${suffix}`);
}

/** Header of a Shadowrocket file: topic, entry count, and the input files that contributed entries of this kind. */
function header(topic: string, kind: string, count: number, entries: { origin: Origin }[]): string[] {
  const files = [...new Set(entries.map((e) => e.origin.file))].sort();
  return [`# topic: ${topic}`, `# ${kind} entries: ${count}`, "# sources:", ...files.map((f) => `#   ${f}`)];
}

export function renderTopic(topic: string, data: TopicData, warnings: Warnings): RenderedTopic {
  const domains = dedupDomains(data.domain);
  const cidrs = mergeCidrs(data.cidr);

  const srDomain = shadowrocketDomainLines(domains, warnings);
  const srCidr = shadowrocketCidrLines(cidrs, true);
  const srCidrResolve = shadowrocketCidrLines(cidrs, false);

  return {
    mihomoDomain: mihomoDomainLines(domains, warnings),
    mihomoIpcidr: cidrs.map(formatCidr),
    shadowrocketDomain:
      srDomain.length > 0 ? [...header(topic, "domain", srDomain.length, data.domain), ...srDomain] : [],
    shadowrocketIpcidr: srCidr.length > 0 ? [...header(topic, "ipcidr", srCidr.length, data.cidr), ...srCidr] : [],
    shadowrocketIpcidrResolve:
      srCidrResolve.length > 0 ? [...header(topic, "ipcidr", srCidrResolve.length, data.cidr), ...srCidrResolve] : [],
  };
}
