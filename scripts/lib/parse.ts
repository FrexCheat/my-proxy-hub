import { makeCidr } from "./cidr.ts";
import { parseKeyword, parseLiteralName, parseSetEntry, parseWildcard } from "./domain.ts";
import type { Origin, SourceType, TopicData } from "./types.ts";
import { Warnings } from "./warnings.ts";

/** Classical rule types that are valid but cannot be expressed as domain/ipcidr rule sets. */
const KNOWN_UNSUPPORTED: Record<string, true> = Object.fromEntries(
  [
    "AND",
    "OR",
    "NOT",
    "SUB-RULE",
    "RULE-SET",
    "MATCH",
    "FINAL",
    "URL-REGEX",
    "USER-AGENT",
    "DOMAIN-SET",
    "SCRIPT",
    "PROTOCOL",
    "GEOSITE",
    "GEOIP",
    "SRC-GEOIP",
    "IP-ASN",
    "SRC-IP-ASN",
    "IP-SUFFIX",
    "SRC-IP-SUFFIX",
    "SRC-IP-CIDR",
    "DST-PORT",
    "SRC-PORT",
    "IN-PORT",
    "IN-TYPE",
    "IN-USER",
    "IN-NAME",
    "REMATCH-NAME",
    "PROCESS-NAME-WILDCARD",
    "PROCESS-NAME-REGEX",
    "PROCESS-PATH",
    "PROCESS-PATH-WILDCARD",
    "PROCESS-PATH-REGEX",
    "UID",
    "NETWORK",
    "DSCP",
  ].map((t) => [t, true]),
);

interface Line {
  at: string;
  text: string;
}

const stripQuotes = (s: string): string => s.replace(/^(['"])(.*)\1$/, "$2").trim();

/** Raw entries of a rule file: text files one per line, YAML files from the `payload` list. */
export function extractLines(text: string, ext: string, file: string): Line[] {
  if (ext === ".yaml" || ext === ".yml") {
    const doc: unknown = Bun.YAML.parse(text);
    const payload = doc && typeof doc === "object" && "payload" in doc ? doc.payload : undefined;
    if (!Array.isArray(payload)) throw new Error(`${file}: YAML has no \`payload\` list`);
    return payload.map((item, i) => ({ at: `#${i + 1}`, text: stripQuotes(String(item)) }));
  }
  const out: Line[] = [];
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let i = 0; i < rows.length; i++) {
    let s = rows[i]!.trim();
    if (s === "" || s.startsWith("#") || s.startsWith("//")) continue;
    if (s.startsWith("- ")) s = s.slice(2).trim();
    out.push({ at: `L${i + 1}`, text: stripQuotes(s) });
  }
  return out;
}

function addCidr(data: TopicData, raw: string, origin: Origin, warnings: Warnings): void {
  const made = makeCidr(raw, origin);
  if (!made) {
    warnings.add("dropped: invalid CIDR", origin, raw);
    return;
  }
  if (made.masked) warnings.add("normalized: CIDR host bits cleared", origin, raw);
  data.cidr.push(made.entry);
}

function parseClassicalLine(data: TopicData, raw: string, origin: Origin, warnings: Warnings): void {
  const parts = raw.split(",");
  const type = parts[0]!.trim().toUpperCase();
  const value = parts[1] ?? "";

  switch (type) {
    case "DOMAIN":
    case "DOMAIN-SUFFIX": {
      const name = parseLiteralName(value);
      if (!name) {
        warnings.add("dropped: invalid domain", origin, raw);
        return;
      }
      data.domain.push({ kind: type === "DOMAIN" ? "exact" : "suffix", value: name, origin });
      return;
    }
    case "DOMAIN-KEYWORD": {
      const k = parseKeyword(value);
      if (!k) warnings.add("dropped: invalid domain", origin, raw);
      else data.domain.push({ kind: "keyword", value: k, origin });
      return;
    }
    case "DOMAIN-WILDCARD": {
      const w = parseWildcard(value);
      if ("error" in w) {
        const category =
          w.error === "char-class" ? "dropped: DOMAIN-WILDCARD with [...] character class" : "dropped: invalid domain";
        warnings.add(category, origin, raw);
      } else {
        data.domain.push({ kind: w.kind, value: w.value, origin });
      }
      return;
    }
    case "PROCESS-NAME": {
      const name = value.trim();
      if (name === "") warnings.add("dropped: invalid process name", origin, raw);
      else data.classical.push({ type: "PROCESS-NAME", value: name, origin });
      return;
    }
    // A regex may contain commas, so everything after the type is the pattern.
    case "DOMAIN-REGEX": {
      const pattern = parts.slice(1).join(",").trim();
      if (pattern === "") warnings.add("dropped: invalid domain regex", origin, raw);
      else data.classical.push({ type: "DOMAIN-REGEX", value: pattern, origin });
      return;
    }
    case "IP-CIDR":
    case "IP-CIDR6":
      addCidr(data, value, origin, warnings);
      return;
    default:
      if (KNOWN_UNSUPPORTED[type]) {
        warnings.add(`dropped: unsupported rule type ${type}`, origin);
        return;
      }
      throw new Error(`${origin.file}:${origin.at}: unknown rule type "${type}" in "${raw}"`);
  }
}

function parseDomainLine(data: TopicData, raw: string, origin: Origin, warnings: Warnings): void {
  const e = parseSetEntry(raw);
  if (!e) warnings.add("dropped: invalid domain", origin, raw);
  else data.domain.push({ kind: e.kind, value: e.value, origin });
}

/** Parses one input file into `data`. Throws on unknown classical rule types. */
export function parseFile(
  data: TopicData,
  text: string,
  file: string,
  ext: string,
  type: SourceType,
  warnings: Warnings,
): void {
  for (const line of extractLines(text, ext, file)) {
    const origin: Origin = { file, at: line.at };
    if (type === "classical") parseClassicalLine(data, line.text, origin, warnings);
    else if (type === "domain") parseDomainLine(data, line.text, origin, warnings);
    else addCidr(data, line.text, origin, warnings);
  }
}

/**
 * Parses an `excludeEntries` item into normalized entries.
 * Accepts classical syntax (`DOMAIN-SUFFIX,x`, `IP-CIDR,1.2.3.0/24`), a bare CIDR, or domain-set syntax (`+.x`).
 */
export function parseEntryString(raw: string): TopicData {
  const data: TopicData = { domain: [], cidr: [], classical: [] };
  const origin: Origin = { file: "scripts/topics.ts", at: raw };
  const scratch = new Warnings();
  const s = raw.trim();
  if (s.includes(",")) parseClassicalLine(data, s, origin, scratch);
  else if (/^[0-9a-fA-F:.]+(\/\d+)?$/.test(s) && makeCidr(s, origin)) addCidr(data, s, origin, scratch);
  else parseDomainLine(data, s, origin, scratch);
  if (data.domain.length === 0 && data.cidr.length === 0 && data.classical.length === 0)
    throw new Error(`scripts/topics.ts: cannot parse excludeEntries item "${raw}"`);
  return data;
}
