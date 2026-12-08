import type { TopicsConfig } from "./lib/topics-config.ts";

/**
 * Same-named topics from every vendor under resources/ are merged automatically.
 * This file adds composite topics and exclusions on top of that.
 */

/** Extra output topics built from existing topics: `{ ai: { include: ["openai", "claude"] } }`. */
export const groups: TopicsConfig["groups"] = {};

/** Input files that do not take part, as `vendor/type/topic` without extension: `["acme/classical/openai"]`. */
export const excludeFiles: TopicsConfig["excludeFiles"] = [];

/**
 * Entries removed from a topic (or group) before de-duplication.
 * Classical syntax or domain-set syntax, matched on the normalized form:
 * `{ openai: ["DOMAIN-SUFFIX,example.com", "+.example.org", "1.2.3.0/24"] }`.
 */
export const excludeEntries: TopicsConfig["excludeEntries"] = {};
