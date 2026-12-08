import { installMihomo } from "./lib/mihomo.ts";

try {
  await installMihomo();
} catch (e) {
  console.error(`setup-tools failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
