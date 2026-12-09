import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { extractExeFromZip, mihomoAssetName } from "./mihomo.ts";
import { parseFile } from "./parse.ts";
import { applyTopicsConfig, resolveExcludeTopics } from "./topics-config.ts";
import type { TopicData } from "./types.ts";
import { Warnings } from "./warnings.ts";

function base(spec: Record<string, string>): Map<string, TopicData> {
  const map = new Map<string, TopicData>();
  const warnings = new Warnings();
  for (const [name, text] of Object.entries(spec)) {
    const data: TopicData = { domain: [], cidr: [], classical: [] };
    parseFile(data, text, `resources/v/classical/${name}.list`, ".list", "classical", warnings);
    map.set(name, data);
  }
  return map;
}

const values = (d: TopicData) => d.domain.map((e) => `${e.kind}:${e.value}`).sort();
const config = (c: Partial<Parameters<typeof applyTopicsConfig>[1]>) => ({ groups: {}, excludeFiles: [], excludeEntries: {}, ...c });

describe("applyTopicsConfig", () => {
  test("a group is the union of its members, and members stay as they are", () => {
    const out = applyTopicsConfig(
      base({ a: "DOMAIN,a.com\nIP-CIDR,1.0.0.0/8", b: "DOMAIN,b.com" }),
      config({ groups: { ab: { include: ["a", "b"] } } }),
      new Warnings(),
    );
    expect([...out.keys()].sort()).toEqual(["a", "ab", "b"]);
    expect(values(out.get("ab")!)).toEqual(["exact:a.com", "exact:b.com"]);
    expect(out.get("ab")!.cidr).toHaveLength(1);
    expect(values(out.get("a")!)).toEqual(["exact:a.com"]);
    expect([...new Set(out.get("ab")!.domain.map((e) => e.origin.file))].sort()).toEqual(["resources/v/classical/a.list", "resources/v/classical/b.list"]);
  });

  test("exclusions apply to the topic before groups copy it, in normalized form", () => {
    const warnings = new Warnings();
    const out = applyTopicsConfig(
      base({ a: "DOMAIN-SUFFIX,x.com\nDOMAIN,y.com\nDOMAIN-WILDCARD,*.z.com\nIP-CIDR,1.2.3.0/24\nIP-CIDR,5.0.0.0/8" }),
      config({
        groups: { g: { include: ["a"] } },
        excludeEntries: { a: ["+.x.com", "DOMAIN-SUFFIX,z.com", "DOMAIN-WILDCARD,*.z.com", "1.2.3.9/24", "DOMAIN,never.com"], g: ["DOMAIN,y.com"] },
      }),
      warnings,
    );
    expect(values(out.get("a")!)).toEqual(["exact:y.com"]);
    expect(out.get("a")!.cidr.map((c) => c.addr)).toEqual([0x05000000n]);
    expect(values(out.get("g")!)).toEqual([]);
    expect(warnings.counts()).toEqual({ "unused excludeEntries item": { "scripts/topics.ts": 2 } });
  });

  test("does not mutate its input", () => {
    const input = base({ a: "DOMAIN,a.com" });
    applyTopicsConfig(input, config({ excludeEntries: { a: ["DOMAIN,a.com"] } }), new Warnings());
    expect(values(input.get("a")!)).toEqual(["exact:a.com"]);
  });

  test("process and regex rules are members of groups and can be excluded", () => {
    const warnings = new Warnings();
    const out = applyTopicsConfig(
      base({ a: "PROCESS-NAME,curl\nPROCESS-NAME,wget\nDOMAIN-REGEX,^a$", b: "PROCESS-NAME,curl" }),
      config({
        groups: { ab: { include: ["a", "b"] } },
        excludeEntries: { a: ["PROCESS-NAME,wget", "DOMAIN-REGEX,^zzz$"], ab: ["PROCESS-NAME,curl"] },
      }),
      warnings,
    );
    const classical = (name: string) => out.get(name)!.classical.map((e) => `${e.type}:${e.value}`);
    expect(classical("a")).toEqual(["PROCESS-NAME:curl", "DOMAIN-REGEX:^a$"]);
    expect(classical("b")).toEqual(["PROCESS-NAME:curl"]);
    expect(classical("ab")).toEqual(["DOMAIN-REGEX:^a$"]);
    expect(warnings.counts()).toEqual({ "unused excludeEntries item": { "scripts/topics.ts": 1 } });
  });

  test("configuration mistakes fail loudly", () => {
    const run = (c: Parameters<typeof config>[0]) => () => applyTopicsConfig(base({ a: "DOMAIN,a.com" }), config(c), new Warnings());
    expect(run({ groups: { a: { include: ["a"] } } })).toThrow("collides");
    expect(run({ groups: { A: { include: ["a"] } } })).toThrow("collides");
    expect(run({ groups: { g: { include: ["missing"] } } })).toThrow('includes "missing"');
    expect(run({ groups: { g: { include: [] } } })).toThrow("empty include");
    expect(run({ groups: { g: { include: ["a"] }, h: { include: ["g"] } } })).toThrow('includes "g"');
    expect(run({ excludeEntries: { nope: ["DOMAIN,a.com"] } })).toThrow('unknown topic "nope"');
  });
});

