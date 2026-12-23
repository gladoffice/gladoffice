// SPDX-License-Identifier: Apache-2.0
/**
 * A small Brotli compressor (RFC 7932) for Save As WOFF2, loaded only then: greedy LZ77
 * over a hash chain, then per meta-block one Huffman code each for literals, commands and
 * distances. No context modeling and no static dictionary: it compresses less tightly
 * than Google's encoder, and any Brotli decoder (every browser's) reads it.
 */

class BitWriter {
  private out: Uint8Array
  private length = 0
  private acc = 0
  private bits = 0

  constructor(capacity: number) {
    this.out = new Uint8Array(Math.max(64, capacity))
  }

  write(count: number, value: number) {
    while (count > 0) {
      const take = Math.min(count, 16)
      this.acc |= (value & ((1 << take) - 1)) << this.bits
      this.bits += take
      value = Math.floor(value / 2 ** take)
      count -= take
      while (this.bits >= 8) {
        if (this.length === this.out.length) {
          const grown = new Uint8Array(this.out.length * 2)
          grown.set(this.out)
          this.out = grown
        }
        this.out[this.length++] = this.acc & 0xff
        this.acc >>>= 8
        this.bits -= 8
      }
    }
  }

  finish(): Uint8Array {
    if (this.bits > 0) this.write(8 - this.bits, 0)
    return this.out.slice(0, this.length)
  }
}

/** code lengths of a Huffman code over `counts`, none longer than `limit` */
export function huffmanLengths(counts: ArrayLike<number>, limit: number): Uint8Array {
  const n = counts.length
  const lengths = new Uint8Array(n)
  const used: number[] = []
  for (let i = 0; i < n; i++) if (counts[i]! > 0) used.push(i)
  if (used.length === 0) return lengths
  if (used.length === 1) {
    lengths[used[0]!] = 1
    return lengths
  }
  for (let floor = 1; ; floor *= 2) {
    // two-queue Huffman: leaves in weight order, then the merged nodes in creation order
    const leaves = used
      .map((symbol) => ({ symbol, weight: Math.max(counts[symbol]!, floor) }))
      .sort((a, b) => a.weight - b.weight || a.symbol - b.symbol)
    const weight: number[] = leaves.map((l) => l.weight)
    const parent: number[] = new Array<number>(leaves.length).fill(-1)
    let leaf = 0
    let merged = leaves.length
    const take = () => {
      if (leaf < leaves.length && (merged >= weight.length || weight[leaf]! <= weight[merged]!))
        return leaf++
      return merged++
    }
    for (let k = 0; k < leaves.length - 1; k++) {
      const a = take()
      const b = take()
      const node = weight.length
      weight.push(weight[a]! + weight[b]!)
      parent.push(-1)
      parent[a] = parent[b] = node
    }
    const depth = new Array<number>(weight.length).fill(0)
    for (let i = weight.length - 2; i >= 0; i--) depth[i] = depth[parent[i]!]! + 1
    let max = 0
    for (let i = 0; i < leaves.length; i++) max = Math.max(max, depth[i]!)
    if (max <= limit) {
      leaves.forEach((l, i) => (lengths[l.symbol] = depth[i]!))
      return lengths
    }
  }
}

/** canonical codes for `lengths`, bit-reversed to be written lowest bit first */
function canonicalCodes(lengths: Uint8Array): Uint16Array {
  const count = new Uint16Array(16)
  for (const l of lengths) if (l) count[l]!++
  const next = new Uint16Array(16)
  let code = 0
  for (let bits = 1; bits < 16; bits++) {
    code = (code + count[bits - 1]!) << 1
    next[bits] = code
  }
  const codes = new Uint16Array(lengths.length)
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    const len = lengths[symbol]!
    if (!len) continue
    let c = next[len]!++
    let reversed = 0
    for (let i = 0; i < len; i++) {
      reversed = (reversed << 1) | (c & 1)
      c >>>= 1
    }
    codes[symbol] = reversed
  }
  return codes
}

const CODE_LENGTH_ORDER = [1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15]
/** the fixed code for code-length-code lengths 0..5: [bits, value] */
const CODE_LENGTH_CODE: Array<[number, number]> = [
  [2, 0],
  [4, 7],
  [3, 3],
  [2, 2],
  [2, 1],
  [4, 15],
]

interface Code {
  lengths: Uint8Array
  codes: Uint16Array
}

