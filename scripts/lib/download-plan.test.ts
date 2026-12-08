import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { planDownloads, removeStaleFiles, type Source } from "./download-plan.ts";

const R = join(sep, "res");
const src = (topic: string, url: string, extra: Partial<Source> = {}): Source => ({ vendor: "v", type: "domain", topic, url, ...extra });
/** destination paths relative to the resources directory, with `/` */
const paths = (list: Source[]) => planDownloads(list, R).map((p) => relative(R, p.path).split(sep).join("/"));

describe("planDownloads: layout", () => {
  test("one source is a flat file; several go into a topic directory, all of them, in any order", () => {
    const x = src("twitter", "https://h/geosite/x.list");
    const t = src("twitter", "https://h/geosite/twitter.list");
    const other = src("cn", "https://h/geosite/cn.list");
    const ip = src("twitter", "https://h/geoip/twitter.list", { type: "ipcidr" });

    expect(paths([x, t, other, ip])).toEqual(["v/domain/twitter/x.list", "v/domain/twitter/twitter.list", "v/domain/cn.list", "v/ipcidr/twitter.list"]);
    expect(paths([t, x])).toEqual(["v/domain/twitter/twitter.list", "v/domain/twitter/x.list"]);
  });

  test("the same topic under different vendors or types is not a group", () => {
    expect(paths([src("d", "https://h/a.list"), src("d", "https://h/b.list", { vendor: "w" }), src("d", "https://h/c.list", { type: "classical" })])).toEqual([
      "v/domain/d.list",
      "w/domain/d.list",
      "v/classical/d.list",
    ]);
  });

  test("ids name vendor/type/topic, plus the label for a topic directory", () => {
    const ids = planDownloads([src("t", "https://h/a.list"), src("t", "https://h/b.list"), src("u", "https://h/u.list")], R).map((p) => p.id);
    expect(ids).toEqual(["v/domain/t/a", "v/domain/t/b", "v/domain/u"]);
  });
});

describe("planDownloads: names from geosite-style URLs", () => {
  test("`@` and `!` survive in labels and topics", () => {
    expect(
      paths([
        src("games", "https://h/geosite/category-games@cn.list"),
        src("games", "https://h/geosite/category-ai-!cn.list"),
        src("geolocation-!cn", "https://h/geosite/geolocation-!cn.list"),
      ]),
    ).toEqual(["v/domain/games/category-games@cn.list", "v/domain/games/category-ai-!cn.list", "v/domain/geolocation-!cn.list"]);
  });
});

describe("planDownloads: extension", () => {
  test("taken from the URL path, lowercased; the query string is ignored", () => {
    expect(paths([src("a", "https://h/p/Rules.YAML?token=secret#frag")])).toEqual(["v/domain/a.yaml"]);
  });

  test("`ext` fills in when the path has none, and overrides it when it has one", () => {
    expect(paths([src("a", "https://h/export?name=a", { ext: ".txt" })])).toEqual(["v/domain/a.txt"]);
    expect(paths([src("a", "https://h/a.list", { ext: ".yml" })])).toEqual(["v/domain/a.yml"]);
  });

  test("a missing or unsupported extension is an error that never prints the query string", () => {
    expect(() => paths([src("a", "https://h/export?token=secret")])).toThrow("set `ext`");
    expect(() => paths([src("a", "https://h/a.json")])).toThrow("set `ext`");
    expect(() => paths([src("a", "https://h/a.list", { ext: ".json" })])).toThrow("must be one of");
    try {
      paths([src("a", "https://h/export?token=secret")]);
    } catch (e) {
      expect(String(e)).not.toContain("secret");
    }
  });
});

describe("planDownloads: labels", () => {
  test("derived from the last path segment, stripping a rule-file extension only", () => {
    expect(paths([src("t", "https://h/data.v2.txt"), src("t", "https://h/plain", { ext: ".list" })])).toEqual(["v/domain/t/data.v2.txt", "v/domain/t/plain.list"]);
    // `.v2` is not a rule-file extension, so it stays part of the label.
    expect(paths([src("t", "https://h/data.v2", { ext: ".txt" }), src("t", "https://h/b.list")])).toEqual(["v/domain/t/data.v2.txt", "v/domain/t/b.list"]);
  });

  test("`label` wins over the URL, and the query string never contributes", () => {
    expect(paths([src("t", "https://h/a.list?name=zzz", { label: "first" }), src("t", "https://h/b.list?name=yyy")])).toEqual(["v/domain/t/first.list", "v/domain/t/b.list"]);
  });

  test("no usable file name in a multi-source topic is an error, but not in a single-source one", () => {
    expect(paths([src("t", "https://h/dir/", { ext: ".txt" })])).toEqual(["v/domain/t.txt"]);
    expect(() => paths([src("t", "https://h/dir/", { ext: ".txt" }), src("t", "https://h/b.list")])).toThrow("set `label`");
    expect(() => paths([src("t", "https://h/a%20b.list"), src("t", "https://h/b.list")])).toThrow("set `label`");
  });

  test("duplicate labels, case-insensitively, are errors that name both URLs", () => {
    expect(() => paths([src("t", "https://h/one/a.list"), src("t", "https://h/two/A.txt")])).toThrow(/belongs to both https:\/\/h\/one\/a\.list and https:\/\/h\/two\/A\.txt/);
    expect(paths([src("t", "https://h/one/a.list"), src("t", "https://h/two/a.list", { label: "a2" })])).toEqual(["v/domain/t/a.list", "v/domain/t/a2.list"]);
  });

  test("an explicit label must be a valid name", () => {
    expect(() => paths([src("t", "https://h/a.list", { label: "../x" }), src("t", "https://h/b.list")])).toThrow("invalid label");
  });
});

