import type { CidrEntry, Origin } from "./types.ts";

export interface ParsedCidr {
  v: 4 | 6;
  addr: bigint;
  len: number;
  /** True when the input had host bits set and `addr` was masked down to the network address. */
  masked: boolean;
}

const bitsOf = (v: 4 | 6): number => (v === 4 ? 32 : 128);

function parseV4(s: string): bigint | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let n = 0n;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const o = Number(p);
    if (o > 255) return null;
    n = (n << 8n) | BigInt(o);
  }
  return n;
}

function parseV6(s: string): bigint | null {
  if (!/^[0-9a-fA-F:.]+$/.test(s) || !s.includes(":")) return null;
  const dbl = s.indexOf("::");
  if (dbl !== s.lastIndexOf("::")) return null;

  const toGroups = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    const items = part.split(":");
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      if (item.includes(".")) {
        if (i !== items.length - 1) return null;
        const v4 = parseV4(item);
        if (v4 === null) return null;
        out.push(Number(v4 >> 16n), Number(v4 & 0xffffn));
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(item)) return null;
        out.push(parseInt(item, 16));
      }
    }
    return out;
  };

  let groups: number[];
  if (dbl >= 0) {
    const head = toGroups(s.slice(0, dbl));
    const tail = toGroups(s.slice(dbl + 2));
    if (!head || !tail) return null;
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return null;
    groups = [...head, ...new Array<number>(fill).fill(0), ...tail];
  } else {
    const all = toGroups(s);
    if (!all) return null;
    groups = all;
  }
  if (groups.length !== 8) return null;
  let n = 0n;
  for (const g of groups) n = (n << 16n) | BigInt(g);
  return n;
}

/** Parses `a.b.c.d`, `a.b.c.d/n`, an IPv6 address or `addr/n`. Host bits are masked off. */
export function parseCidr(raw: string): ParsedCidr | null {
  const s = raw.trim();
  const slash = s.indexOf("/");
  const ip = slash >= 0 ? s.slice(0, slash) : s;
  const lenStr = slash >= 0 ? s.slice(slash + 1) : null;

  let v: 4 | 6;
  let addr: bigint | null;
  if (ip.includes(":")) {
    v = 6;
    addr = parseV6(ip);
  } else {
    v = 4;
    addr = parseV4(ip);
  }
  if (addr === null) return null;

  const bits = bitsOf(v);
  let len = bits;
  if (lenStr !== null) {
    if (!/^\d{1,3}$/.test(lenStr)) return null;
    len = Number(lenStr);
    if (len > bits) return null;
  }
  const hostMask = (1n << BigInt(bits - len)) - 1n;
  const net = addr & ~hostMask;
  return { v, addr: net, len, masked: net !== addr };
}

export function formatCidr(c: { v: 4 | 6; addr: bigint; len: number }): string {
  if (c.v === 4) {
    const a = c.addr;
    return `${(a >> 24n) & 255n}.${(a >> 16n) & 255n}.${(a >> 8n) & 255n}.${a & 255n}/${c.len}`;
  }
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((c.addr >> BigInt(i * 16)) & 0xffffn));
  // Longest run of zero groups (>= 2) is compressed to `::` (RFC 5952).
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8;) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = (g: number) => g.toString(16);
  let text: string;
  if (bestLen >= 2) {
    const left = groups.slice(0, bestStart).map(hex).join(":");
    const right = groups
      .slice(bestStart + bestLen)
      .map(hex)
      .join(":");
    text = `${left}::${right}`;
  } else {
    text = groups.map(hex).join(":");
  }
  return `${text}/${c.len}`;
}

export function cidrKey(c: { v: 4 | 6; addr: bigint; len: number }): string {
  return `${c.v}/${c.addr.toString(16)}/${c.len}`;
}

/**
 * Drops duplicates and subnets contained in another entry, merges adjacent siblings,
 * and returns the result sorted (IPv4 first, then IPv6, each by address).
 */
export function mergeCidrs(entries: CidrEntry[]): CidrEntry[] {
  const sorted = [...entries].sort((a, b) => {
    if (a.v !== b.v) return a.v - b.v;
    if (a.addr !== b.addr) return a.addr < b.addr ? -1 : 1;
    return a.len - b.len;
  });

  // Aligned CIDR blocks are either nested or disjoint; sorted by (addr, len), a container comes first.
  const kept: CidrEntry[] = [];
  let lastEnd = -1n;
  let lastV: 4 | 6 | 0 = 0;
  for (const c of sorted) {
    if (c.v === lastV && c.addr <= lastEnd) continue;
    kept.push(c);
    lastV = c.v;
    lastEnd = c.addr + (1n << BigInt(bitsOf(c.v) - c.len)) - 1n;
  }

  const out: CidrEntry[] = [];
  for (const c of kept) {
    out.push(c);
    while (out.length >= 2) {
      const b = out[out.length - 1]!;
      const a = out[out.length - 2]!;
      if (a.v !== b.v || a.len !== b.len || a.len === 0) break;
      const size = 1n << BigInt(bitsOf(a.v) - a.len);
      if (b.addr !== a.addr + size || a.addr % (size * 2n) !== 0n) break;
      out.length -= 2;
      out.push({ v: a.v, addr: a.addr, len: a.len - 1, origin: a.origin });
    }
  }
  return out;
}

export function makeCidr(raw: string, origin: Origin): { entry: CidrEntry; masked: boolean } | null {
  const p = parseCidr(raw);
  if (!p) return null;
  return { entry: { v: p.v, addr: p.addr, len: p.len, origin }, masked: p.masked };
}