/** writes a prefix code for `counts` over an alphabet of `alphabetBits`; returns the code */
function writePrefixCode(w: BitWriter, counts: Uint32Array, alphabetBits: number): Code {
  let used = 0
  let only = 0
  for (let i = 0; i < counts.length; i++)
    if (counts[i]) {
      used++
      only = i
    }
  if (used <= 1) {
    // the simple form with one symbol, which then takes no bits
    w.write(2, 1)
    w.write(2, 0)
    w.write(alphabetBits, only)
    return { lengths: new Uint8Array(counts.length), codes: new Uint16Array(counts.length) }
  }
  const lengths = huffmanLengths(counts, 15)
  let end = lengths.length
  while (end > 0 && lengths[end - 1] === 0) end--
  // the lengths as code-length symbols: 0-15, and 17 for runs of 3-10 zeros (never two
  // 17s in a row, which would multiply their counts)
  const tokens: number[] = []
  const extras: number[] = []
  for (let i = 0; i < end;) {
    if (lengths[i] !== 0) {
      tokens.push(lengths[i++]!)
      extras.push(0)
      continue
    }
    let run = 0
    while (i + run < end && lengths[i + run] === 0) run++
    i += run
    while (run >= 3) {
      const k = Math.min(run, 10)
      tokens.push(17)
      extras.push(k - 3)
      run -= k
      if (run > 0) {
        tokens.push(0)
        extras.push(0)
        run--
      }
    }
    for (; run > 0; run--) {
      tokens.push(0)
      extras.push(0)
    }
  }
  const tokenCounts = new Uint32Array(18)
  for (const t of tokens) tokenCounts[t]!++
  const clLengths = huffmanLengths(tokenCounts, 5)
  const distinct = tokenCounts.filter((c) => c > 0).length
  w.write(2, 0) // HSKIP
  if (distinct === 1) {
    // a single code length symbol: written with any length, then read with no bits
    for (const symbol of CODE_LENGTH_ORDER) {
      const [bits, value] = CODE_LENGTH_CODE[clLengths[symbol]!]!
      w.write(bits, value)
    }
    for (let i = 0; i < tokens.length; i++) if (tokens[i] === 17) w.write(3, extras[i]!)
  } else {
    let last = 0
    CODE_LENGTH_ORDER.forEach((symbol, i) => {
      if (clLengths[symbol]) last = i
    })
    for (let i = 0; i <= last; i++) {
      const [bits, value] = CODE_LENGTH_CODE[clLengths[CODE_LENGTH_ORDER[i]!]!]!
      w.write(bits, value)
    }
    const clCodes = canonicalCodes(clLengths)
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!
      w.write(clLengths[t]!, clCodes[t]!)
      if (t === 17) w.write(3, extras[i]!)
    }
  }
  return { lengths, codes: canonicalCodes(lengths) }
}

const INSERT_BASE = [
  0, 1, 2, 3, 4, 5, 6, 8, 10, 14, 18, 26, 34, 50, 66, 98, 130, 194, 322, 578, 1090, 2114, 6210,
  22594,
]
const INSERT_EXTRA = [0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14, 24]
const COPY_BASE = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 18, 22, 30, 38, 54, 70, 102, 134, 198, 326, 582, 1094, 2118,
]
const COPY_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 24]

function lengthCode(base: number[], value: number): number {
  let code = base.length - 1
  while (base[code]! > value) code--
  return code
}

/** the command symbol for an insert code and a copy code, with an explicit distance */
function commandCode(insert: number, copy: number): number {
  const offset = 2 * ((copy >> 3) + 3 * (insert >> 3))
  return ((offset << 5) + 0x40 + ((0x520d40 >> offset) & 0xc0)) | ((insert & 7) << 3) | (copy & 7)
}

/** distance code (NPOSTFIX 0, NDIRECT 0) and its extra bits */
function distanceCode(distance: number): [number, number, number] {
  const x = distance + 3
  const top = 31 - Math.clz32(x)
  const bits = top - 1
  const half = (x >>> bits) & 1
  return [16 + 2 * (bits - 1) + half, bits, x & ((1 << bits) - 1)]
}

interface Command {
  insert: number
  copy: number
  distance: number
}

const WINDOW_BITS = 22
const MAX_DISTANCE = (1 << WINDOW_BITS) - 16
/** a meta-block is written in one step, so it stays short */
const META_BLOCK = 1 << 18
const MIN_MATCH = 4
const MAX_MATCH = 1 << 16
const CHAIN = 24
const HASH_BITS = 16

