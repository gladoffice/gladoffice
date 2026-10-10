// SPDX-License-Identifier: Apache-2.0
// Test-only, deliberately literal-oriented MTX writer; no production encoder is shipped.
export class FontBytes {
  bytes: number[] = []
  byte(...values: number[]): this {
    this.bytes.push(...values.map((value) => value & 255))
    return this
  }
  word(...values: number[]): this {
    for (const value of values) this.byte(value >> 8, value)
    return this
  }
  long(value: number): this {
    return this.word(value >>> 16, value)
  }
  compact(value: number): this {
    if (value < 253) return this.byte(value)
    return this.byte(253).word(value)
  }
  append(values: Uint8Array | number[]): this {
    this.bytes.push(...values)
    return this
  }
  finish(): Uint8Array {
    return Uint8Array.from(this.bytes)
  }
}

class Bits {
  private bits: number[] = []
  write(value: number, count: number): void {
    for (let bit = count - 1; bit >= 0; bit--) this.bits.push((value >>> bit) & 1)
  }
  finish(): Uint8Array {
    const bytes = new Uint8Array(Math.ceil(this.bits.length / 8))
    this.bits.forEach((bit, position) => (bytes[position >> 3] |= bit << (7 - (position % 8))))
    return bytes
  }
}

type TreeNode = {
  rank: number
  weight: number
  parent?: TreeNode
  children?: TreeNode[]
  code?: number
}

class CodingTree {
  private nodes: TreeNode[]
  private symbols: TreeNode[]
  constructor(range: number) {
    this.nodes = Array.from({ length: range * 2 }, (_, rank) => ({ rank, weight: 1 }))
    this.symbols = this.nodes.slice(range)
    for (let rank = 1; rank < range; rank++) {
      const node = this.nodes[rank]
      node.children = [this.nodes[rank * 2], this.nodes[rank * 2 + 1]]
      for (const child of node.children) child.parent = node
    }
    this.symbols.forEach((node, symbol) => (node.code = symbol))
    for (let rank = range - 1; rank >= 1; rank--) {
      this.nodes[rank].weight = this.nodes[rank].children!.reduce(
        (sum, node) => sum + node.weight,
        0,
      )
    }
    if (range > 256) {
      for (const code of [
        256,
        257,
        ...Array<number>(12).fill(range - 3),
        ...Array<number>(6).fill(range - 2),
      ]) {
        this.advance(code)
      }
    } else {
      for (let repetition = 0; repetition < 2; repetition++) {
        for (let code = 0; code < range; code++) this.advance(code)
      }
    }
  }
  write(code: number, output: Bits): void {
    let node = this.symbols[code]
    const path: number[] = []
    while (node.parent) {
      path.push(node.parent.children![1] === node ? 1 : 0)
      node = node.parent
    }
    for (const bit of path.reverse()) output.write(bit, 1)
    this.advance(code)
  }
  private advance(code: number): void {
    let node: TreeNode | undefined = this.symbols[code]
    while (node) {
      let leader: number = node.rank
      while (leader > 1 && this.nodes[leader - 1].weight === node.weight) leader--
      if (leader > 1 && leader !== node.rank) {
        const other: TreeNode = this.nodes[leader]
        const parent = node.parent!
        const otherParent: TreeNode = other.parent!
        const side = parent.children!.indexOf(node)
        const otherSide = otherParent.children!.indexOf(other)
        parent.children![side] = other
        otherParent.children![otherSide] = node
        node.parent = otherParent
        other.parent = parent
        this.nodes[node.rank] = other
        this.nodes[other.rank] = node
        ;[node.rank, other.rank] = [other.rank, node.rank]
      }
      node.weight++
      node = node.parent
    }
  }
}

export type LzToken = number | { duplicate: 2 | 4 | 6 } | { length: number; distance: number }

