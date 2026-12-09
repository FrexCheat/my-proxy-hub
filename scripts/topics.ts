import type { ExcludeTopics, TopicsConfig } from "./lib/topics-config.ts";

/**
 * Same-named topics from every vendor under resources/ are merged automatically.
 * This file adds exclusions and composite topics on top of that, applied in this order:
 *
 *   1. excludeFiles    input files, before parsing
 *   2. excludeEntries  entries of one topic, after the vendors are merged
 *   3. groups          composite topics, built from the topics of step 2
 *   3b. excludeEntries entries of a group, after it is built (same constant, keyed by the group's name)
 *   4. excludeTopics   per-platform output, after everything above
 *
 * De-duplication and the per-platform conversion come after all of these, inside one topic.
 */

/**
 * 1. Input files that do not take part. Matched by `vendor/type/topic` (every file of that topic of that vendor,
 * flat or in a topic directory) or `vendor/type/topic/label` (one file of a topic directory); extension omitted.
 * An item that matches nothing is an error: `["acme/classical/openai", "acme/domain/api/legacy"]`.
 */
export const excludeFiles: TopicsConfig["excludeFiles"] = [];

/**
 * 2. and 3b. Entries removed from a topic (or group), exact match on the normalized form: a suffix rule does not
 * remove its subdomains, and `DOMAIN,x` does not remove `DOMAIN-SUFFIX,x`. Classical syntax or domain-set syntax:
 * `{ openai: ["DOMAIN-SUFFIX,example.com", "+.example.org", "1.2.3.0/24", "PROCESS-NAME,curl"] }`.
 * An item that removes nothing is reported as a warning. Exclusions on a topic are inherited by the groups including it.
 */
export const excludeEntries: TopicsConfig["excludeEntries"] = {};

/**
 * 3. Extra output topics built from existing base topics (not from other groups):
 * `{ ai: { include: ["openai", "claude"] } }`.
 */
export const groups: TopicsConfig["groups"] = {};

/**
 * 4. Topics (or groups) that get no output for a platform; every file of that topic for that platform is skipped,
 * and so are its warnings. A group still includes the entries of an excluded topic. An unknown name is an error:
 * `{ mihomo: [], shadowrocket: ["fakeip-filter"] }`.
 */
export const excludeTopics: ExcludeTopics = {
  mihomo: [],
  shadowrocket: ["fakeip-filter"],
};
