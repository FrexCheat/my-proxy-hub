import { chmod, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { TOOLS_DIR } from "./paths.ts";

export const MIHOMO_VERSION = "v1.19.34";

const EXE = process.platform === "win32" ? ".exe" : "";
export const MIHOMO_BIN = join(TOOLS_DIR, `mihomo${EXE}`);
const VERSION_MARKER = join(TOOLS_DIR, "mihomo.version");

/** Release asset for this platform. amd64 uses the `compatible` build (no CPU feature requirements). */
export function mihomoAssetName(platform = process.platform, arch = process.arch, version = MIHOMO_VERSION): string {
  const key = `${platform}/${arch}`;
  const names: Record<string, string> = {
    "linux/x64": `mihomo-linux-amd64-compatible-${version}.gz`,
    "linux/arm64": `mihomo-linux-arm64-${version}.gz`,
    "darwin/x64": `mihomo-darwin-amd64-compatible-${version}.gz`,
    "darwin/arm64": `mihomo-darwin-arm64-${version}.gz`,
    "win32/x64": `mihomo-windows-amd64-compatible-${version}.zip`,
    "win32/arm64": `mihomo-windows-arm64-${version}.zip`,
  };
  const name = names[key];
  if (!name) throw new Error(`no mihomo release asset known for ${key}`);
  return name;
}

/** Returns the bytes of the first `.exe` in a zip archive (stored or deflated entries, no zip64). */
export function extractExeFromZip(zip: Uint8Array): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip archive (end of central directory not found)");

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("corrupt zip central directory");
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!name.toLowerCase().endsWith(".exe")) continue;

    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("corrupt zip local header");
    const dataStart =
      localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const data = zip.subarray(dataStart, dataStart + compSize);
    if (method === 0) return data;
    if (method === 8) return inflateRawSync(data);
    throw new Error(`unsupported zip compression method ${method}`);
  }
  throw new Error("no .exe found in zip archive");
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "my-proxy-hub" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

interface ReleaseAsset {
  name: string;
  digest?: string | null;
  browser_download_url: string;
}

/** Downloads the pinned mihomo release asset, verifies its sha256 against the release metadata, installs it into tools/. */
export async function installMihomo(): Promise<void> {
  const assetName = mihomoAssetName();
  const releaseUrl = `https://api.github.com/repos/MetaCubeX/mihomo/releases/tags/${MIHOMO_VERSION}`;
  console.log(`mihomo ${MIHOMO_VERSION}: fetching release metadata`);
  const res = await fetch(releaseUrl, { headers: githubHeaders(), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${releaseUrl}: HTTP ${res.status}`);
  const release: unknown = await res.json();
  const assets: ReleaseAsset[] =
    release && typeof release === "object" && "assets" in release && Array.isArray(release.assets)
      ? release.assets
      : [];
  const asset = assets.find((a) => a.name === assetName);
  if (!asset) throw new Error(`release ${MIHOMO_VERSION} has no asset ${assetName}`);
  const expected = asset.digest?.startsWith("sha256:") ? asset.digest.slice("sha256:".length) : null;
  if (!expected)
    throw new Error(`release asset ${assetName} carries no sha256 digest; refusing to install unverified binary`);

  console.log(`mihomo ${MIHOMO_VERSION}: downloading ${assetName}`);
  const dl = await fetch(asset.browser_download_url, { signal: AbortSignal.timeout(300_000) });
  if (!dl.ok) throw new Error(`${asset.browser_download_url}: HTTP ${dl.status}`);
  const archive = new Uint8Array(await dl.arrayBuffer());
  const actual = new Bun.CryptoHasher("sha256").update(archive).digest("hex");
  if (actual !== expected) throw new Error(`sha256 mismatch for ${assetName}: expected ${expected}, got ${actual}`);

  const binary = assetName.endsWith(".zip") ? extractExeFromZip(archive) : Bun.gunzipSync(archive);
  await mkdir(TOOLS_DIR, { recursive: true });
  const tmp = `${MIHOMO_BIN}.tmp`;
  await Bun.write(tmp, binary);
  await chmod(tmp, 0o755);
  await rm(MIHOMO_BIN, { force: true });
  await rename(tmp, MIHOMO_BIN);

  const probe = Bun.spawnSync([MIHOMO_BIN, "-v"]);
  const out = probe.stdout.toString();
  if (probe.exitCode !== 0 || !out.includes(MIHOMO_VERSION)) {
    await rm(MIHOMO_BIN, { force: true });
    throw new Error(
      `installed binary failed its version check (exit ${probe.exitCode}): ${out.trim() || probe.stderr.toString().trim()}`,
    );
  }
  await Bun.write(VERSION_MARKER, MIHOMO_VERSION);
  console.log(`mihomo ${MIHOMO_VERSION}: installed to tools/`);
}

/** Path to a usable pinned mihomo, installing it first if missing or of another version. */
export async function ensureMihomo(): Promise<string> {
  const marker = Bun.file(VERSION_MARKER);
  const installed =
    (await Bun.file(MIHOMO_BIN).exists()) && (await marker.exists()) && (await marker.text()).trim() === MIHOMO_VERSION;
  if (!installed) await installMihomo();
  return MIHOMO_BIN;
}