export function* brotliCompress(
  input: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Generator<void, Uint8Array> {
  const w = new BitWriter(input.length / 2 + 1024)
  // WBITS 22: a 1, then 22 - 17 in three bits
  w.write(1, 1)
  w.write(3, WINDOW_BITS - 17)
  const head = new Int32Array(1 << HASH_BITS).fill(-1)
  const prev = new Int32Array(input.length)
  const hash = (i: number) =>
    (Math.imul(
      input[i]! | (input[i + 1]! << 8) | (input[i + 2]! << 16) | (input[i + 3]! << 24),
      0x1e35a7bd,
    ) >>>
      (32 - HASH_BITS)) &
    ((1 << HASH_BITS) - 1)
  const insertHash = (i: number) => {
    if (i + MIN_MATCH > input.length) return
    const h = hash(i)
    prev[i] = head[h]!
    head[h] = i
  }

  for (let start = 0; start < input.length; start += META_BLOCK) {
    const end = Math.min(input.length, start + META_BLOCK)
    const commands: Command[] = []
    let literalStart = start
    let pos = start
    let steps = 0
    while (pos < end) {
      if (++steps % 1024 === 0) yield
      let bestLength = 0
      let bestDistance = 0
      if (pos + MIN_MATCH <= end) {
        const h = hash(pos)
        let candidate = head[h]!
        const maxLength = Math.min(MAX_MATCH, end - pos)
        for (let chain = 0; candidate >= 0 && chain < CHAIN; chain++) {
          const distance = pos - candidate
          if (distance > MAX_DISTANCE) break
          if (input[candidate + bestLength] === input[pos + bestLength]) {
            let length = 0
            while (length < maxLength && input[candidate + length] === input[pos + length]) length++
            if (length > bestLength) {
              bestLength = length
              bestDistance = distance
              if (length === maxLength) break
            }
          }
          candidate = prev[candidate]!
        }
      }
      if (bestLength >= MIN_MATCH) {
        commands.push({ insert: pos - literalStart, copy: bestLength, distance: bestDistance })
        for (let i = 0; i < bestLength; i++) insertHash(pos + i)
        pos += bestLength
        literalStart = pos
      } else {
        insertHash(pos)
        pos++
      }
    }
    if (literalStart < end) commands.push({ insert: end - literalStart, copy: 0, distance: 0 })
    writeMetaBlock(w, input, start, end, commands)
    onProgress?.(end, input.length)
    yield
  }
  // the last, empty meta-block
  w.write(1, 1)
  w.write(1, 1)
  return w.finish()
}

function writeMetaBlock(
  w: BitWriter,
  input: Uint8Array,
  start: number,
  end: number,
  commands: Command[],
) {
  const literalCounts = new Uint32Array(256)
  const commandCounts = new Uint32Array(704)
  const distanceCounts = new Uint32Array(64)
  const symbols = commands.map((c) => {
    const insert = lengthCode(INSERT_BASE, c.insert)
    // a last command without a copy still names a copy length, which is never used
    const copy = lengthCode(COPY_BASE, Math.max(c.copy, 2))
    const command = commandCode(insert, copy)
    commandCounts[command]!++
    const distance = c.copy ? distanceCode(c.distance) : undefined
    if (distance) distanceCounts[distance[0]]!++
    return { insert, copy, command, distance }
  })
  let at = start
  for (const c of commands) {
    for (let i = 0; i < c.insert; i++) literalCounts[input[at + i]!]!++
    at += c.insert + c.copy
  }

  // header: not last, MLEN, compressed
  const length = end - start - 1
  const nibbles = Math.max(4, Math.ceil((32 - Math.clz32(length)) / 4))
  w.write(1, 0)
  w.write(2, nibbles - 4)
  w.write(nibbles * 4, length)
  w.write(1, 0)
  // one block type each for literals, commands and distances
  w.write(1, 0)
  w.write(1, 0)
  w.write(1, 0)
  w.write(2, 0) // NPOSTFIX
  w.write(4, 0) // NDIRECT
  w.write(2, 0) // the literal context mode (LSB6)
  w.write(1, 0) // one literal tree
  w.write(1, 0) // one distance tree
  const literal = writePrefixCode(w, literalCounts, 8)
  const command = writePrefixCode(w, commandCounts, 10)
  const distance = writePrefixCode(w, distanceCounts, 6)

  at = start
  commands.forEach((c, k) => {
    const s = symbols[k]!
    w.write(command.lengths[s.command]!, command.codes[s.command]!)
    w.write(INSERT_EXTRA[s.insert]!, c.insert - INSERT_BASE[s.insert]!)
    w.write(COPY_EXTRA[s.copy]!, Math.max(c.copy, 2) - COPY_BASE[s.copy]!)
    for (let i = 0; i < c.insert; i++) {
      const byte = input[at + i]!
      w.write(literal.lengths[byte]!, literal.codes[byte]!)
    }
    at += c.insert
    if (s.distance) {
      const [code, bits, extra] = s.distance
      w.write(distance.lengths[code]!, distance.codes[code]!)
      w.write(bits, extra)
      at += c.copy
    }
  })
}