describe("resolveExcludeTopics", () => {
  const topics = new Map([["a", 1], ["g", 2]]);

  test("returns the topics to skip per platform; groups can be named", () => {
    const r = resolveExcludeTopics(topics, { mihomo: ["g"], shadowrocket: ["a", "g"] });
    expect([...r.mihomo]).toEqual(["g"]);
    expect([...r.shadowrocket].sort()).toEqual(["a", "g"]);
  });

  test("an unknown topic is an error naming the platform", () => {
    expect(() => resolveExcludeTopics(topics, { mihomo: [], shadowrocket: ["nope"] })).toThrow(
      'excludeTopics.shadowrocket refers to unknown topic "nope"',
    );
    expect(() => resolveExcludeTopics(topics, { mihomo: ["A"], shadowrocket: [] })).toThrow("excludeTopics.mihomo");
  });
});

describe("mihomo installer helpers", () => {
  test("asset names per platform", () => {
    expect(mihomoAssetName("linux", "x64", "v1")).toBe("mihomo-linux-amd64-compatible-v1.gz");
    expect(mihomoAssetName("darwin", "arm64", "v1")).toBe("mihomo-darwin-arm64-v1.gz");
    expect(mihomoAssetName("win32", "x64", "v1")).toBe("mihomo-windows-amd64-compatible-v1.zip");
    expect(() => mihomoAssetName("freebsd", "x64", "v1")).toThrow("no mihomo release asset");
  });

  /** Minimal zip writer: central directory is authoritative, sizes in local headers left as in real archives written with data descriptors. */
  function zip(entries: { name: string; data: Uint8Array; deflate: boolean }[]): Uint8Array {
    const chunks: Uint8Array[] = [];
    const central: Uint8Array[] = [];
    let offset = 0;
    for (const e of entries) {
      const name = new TextEncoder().encode(e.name);
      const payload = e.deflate ? deflateRawSync(e.data) : e.data;
      const local = new Uint8Array(30 + name.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(8, e.deflate ? 8 : 0, true);
      lv.setUint16(26, name.length, true);
      local.set(name, 30);
      const cen = new Uint8Array(46 + name.length);
      const cv = new DataView(cen.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(10, e.deflate ? 8 : 0, true);
      cv.setUint32(20, payload.length, true);
      cv.setUint32(24, e.data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      cen.set(name, 46);
      chunks.push(local, payload);
      central.push(cen);
      offset += local.length + payload.length;
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return Buffer.concat([...chunks, ...central, eocd]);
  }

  test("extracts the .exe from a zip, deflated or stored, skipping other entries", () => {
    const exe = new TextEncoder().encode("MZ-fake-binary".repeat(50));
    const readme = new TextEncoder().encode("read me");
    for (const deflate of [true, false]) {
      const archive = zip([
        { name: "README.txt", data: readme, deflate },
        { name: "mihomo-windows-amd64.exe", data: exe, deflate },
      ]);
      expect(Buffer.from(extractExeFromZip(archive)).equals(Buffer.from(exe))).toBe(true);
    }
  });

  test("rejects archives without an exe or that are not zips", () => {
    expect(() => extractExeFromZip(zip([{ name: "a.txt", data: new Uint8Array([1]), deflate: false }]))).toThrow("no .exe");
    expect(() => extractExeFromZip(new Uint8Array(64))).toThrow("not a zip");
  });
});
