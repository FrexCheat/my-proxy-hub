import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { planDownloads, removeStaleFiles, type PlannedDownload } from "./lib/download-plan.ts";
import { RESOURCES_DIR } from "./lib/paths.ts";
import { sources } from "./sources.ts";

const CONCURRENCY = 8;
const DELAY_MS = 1000;

/** Fetches one source into a temp file and moves it over the old copy only on success. */
async function download({ source, path }: PlannedDownload): Promise<void> {
  const res = await fetch(source.url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.text();
  if (body.trim() === "") throw new Error("empty response");
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  try {
    await Bun.write(tmp, body);
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

async function main(): Promise<void> {
  const jobs = planDownloads(sources, RESOURCES_DIR);
  if (jobs.length === 0) {
    console.log("no sources configured in scripts/sources.ts");
    return;
  }

  const failures: string[] = [];
  let next = 0;
  const worker = async (workerIndex: number) => {
    await Bun.sleep(workerIndex * 150);
    for (let job = jobs[next++]; job; job = jobs[next++]) {
      try {
        await download(job);
        console.log(`ok   ${job.id}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // The URL is printed without query string or fragment: those may carry tokens.
        const url = new URL(job.source.url);
        failures.push(`${job.id} <- ${url.origin}${url.pathname}: ${msg}`);
        console.error(`FAIL ${job.id}: ${msg}`);
      }
      if (next < jobs.length) {
        await Bun.sleep(DELAY_MS);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, (_, i) => worker(i)));

  if (failures.length > 0) {
    console.error(
      `\n${failures.length}/${jobs.length} downloads failed (existing files left untouched, nothing cleaned up):`,
    );
    for (const f of failures) console.error(`  ${f}`);
    process.exit(1);
  }

  const stale = await removeStaleFiles(RESOURCES_DIR, jobs);
  for (const path of stale) console.log(`removed stale resources/${path}`);
  console.log(`\ndownloaded ${jobs.length} files${stale.length > 0 ? `, removed ${stale.length} stale` : ""}`);
}

try {
  await main();
} catch (e) {
  console.error(`download failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
