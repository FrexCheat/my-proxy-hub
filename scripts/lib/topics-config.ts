import { cidrKey } from "./cidr.ts";
import { domainKey } from "./domain.ts";
import { parseEntryString } from "./parse.ts";
import { PLATFORMS, type Platform, type TopicData } from "./types.ts";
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

/** platform -> topics (or groups) that get no output for that platform. */
export type ExcludeTopics = Record<Platform, string[]>;

const classicalKey = (e: { type: string; value: string }): string => `${e.type}:${e.value}`;

function applyExcludes(name: string, data: TopicData, items: string[], warnings: Warnings): void {
  const domainKeys = new Map<string, string>();
  const cidrKeys = new Map<string, string>();
  const classicalKeys = new Map<string, string>();
  for (const raw of items) {
    const parsed = parseEntryString(raw);
    for (const d of parsed.domain) domainKeys.set(domainKey(d.kind, d.value), raw);
    for (const c of parsed.cidr) cidrKeys.set(cidrKey(c), raw);
    for (const e of parsed.classical) classicalKeys.set(classicalKey(e), raw);
  }
  const used = new Set<string>();
  const keep = <T>(entries: T[], keyOf: (e: T) => string, keys: Map<string, string>): T[] =>
    entries.filter((e) => {
      const raw = keys.get(keyOf(e));
      if (raw === undefined) return true;
      used.add(raw);
      return false;
    });
  data.domain = keep(data.domain, (e) => domainKey(e.kind, e.value), domainKeys);
  data.cidr = keep(data.cidr, cidrKey, cidrKeys);
  data.classical = keep(data.classical, classicalKey, classicalKeys);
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
    const copy: TopicData = { domain: [...data.domain], cidr: [...data.cidr], classical: [...data.classical] };
    const items = config.excludeEntries[name];
    if (items) applyExcludes(name, copy, items, warnings);
    result.set(name, copy);
  }

  for (const g of groupNames) {
    const group = config.groups[g]!;
    if (group.include.length === 0) throw new Error(`scripts/topics.ts: group "${g}" has an empty include list`);
    const data: TopicData = { domain: [], cidr: [], classical: [] };
    for (const member of group.include) {
      const src = result.get(member);
      if (!src || member in config.groups) {
        throw new Error(
          `scripts/topics.ts: group "${g}" includes "${member}", which is not a topic found under resources/`,
        );
      }
      data.domain.push(...src.domain);
      data.cidr.push(...src.cidr);
      data.classical.push(...src.classical);
    }
    const items = config.excludeEntries[g];
    if (items) applyExcludes(g, data, items, warnings);
    result.set(g, data);
  }
  return result;
}

/**
 * Checks `excludeTopics` against the final topics (base topics and groups) and returns, per platform,
 * the topics that get no output there. Naming an unknown topic is an error.
 */
export function resolveExcludeTopics(
  topics: ReadonlyMap<string, unknown>,
  exclude: ExcludeTopics,
): Record<Platform, Set<string>> {
  const out = {} as Record<Platform, Set<string>>;
  for (const platform of PLATFORMS) {
    for (const topic of exclude[platform]) {
      if (!topics.has(topic))
        throw new Error(`scripts/topics.ts: excludeTopics.${platform} refers to unknown topic "${topic}"`);
    }
    out[platform] = new Set(exclude[platform]);
  }
  return out;
}
