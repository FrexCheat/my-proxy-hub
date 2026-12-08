import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filterExcludedFiles, listResourceFiles, NAME_RE, type ResourceFile } from "./resources.ts";

describe("NAME_RE", () => {
  test("accepts geosite-style names, rejects separators and leading punctuation", () => {
    for (const ok of ["apple@cn", "geolocation-!cn", "category-ai-!cn", "a.b_c-d", "QuixoticHeart", "x"]) expect(NAME_RE.test(ok)).toBe(true);
    for (const bad of ["", "-a", "@cn", "!cn", ".hidden", "a/b", "a\\b", "a b", "a,b", "a*"]) expect(NAME_RE.test(bad)).toBe(false);
  });
});

describe("listResourceFiles", () => {
  let root: string;
  const put = async (path: string) => {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), "a.com\n");
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "mph-resources-"));
    await put("v/domain/cn.list");
    await put("v/domain/apple@cn.txt");
    await put("v/domain/twitter/x.list");
    await put("v/domain/twitter/twitter.yaml");
    await put("v/domain/twitter/cn@ads.list");
    await put("v/ipcidr/twitter.list");
    await put("v/domain/.gitkeep");
    await put("v/domain/twitter/.gitkeep");
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  test("flat files and topic directories, with `@` in names, hidden files skipped", async () => {
    const files = await listResourceFiles(root);
    expect(files.map((f) => [f.vendor, f.type, f.topic, f.label, f.ext])).toEqual([
      ["v", "domain", "apple@cn", null, ".txt"],
      ["v", "domain", "cn", null, ".list"],
      ["v", "domain", "twitter", "cn@ads", ".list"],
      ["v", "domain", "twitter", "twitter", ".yaml"],
      ["v", "domain", "twitter", "x", ".list"],
      ["v", "ipcidr", "twitter", null, ".list"],
    ]);
  });

  test("layout violations are errors that name the path", async () => {
    const bad = await mkdtemp(join(tmpdir(), "mph-resources-bad-"));
    try {
      for (const [path, message] of [
        ["v/domain/t/sub/a.list", "unsupported entry"],
        ["v/domain/t/a.bin", "unsupported entry"],
        ["v/domain/a.bin", "unsupported entry"],
        ["v/domain/t/ bad.list", "invalid label name"],
        ["v/domain/ bad.list", "invalid topic name"],
        ["v/nonsense/a.list", "expected one of"],
        ["a b/domain/a.list", "invalid vendor name"],
      ] as const) {
        const dir = await mkdtemp(join(bad, "case-"));
        await mkdir(join(dir, path, ".."), { recursive: true });
        await writeFile(join(dir, path), "x\n");
        await expect(listResourceFiles(dir)).rejects.toThrow(message);
      }
    } finally {
      await rm(bad, { recursive: true, force: true });
    }
  });
});

describe("filterExcludedFiles", () => {
  const file = (vendor: string, type: ResourceFile["type"], topic: string, label: string | null, ext = ".list"): ResourceFile => {
    const rel = `resources/${vendor}/${type}/${label === null ? `${topic}${ext}` : `${topic}/${label}${ext}`}`;
    return { vendor, type, topic, label, ext, path: `/abs/${rel}`, rel };
  };
  const files = [
    file("a", "classical", "x", null),
    file("a", "classical", "x", null, ".yaml"),
    file("a", "domain", "x", null),
    file("b", "classical", "x", null),
    file("a", "domain", "t", "one"),
    file("a", "domain", "t", "two"),
    file("a", "domain", "t", "two", ".yaml"),
  ];
  const rels = (excludes: string[]) => filterExcludedFiles(files, excludes).map((f) => f.rel);

  test("vendor/type/topic drops the topic, regardless of extension", () => {
    expect(rels(["a/classical/x"])).toEqual(rels([]).filter((r) => !r.startsWith("resources/a/classical/")));
  });

  test("vendor/type/topic also drops every file of a topic directory", () => {
    expect(rels(["a/domain/t"])).toEqual(["resources/a/classical/x.list", "resources/a/classical/x.yaml", "resources/a/domain/x.list", "resources/b/classical/x.list"]);
  });

  test("vendor/type/topic/label drops that part only, regardless of extension", () => {
    expect(rels(["a/domain/t/two"])).toEqual(rels([]).filter((r) => !r.includes("/t/two.")));
    expect(rels(["a/domain/t/two"])).toContain("resources/a/domain/t/one.list");
  });

  test("an item that matches nothing is an error", () => {
    expect(() => rels(["a/classical/typo"])).toThrow("matches no file");
    expect(() => rels(["a/domain/t/three"])).toThrow("matches no file");
    // A label is only addressable in the directory form; a flat file has none.
    expect(() => rels(["a/classical/x/x"])).toThrow("matches no file");
  });
});
