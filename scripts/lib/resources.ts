import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { parseFile } from "./parse.ts";
import { ROOT } from "./paths.ts";
import { isSourceExt, SOURCE_EXTS, SOURCE_TYPES, type SourceType, type TopicData } from "./types.ts";
import type { Warnings } from "./warnings.ts";

export interface ResourceFile {
  vendor: string;
  type: SourceType;
  topic: string;
  /** File name without extension when the file sits in a topic directory (`<topic>/<label>.<ext>`); null for a flat `<topic>.<ext>`. */
  label: string | null;
  ext: string;
  /** Absolute path. */
  path: string;
  /** Path relative to the project root, with forward slashes. */
  rel: string;
}

/**
 * Vendor, topic and label names. `@` and `!` are allowed because geosite-style names use them
 * (`apple@cn`, `geolocation-!cn`); `/` and `\` never are, so a name cannot escape its directory.
 */
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._@!-]*$/;

const rel = (p: string): string => relative(ROOT, p).split("\\").join("/");

const isSourceType = (s: string): s is SourceType => (SOURCE_TYPES as readonly string[]).includes(s);

/** One rule file. `topicDir` is the topic directory's name in the multi-file form, null for a flat `<topic>.<ext>`. */
function resourceFile(
  vendor: string,
  type: SourceType,
  topicDir: string | null,
  entry: Dirent,
  parent: string,
): ResourceFile {
  const path = join(parent, entry.name);
  const ext = extname(entry.name).toLowerCase();
  if (!entry.isFile() || !isSourceExt(ext)) {
    throw new Error(
      `${rel(path)}: unsupported entry (supported files: ${SOURCE_EXTS.join(", ")}${topicDir === null ? ", or a topic directory of them" : ""})`,
    );
  }
  const stem = entry.name.slice(0, entry.name.length - ext.length);
  if (!NAME_RE.test(stem)) throw new Error(`${rel(path)}: invalid ${topicDir === null ? "topic" : "label"} name`);
  return { vendor, type, topic: topicDir ?? stem, label: topicDir === null ? null : stem, ext, path, rel: rel(path) };
}

/**
 * Lists `resources/<vendor>/<type>/<topic>.<ext>` and `resources/<vendor>/<type>/<topic>/<label>.<ext>`.
 * Anything that does not fit that layout is an error. Files of one topic, flat or in its directory, all belong to it.
 */
export async function listResourceFiles(dir: string): Promise<ResourceFile[]> {
  const out: ResourceFile[] = [];

  for (const vendor of await readdir(dir, { withFileTypes: true })) {
    if (vendor.name.startsWith(".")) continue;
    const vendorPath = join(dir, vendor.name);
    if (!vendor.isDirectory()) throw new Error(`${rel(vendorPath)}: expected a vendor directory`);
    if (!NAME_RE.test(vendor.name)) throw new Error(`${rel(vendorPath)}: invalid vendor name`);

    for (const typeDir of await readdir(vendorPath, { withFileTypes: true })) {
      if (typeDir.name.startsWith(".")) continue;
      const typePath = join(vendorPath, typeDir.name);
      if (!typeDir.isDirectory() || !isSourceType(typeDir.name)) {
        throw new Error(`${rel(typePath)}: expected one of ${SOURCE_TYPES.join(", ")} directories`);
      }

      for (const f of await readdir(typePath, { withFileTypes: true })) {
        if (f.name.startsWith(".")) continue;
        if (!f.isDirectory()) {
          out.push(resourceFile(vendor.name, typeDir.name, null, f, typePath));
          continue;
        }
        const topicPath = join(typePath, f.name);
        if (!NAME_RE.test(f.name)) throw new Error(`${rel(topicPath)}: invalid topic name`);
        for (const part of await readdir(topicPath, { withFileTypes: true })) {
          if (part.name.startsWith(".")) continue;
          out.push(resourceFile(vendor.name, typeDir.name, f.name, part, topicPath));
        }
      }
    }
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

/**
 * Removes files named in `excludeFiles`, extension omitted. Every item must match something.
 * `vendor/type/topic` excludes the whole topic of that vendor (flat file and topic directory alike);
 * `vendor/type/topic/label` excludes one file of a topic directory.
 */
export function filterExcludedFiles(files: ResourceFile[], excludeFiles: string[]): ResourceFile[] {
  const drop = new Set<string>();
  for (const item of excludeFiles) {
    const hits = files.filter((f) => {
      const topicId = `${f.vendor}/${f.type}/${f.topic}`;
      return item === topicId || (f.label !== null && item === `${topicId}/${f.label}`);
    });
    if (hits.length === 0) {
      throw new Error(`scripts/topics.ts: excludeFiles item "${item}" matches no file under resources/`);
    }
    for (const h of hits) drop.add(h.rel);
  }
  return files.filter((f) => !drop.has(f.rel));
}

/** Parses all files and merges them by topic name across vendors. */
export async function loadTopics(files: ResourceFile[], warnings: Warnings): Promise<Map<string, TopicData>> {
  const topics = new Map<string, TopicData>();
  const lowerToName = new Map<string, string>();

  for (const f of files) {
    const lower = f.topic.toLowerCase();
    const existing = lowerToName.get(lower);
    if (existing !== undefined && existing !== f.topic) {
      throw new Error(
        `${f.rel}: topic "${f.topic}" differs from "${existing}" only by case; rename one (output files would collide on case-insensitive filesystems)`,
      );
    }
    lowerToName.set(lower, f.topic);

    let data = topics.get(f.topic);
    if (!data) topics.set(f.topic, (data = { domain: [], cidr: [], classical: [] }));
    parseFile(data, await Bun.file(f.path).text(), f.rel, f.ext, f.type, warnings);
  }
  return topics;
}
