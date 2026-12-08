import { cidrKey } from "./cidr.ts";
import { domainKey } from "./domain.ts";
import { parseEntryString } from "./parse.ts";
import type { TopicData } from "./types.ts";
import type { Warnings } from "./warnings.ts";

export interface Group {
  /** Base topics whose merged entries make up this group. */
  include: string[];
}

export interface TopicsConfig {
  groups: Record<string, Group>;
  /** `vendor/type/topic` (no extension): input files that do not take part. */
  excludeFiles: string[];
  /** topic (or group) -> entries removed after merging, before de-duplication. Classical or domain-set syntax. */
  excludeEntries: Record<string, string[]>;
}

function applyExcludes(name: string, data: TopicData, items: string[], warnings: Warnings): void {
  const domainKeys = new Map<string, string>();
  const cidrKeys = new Map<string, string>();
  for (const raw of items) {
    const parsed = parseEntryString(raw);
    for (const d of parsed.domain) domainKeys.set(domainKey(d.kind, d.value), raw);
    for (const c of parsed.cidr) cidrKeys.set(cidrKey(c), raw);
  }
  const used = new Set<string>();
  data.domain = data.domain.filter((e) => {
    const raw = domainKeys.get(domainKey(e.kind, e.value));
    if (raw === undefined) return true;
    used.add(raw);
    return false;
  });
  data.cidr = data.cidr.filter((e) => {
    const raw = cidrKeys.get(cidrKey(e));
    if (raw === undefined) return true;
    used.add(raw);
    return false;
  });
  for (const raw of items) {
    if (!used.has(raw)) warnings.add("unused excludeEntries item", { file: "scripts/topics.ts", at: name }, raw);
  }
}

/** Applies exclusions and builds group topics. Returns base topics plus groups. Does not mutate the input map's entries' arrays in place. */
export function applyTopicsConfig(
  base: Map<string, TopicData>,
  config: TopicsConfig,
  warnings: Warnings,
): Map<string, TopicData> {
  const names = new Set(base.keys());
  const lower = new Set([...names].map((n) => n.toLowerCase()));
  const groupNames = Object.keys(config.groups);

  for (const g of groupNames) {
    if (lower.has(g.toLowerCase())) throw new Error(`scripts/topics.ts: group "${g}" collides with an existing topic`);
    lower.add(g.toLowerCase());
  }
  for (const topic of Object.keys(config.excludeEntries)) {
    if (!names.has(topic) && !(topic in config.groups))
      throw new Error(`scripts/topics.ts: excludeEntries refers to unknown topic "${topic}"`);
  }

  const result = new Map<string, TopicData>();
  for (const [name, data] of base) {
    const copy: TopicData = { domain: [...data.domain], cidr: [...data.cidr] };
    const items = config.excludeEntries[name];
    if (items) applyExcludes(name, copy, items, warnings);
    result.set(name, copy);
  }

  for (const g of groupNames) {
    const group = config.groups[g]!;
    if (group.include.length === 0) throw new Error(`scripts/topics.ts: group "${g}" has an empty include list`);
    const data: TopicData = { domain: [], cidr: [] };
    for (const member of group.include) {
      const src = result.get(member);
      if (!src || member in config.groups) {
        throw new Error(
          `scripts/topics.ts: group "${g}" includes "${member}", which is not a topic found under resources/`,
        );
      }
      data.domain.push(...src.domain);
      data.cidr.push(...src.cidr);
    }
    const items = config.excludeEntries[g];
    if (items) applyExcludes(g, data, items, warnings);
    result.set(g, data);
  }
  return result;
}
