import { existsSync } from "node:fs";
import { readdir, rm, rmdir } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { NAME_RE } from "./resources.ts";
import { isSourceExt, SOURCE_EXTS, SOURCE_TYPES, type SourceType } from "./types.ts";

export interface Source {
  /** Becomes the directory name under resources/. Not `custom`: that one is hand-written. */
  vendor: string;
  type: SourceType;
  /** Same-named topics from all vendors are merged on build. */
  topic: string;
  url: string;
  /**
   * Extension of the downloaded file (.list, .txt, .yaml, .yml); it decides how the file is parsed.
   * Default: the extension of the URL path. Required when the path has none.
   */
  ext?: string;
  /**
   * Name of this file inside the topic directory. Only used when the same vendor/type/topic has several sources.
   * Default: the file name in the URL path. Required when the path has none.
   */
  label?: string;
}

export interface PlannedDownload {
  source: Source;
  /** Absolute destination path. */
  path: string;
  /** `vendor/type/topic`, plus `/label` for a file in a topic directory. For messages. */
  id: string;
}

interface Draft {
  source: Source;
  ext: string;
  pathname: string;
  /** Origin and path of the URL, without query or fragment, so tokens never reach messages. */
  where: string;
}

/** Last path segment without its rule-file extension; undefined when there is none or it is not a valid name. */
function labelFromPath(pathname: string): string | undefined {
  const segment = pathname.slice(pathname.lastIndexOf("/") + 1);
  const ext = extname(segment).toLowerCase();
  const stem = isSourceExt(ext) ? segment.slice(0, segment.length - ext.length) : segment;
  return NAME_RE.test(stem) ? stem : undefined;
}

/**
 * Decides where every source is written. A vendor/type/topic with one source becomes `<topic>.<ext>`;
 * with several, all of them go into `<topic>/<label>.<ext>` so their location does not depend on list order.
 */
export function planDownloads(list: Source[], resourcesDir: string): PlannedDownload[] {
  const groups = new Map<string, Draft[]>();
  for (const source of list) {
    const group = `${source.vendor}/${source.type}/${source.topic}`;
    if (source.vendor === "custom") throw new Error(`${group}: vendor "custom" is reserved for hand-written files`);
    if (!NAME_RE.test(source.vendor) || !NAME_RE.test(source.topic))
      throw new Error(`${group}: invalid vendor or topic name`);
    if (!SOURCE_TYPES.includes(source.type))
      throw new Error(`${group}: type must be one of ${SOURCE_TYPES.join(", ")}`);

    let url: URL;
    try {
      url = new URL(source.url);
    } catch {
      throw new Error(`${group}: invalid URL`);
    }
    const where = `${url.origin}${url.pathname}`;
    const ext = (source.ext ?? extname(url.pathname)).toLowerCase();
    if (!isSourceExt(ext)) {
      throw new Error(
        source.ext === undefined
          ? `${group}: ${where} has no supported extension (${SOURCE_EXTS.join(", ")}); set \`ext\``
          : `${group}: ext "${source.ext}" must be one of ${SOURCE_EXTS.join(", ")}`,
      );
    }

    const drafts = groups.get(group) ?? [];
    drafts.push({ source, ext, pathname: url.pathname, where });
    groups.set(group, drafts);
  }

  const planned: PlannedDownload[] = [];
  for (const [group, drafts] of groups) {
    const first = drafts[0]!;
    if (drafts.length === 1) {
      const { vendor, type, topic } = first.source;
      planned.push({ source: first.source, path: join(resourcesDir, vendor, type, `${topic}${first.ext}`), id: group });
      continue;
    }

    const seen = new Map<string, string>();
    for (const d of drafts) {
      const label = d.source.label ?? labelFromPath(d.pathname);
      if (label === undefined || !NAME_RE.test(label)) {
        throw new Error(
          `${group} has ${drafts.length} sources, so each needs a label, but ${d.where} has ${label === undefined ? "no usable file name" : `the invalid label "${label}"`}; set \`label\``,
        );
      }
      const clash = seen.get(label.toLowerCase());
      if (clash !== undefined) {
        throw new Error(
          `${group}: label "${label}" belongs to both ${clash} and ${d.where}; set \`label\` on one of them`,
        );
      }
      seen.set(label.toLowerCase(), d.where);
      const { vendor, type, topic } = d.source;
      planned.push({
        source: d.source,
        path: join(resourcesDir, vendor, type, topic, `${label}${d.ext}`),
        id: `${group}/${label}`,
      });
    }
  }
  return planned;
}

async function listFiles(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(path)));
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

/**
 * Deletes rule files (and leftover `.tmp` files) in the planned vendors' directories that the plan does not write:
 * leftovers of removed, renamed or re-grouped sources, which would otherwise be merged into the output as live input.
 * Other vendors, including `custom`, are not touched. Returns the removed paths relative to `resourcesDir`.
 */
export async function removeStaleFiles(resourcesDir: string, planned: PlannedDownload[]): Promise<string[]> {
  const keep = new Set(planned.map((p) => resolve(p.path)));
  const vendors = new Set(planned.map((p) => p.source.vendor));
  const removed: string[] = [];

  for (const vendor of vendors) {
    const vendorDir = join(resourcesDir, vendor);
    for (const file of await listFiles(vendorDir)) {
      if (keep.has(resolve(file))) continue;
      if (!isSourceExt(extname(file).toLowerCase()) && !file.endsWith(".tmp")) continue;
      await rm(file);
      removed.push(relative(resourcesDir, file).split(sep).join("/"));

      // `<type>/<topic>/` directories (depth 2 below the vendor) go once empty; `<type>/` itself stays.
      const parent = dirname(file);
      if (relative(vendorDir, parent).split(sep).length > 1 && (await readdir(parent)).length === 0)
        await rmdir(parent);
    }
  }
  return removed.sort();
}
