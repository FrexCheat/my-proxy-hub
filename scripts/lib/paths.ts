import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "../..");
export const RESOURCES_DIR = resolve(ROOT, "resources");
export const RULES_DIR = resolve(ROOT, "rules");
export const TOOLS_DIR = resolve(ROOT, "tools");
