import type { Origin } from "./types.ts";

interface Bucket {
  count: number;
  examples: string[];
}

/** Collects non-fatal findings; identical (category, origin, detail) triples count once. */
export class Warnings {
  private readonly seen = new Set<string>();
  private readonly byCategory = new Map<string, Map<string, Bucket>>();

  add(category: string, origin: Origin, detail = ""): void {
    const key = `${category}\0${origin.file}\0${origin.at}\0${detail}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    let files = this.byCategory.get(category);
    if (!files) this.byCategory.set(category, (files = new Map()));
    let bucket = files.get(origin.file);
    if (!bucket) files.set(origin.file, (bucket = { count: 0, examples: [] }));
    bucket.count++;
    if (bucket.examples.length < 3) bucket.examples.push(detail ? `${origin.at} ${detail}` : origin.at);
  }

  get total(): number {
    let n = 0;
    for (const files of this.byCategory.values()) for (const b of files.values()) n += b.count;
    return n;
  }

  /** Category -> file -> count. For tests and summaries. */
  counts(): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const [category, files] of this.byCategory) {
      const o: Record<string, number> = {};
      for (const [file, b] of files) o[file] = b.count;
      out[category] = o;
    }
    return out;
  }

  format(): string {
    const lines: string[] = [];
    for (const category of [...this.byCategory.keys()].sort()) {
      const files = this.byCategory.get(category)!;
      let total = 0;
      for (const b of files.values()) total += b.count;
      lines.push(`[warn] ${category}: ${total}`);
      for (const file of [...files.keys()].sort()) {
        const b = files.get(file)!;
        const more = b.count > b.examples.length ? ", ..." : "";
        lines.push(`  ${file}: ${b.count} (${b.examples.join(", ")}${more})`);
      }
    }
    return lines.join("\n");
  }
}