export function lzcomp(
  tokens: LzToken[] | Uint8Array,
  options: { length?: number; runLength?: boolean } = {},
): Uint8Array {
  const all: LzToken[] = Array.from(tokens as LzToken[])
  const length =
    options.length ??
    all.reduce<number>(
      (sum, token) => sum + (typeof token === 'number' || 'duplicate' in token ? 1 : token.length),
      0,
    )
  let ranges = 1
  while (8 ** ranges < length) ranges++
  const symbols = new CodingTree(259 + 8 * ranges)
  const lengths = new CodingTree(8)
  const distances = new CodingTree(8)
  const bits = new Bits()
  bits.write(options.runLength ? 1 : 0, 1)
  bits.write(length, 24)
  for (const token of all) {
    if (typeof token === 'number') symbols.write(token, bits)
    else if ('duplicate' in token) symbols.write(256 + ranges * 8 + token.duplicate / 2 - 1, bits)
    else {
      let count = token.length - (token.distance >= 512 ? 3 : 2)
      const parts = [count % 4]
      while ((count = Math.floor(count / 4)) > 0) parts.unshift(4 + (count % 4))
      let distanceRanges = 1
      while (8 ** distanceRanges < token.distance) distanceRanges++
      symbols.write(256 + 8 * (distanceRanges - 1) + parts[0], bits)
      for (const part of parts.slice(1)) lengths.write(part, bits)
      for (let digit = distanceRanges - 1; digit >= 0; digit--) {
        distances.write(Math.floor((token.distance - 1) / 8 ** digit) % 8, bits)
      }
    }
  }
  return bits.finish()
}

export function sfnt(tables: Record<string, Uint8Array>): Uint8Array {
  const entries = Object.entries(tables).sort(([a], [b]) => a.localeCompare(b))
  const header = new FontBytes().long(0x10000).word(entries.length, 0, 0, 0)
  const data = new FontBytes()
  for (const [tag, bytes] of entries) {
    for (const character of tag) header.byte(character.charCodeAt(0))
    header
      .long(0)
      .long(bytes.length === 0 ? 0 : 12 + 16 * entries.length + data.bytes.length)
      .long(bytes.length)
    data.append(bytes)
    while (data.bytes.length % 4) data.byte(0)
  }
  return header.append(data.bytes).finish()
}

export function ctf(glyphs: Uint8Array[], extra: Record<string, Uint8Array> = {}): Uint8Array {
  const head = new Uint8Array(54)
  const view = new DataView(head.buffer)
  view.setUint32(0, 0x10000)
  view.setUint32(12, 0x5f0f3cf5)
  view.setUint16(18, 1000)
  const maxp = new Uint8Array(32)
  new DataView(maxp.buffer).setUint32(0, 0x10000)
  new DataView(maxp.buffer).setUint16(4, glyphs.length)
  return sfnt({
    head,
    maxp,
    loca: new Uint8Array(),
    glyf: new FontBytes().append(glyphs.flatMap((glyph) => Array.from(glyph))).finish(),
    ...extra,
  })
}

export function mtx(
  data: Uint8Array,
  push: Uint8Array = new Uint8Array(),
  code: Uint8Array = new Uint8Array(),
  copyLimit = 0xffffff,
): Uint8Array {
  const blocks = [lzcomp(data), lzcomp(push), lzcomp(code)]
  const output = new FontBytes().byte(3)
  const u24 = (value: number) => output.byte(value >> 16, value >> 8, value)
  u24(copyLimit)
  u24(10 + blocks[0].length)
  u24(10 + blocks[0].length + blocks[1].length)
  for (const block of blocks) output.append(block)
  return output.finish()
}

export function table(font: Uint8Array, tag: string): Uint8Array {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
  for (let offset = 12; offset < 12 + view.getUint16(4) * 16; offset += 16) {
    if (String.fromCharCode(...font.subarray(offset, offset + 4)) === tag) {
      return font.subarray(
        view.getUint32(offset + 8),
        view.getUint32(offset + 8) + view.getUint32(offset + 12),
      )
    }
  }
  throw new Error(`Missing ${tag} table`)
}

export function sum32(bytes: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < bytes.length; i += 4) {
    sum =
      (sum +
        (bytes[i] ?? 0) * 0x1000000 +
        ((bytes[i + 1] ?? 0) << 16) +
        ((bytes[i + 2] ?? 0) << 8) +
        (bytes[i + 3] ?? 0)) >>>
      0
  }
  return sum
}