describe("planDownloads: input validation", () => {
  test("rejects reserved vendor, bad names, unknown type and unparsable URLs", () => {
    expect(() => paths([src("a", "https://h/a.list", { vendor: "custom" })])).toThrow("reserved");
    expect(() => paths([src("a/b", "https://h/a.list")])).toThrow("invalid vendor or topic");
    expect(() => paths([src("a", "https://h/a.list", { vendor: "../x" })])).toThrow("invalid vendor or topic");
    expect(() => paths([src("a", "https://h/a.list", { type: "nope" as Source["type"] })])).toThrow("type must be one of");
    expect(() => paths([src("a", "not a url")])).toThrow("invalid URL");
  });
});

describe("removeStaleFiles", () => {
  let dir: string;
  const touch = async (path: string) => {
    await mkdir(join(dir, path, ".."), { recursive: true });
    await writeFile(join(dir, path), "x\n");
  };
  const exists = (path: string) => existsSync(join(dir, path));

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "mph-stale-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  test("a topic that grew from one source to two loses its old flat file", async () => {
    await touch("v/domain/twitter.list");
    await touch("v/domain/cn.list");
    const plan = planDownloads([src("twitter", "https://h/x.list"), src("twitter", "https://h/twitter.list"), src("cn", "https://h/cn.list")], dir);
    await touch("v/domain/twitter/x.list");
    await touch("v/domain/twitter/twitter.list");

    expect(await removeStaleFiles(dir, plan)).toEqual(["v/domain/twitter.list"]);
    expect(exists("v/domain/twitter.list")).toBe(false);
    expect(exists("v/domain/twitter/x.list")).toBe(true);
    expect(exists("v/domain/cn.list")).toBe(true);
  });

  test("a topic that shrank back to one source loses its directory", async () => {
    await touch("v/domain/twitter/x.list");
    await touch("v/domain/twitter/twitter.list");
    const plan = planDownloads([src("twitter", "https://h/twitter.list")], dir);
    await touch("v/domain/twitter.list");

    expect(await removeStaleFiles(dir, plan)).toEqual(["v/domain/twitter/twitter.list", "v/domain/twitter/x.list"]);
    expect(exists("v/domain/twitter")).toBe(false);
    expect(exists("v/domain")).toBe(true);
    expect(exists("v/domain/twitter.list")).toBe(true);
  });

  test("removed sources and old extensions go; other vendors, hidden files and unrelated files stay", async () => {
    await touch("v/domain/kept.list");
    await touch("v/domain/removed.list");
    await touch("v/ipcidr/removed.txt");
    await touch("v/domain/kept.yaml");
    await touch("v/domain/leftover.list.tmp");
    await touch("v/domain/.gitkeep");
    await touch("v/domain/NOTES.md");
    await touch("custom/domain/mine.list");
    await touch("other/domain/theirs.list");
    const plan = planDownloads([src("kept", "https://h/kept.list")], dir);

    expect(await removeStaleFiles(dir, plan)).toEqual(["v/domain/kept.yaml", "v/domain/leftover.list.tmp", "v/domain/removed.list", "v/ipcidr/removed.txt"]);
    for (const survivor of ["v/domain/kept.list", "v/domain/.gitkeep", "v/domain/NOTES.md", "custom/domain/mine.list", "other/domain/theirs.list"]) {
      expect(exists(survivor)).toBe(true);
    }
    // The type directories stay even when empty.
    expect(await readdir(join(dir, "v"))).toEqual(expect.arrayContaining(["domain", "ipcidr"]));
  });

  test("a vendor directory that does not exist yet is fine", async () => {
    expect(await removeStaleFiles(dir, planDownloads([src("a", "https://h/a.list")], dir))).toEqual([]);
  });

  test("an empty plan touches nothing", async () => {
    await touch("v/domain/a.list");
    expect(await removeStaleFiles(dir, [])).toEqual([]);
    expect(exists("v/domain/a.list")).toBe(true);
  });
});
