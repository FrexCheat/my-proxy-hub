import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { ensureMihomo } from "./lib/mihomo.ts";
import { RESOURCES_DIR, RULES_DIR } from "./lib/paths.ts";
import { renderTopic } from "./lib/render.ts";
import { filterExcludedFiles, listResourceFiles, loadTopics } from "./lib/resources.ts";
import { applyTopicsConfig, resolveExcludeTopics } from "./lib/topics-config.ts";
import { Warnings } from "./lib/warnings.ts";
import { excludeEntries, excludeFiles, excludeTopics, groups } from "./topics.ts";

const CONCURRENCY = 8;
/** Output is staged here and swapped in only when the whole build succeeded. */
const STAGE_DIR = join(RULES_DIR, ".build");

interface Output {
  /** Path relative to the rules directory, with forward slashes. */
  path: string;
  lines: string[];
}

/** Runs `task` over `items` with bounded concurrency; rejects with the first failure. */
async function pool<T>(items: T[], task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    for (let item = items[next++]; item !== undefined; item = items[next++]) await task(item);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

async function convertToMrs(bin: string, behavior: "domain" | "ipcidr", listPath: string): Promise<void> {
  const target = listPath.replace(/\.list$/, ".mrs");
  const proc = Bun.spawn([bin, "convert-ruleset", behavior, "text", listPath, target], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0)
    throw new Error(`mihomo convert-ruleset failed for ${listPath} (exit ${code}): ${stderr.trim().split("\n")[0]}`);
}

async function main(): Promise<void> {
  const warnings = new Warnings();

  const files = filterExcludedFiles(await listResourceFiles(RESOURCES_DIR), excludeFiles);
  const base = await loadTopics(files, warnings);
  const topics = applyTopicsConfig(base, { groups, excludeFiles, excludeEntries }, warnings);
  const skipped = resolveExcludeTopics(topics, excludeTopics);

  const outputs: Output[] = [];
  const claimed = new Map<string, string>();
  const add = (topic: string, path: string, lines: string[]) => {
    if (lines.length === 0) return;
    const key = path.toLowerCase();
    const owner = claimed.get(key);
    if (owner !== undefined) throw new Error(`output ${path} is produced by both topic "${owner}" and "${topic}"`);
    claimed.set(key, topic);
    outputs.push({ path, lines });
  };

  for (const topic of [...topics.keys()].sort()) {
    const enabled = { mihomo: !skipped.mihomo.has(topic), shadowrocket: !skipped.shadowrocket.has(topic) };
    const r = renderTopic(topic, topics.get(topic)!, warnings, enabled);
    add(topic, `mihomo/domain/${topic}.list`, r.mihomoDomain);
    add(topic, `mihomo/ipcidr/${topic}.list`, r.mihomoIpcidr);
    add(topic, `mihomo/classical/${topic}.list`, r.mihomoClassical);
    add(topic, `shadowrocket/domain/${topic}.list`, r.shadowrocketDomain);
    add(topic, `shadowrocket/ipcidr/${topic}.list`, r.shadowrocketIpcidr);
    add(topic, `shadowrocket/ipcidr/${topic}-resolve.list`, r.shadowrocketIpcidrResolve);
  }

  await rm(STAGE_DIR, { recursive: true, force: true });
  await mkdir(STAGE_DIR, { recursive: true });
  try {
    for (const o of outputs) await Bun.write(join(STAGE_DIR, o.path), `${o.lines.join("\n")}\n`);

    // Classical rule sets have no `.mrs` form; they stay text.
    const mrsJobs = outputs
      .filter((o) => o.path.startsWith("mihomo/domain/") || o.path.startsWith("mihomo/ipcidr/"))
      .map((o) => ({
        behavior: o.path.startsWith("mihomo/domain/") ? ("domain" as const) : ("ipcidr" as const),
        path: join(STAGE_DIR, o.path),
      }));
    if (mrsJobs.length > 0) {
      const bin = await ensureMihomo();
      await pool(mrsJobs, (j) => convertToMrs(bin, j.behavior, j.path));
    }

    await rm(join(RULES_DIR, "mihomo"), { recursive: true, force: true });
    await rm(join(RULES_DIR, "shadowrocket"), { recursive: true, force: true });
    for (const platform of await readdir(STAGE_DIR)) await rename(join(STAGE_DIR, platform), join(RULES_DIR, platform));
  } finally {
    await rm(STAGE_DIR, { recursive: true, force: true });
  }

  const mrsCount = outputs.filter(
    (o) => o.path.startsWith("mihomo/domain/") || o.path.startsWith("mihomo/ipcidr/"),
  ).length;
  console.log(
    `built ${topics.size} topics from ${files.length} input files: ${outputs.length} list files, ${mrsCount} mrs files`,
  );
  if (files.length === 0) console.log("note: no input files under resources/");
  if (warnings.total > 0) console.error(`\n${warnings.format()}`);
}

try {
  await main();
} catch (e) {
  console.error(`build failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
