import { describe, expect, test } from "bun:test";
import { formatCidr, makeCidr, mergeCidrs, parseCidr } from "./cidr.ts";
import type { CidrEntry } from "./types.ts";

const origin = { file: "t", at: "L1" };
const entry = (s: string): CidrEntry => {
  const made = makeCidr(s, origin);
  if (!made) throw new Error(`bad test cidr ${s}`);
  return made.entry;
};
const merged = (...list: string[]) => mergeCidrs(list.map(entry)).map(formatCidr);

describe("parseCidr", () => {
  test("bare addresses get a full-length prefix", () => {
    expect(parseCidr("1.2.3.4")).toMatchObject({ v: 4, len: 32, masked: false });
    expect(parseCidr("2001:db8::1")).toMatchObject({ v: 6, len: 128, masked: false });
  });

  test("host bits are cleared and reported", () => {
    const p = parseCidr("1.2.3.4/24")!;
    expect(p.masked).toBe(true);
    expect(formatCidr(p)).toBe("1.2.3.0/24");
    expect(formatCidr(parseCidr("2001:db8::ffff/32")!)).toBe("2001:db8::/32");
  });

  test("rejects malformed input", () => {
    for (const bad of ["1.2.3.256", "1.2.3", "1.2.3.0/33", "::1/129", "1.2.3.0/", "1.2.3.0/-1", "1::2::3", "example.com", "12345::1", "1:2:3:4:5:6:7:8:9"]) {
      expect(parseCidr(bad)).toBeNull();
    }
  });

  test("accepts IPv4-mapped tail and /0", () => {
    expect(formatCidr(parseCidr("::ffff:1.2.3.4")!)).toBe("::ffff:102:304/128");
    expect(formatCidr(parseCidr("0.0.0.0/0")!)).toBe("0.0.0.0/0");
  });
});

describe("formatCidr", () => {
  test("compresses only the longest zero run, never a single group", () => {
    expect(formatCidr(parseCidr("1:0:0:2:0:0:0:3")!)).toBe("1:0:0:2::3/128");
    expect(formatCidr(parseCidr("1:0:2:3:4:5:6:7")!)).toBe("1:0:2:3:4:5:6:7/128");
    expect(formatCidr(parseCidr("::")!)).toBe("::/128");
    expect(formatCidr(parseCidr("2001:0db8:0:0:0:0:0:1/64")!)).toBe("2001:db8::/64");
  });
});

describe("mergeCidrs", () => {
  test("drops duplicates and contained subnets", () => {
    expect(merged("10.0.0.0/8", "10.1.0.0/16", "10.0.0.0/8", "10.255.255.255/32")).toEqual(["10.0.0.0/8"]);
  });

  test("merges adjacent siblings, cascading upward", () => {
    expect(merged("10.0.0.0/26", "10.0.0.64/26", "10.0.0.128/26", "10.0.0.192/26")).toEqual(["10.0.0.0/24"]);
    expect(merged("10.0.0.0/25", "10.0.0.128/25")).toEqual(["10.0.0.0/24"]);
  });

  test("does not merge neighbours that are not aligned siblings", () => {
    expect(merged("10.0.1.0/24", "10.0.2.0/24")).toEqual(["10.0.1.0/24", "10.0.2.0/24"]);
    expect(merged("10.0.0.0/24", "10.0.2.0/24")).toEqual(["10.0.0.0/24", "10.0.2.0/24"]);
  });

  test("a later container absorbs entries merged earlier", () => {
    expect(merged("10.0.0.0/25", "10.0.0.128/25", "10.0.0.0/23")).toEqual(["10.0.0.0/23"]);
  });

  test("IPv4 before IPv6, never mixed in a merge", () => {
    expect(merged("2001:db8::/32", "0.0.0.0/1", "128.0.0.0/1")).toEqual(["0.0.0.0/0", "2001:db8::/32"]);
    expect(merged("::/1", "8000::/1")).toEqual(["::/0"]);
  });
});
