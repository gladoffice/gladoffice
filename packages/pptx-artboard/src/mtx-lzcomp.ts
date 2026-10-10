// SPDX-License-Identifier: Apache-2.0
import { MTX_MAX_BYTES, MtxBits, requireMtx } from './mtx-binary'

// Monotype MTX, W3C Submission 2008, Appendix C. Original TypeScript implementation.
// https://www.w3.org/submissions/MTX/#Sample
const DICTIONARY_SIZE = 7168

type HuffmanNode = { parent: number; left: number; right: number; symbol: number; weight: number }

class AdaptiveHuffman {
  private readonly nodes: HuffmanNode[]
  private readonly leaves: number[]

  constructor(range: number) {
    this.nodes = Array.from({ length: range * 2 }, (_, index) => ({
      parent: Math.floor(index / 2),
      left: index < range ? index * 2 : 0,
      right: index < range ? index * 2 + 1 : 0,
      symbol: index < range ? -1 : index - range,
      weight: 1,
    }))
    this.leaves = Array.from({ length: range }, (_, symbol) => range + symbol)
    for (let index = range - 1; index >= 1; index--) {
      this.nodes[index].weight = this.nodes[index * 2].weight + this.nodes[index * 2 + 1].weight
    }
    if (range > 256) {
      this.update(this.leaves[256])
      this.update(this.leaves[257])
      for (let i = 0; i < 12; i++) this.update(this.leaves[range - 3])
      for (let i = 0; i < 6; i++) this.update(this.leaves[range - 2])
    } else {
      for (let round = 0; round < 2; round++) {
        for (let symbol = 0; symbol < range; symbol++) this.update(this.leaves[symbol])
      }
    }
  }

  read(bits: MtxBits): number {
    let index = 1
    while (this.nodes[index].symbol < 0) {
      const node = this.nodes[index]
      index = bits.bit() ? node.right : node.left
    }
    const symbol = this.nodes[index].symbol
    this.update(index)
    return symbol
  }

  private update(index: number): void {
    while (index > 1) {
      const weight = this.nodes[index].weight
      // The nodes are in descending weight order. Find the first equal-weight node.
      let low = 2
      let high = index
      while (low < high) {
        const middle = Math.floor((low + high) / 2)
        if (this.nodes[middle].weight > weight) low = middle + 1
        else high = middle
      }
      if (low !== index) {
        const oldParent = this.nodes[index].parent
        const newParent = this.nodes[low].parent
        ;[this.nodes[index], this.nodes[low]] = [this.nodes[low], this.nodes[index]]
        this.nodes[index].parent = oldParent
        this.nodes[low].parent = newParent
        for (const moved of [index, low]) {
          const node = this.nodes[moved]
          if (node.symbol >= 0) this.leaves[node.symbol] = moved
          else {
            this.nodes[node.left].parent = moved
            this.nodes[node.right].parent = moved
          }
        }
        index = low
      }
      this.nodes[index].weight++
      index = this.nodes[index].parent
    }
    this.nodes[1].weight++
  }
}

function undoRunLength(bytes: Uint8Array, limit: number): Uint8Array {
  requireMtx(bytes.length > 0)
  const escape = bytes[0]
  let length = 0
  for (let position = 1; position < bytes.length; position++) {
    if (bytes[position] !== escape) length++
    else {
      requireMtx(position + 1 < bytes.length)
      const count = bytes[++position]
      if (count === 0) length++
      else {
        requireMtx(position + 1 < bytes.length)
        position++
        length += count
      }
    }
    requireMtx(length <= limit)
  }
  const output = new Uint8Array(length)
  let offset = 0
  for (let position = 1; position < bytes.length; position++) {
    if (bytes[position] !== escape) output[offset++] = bytes[position]
    else {
      const count = bytes[++position]
      if (count === 0) output[offset++] = escape
      else {
        output.fill(bytes[++position], offset, offset + count)
        offset += count
      }
    }
  }
  return output
}

/** Decode one version-3 LZCOMP block. Throws on malformed input; used by decodeMtx. */
export function decodeLzcomp(
  bytes: Uint8Array,
  copyLimit: number,
  limit = MTX_MAX_BYTES,
): Uint8Array {
  requireMtx(bytes.length <= MTX_MAX_BYTES && limit >= 0 && limit <= MTX_MAX_BYTES)
  requireMtx(Number.isInteger(copyLimit) && copyLimit >= 0 && copyLimit <= 0xffffff)
  const bits = new MtxBits(bytes)
  const runLength = bits.bit() !== 0
  const length = bits.value(24)
  requireMtx(length <= limit)
  let distanceRanges = 1
  while (8 ** distanceRanges < length) distanceRanges++
  const duplicate2 = 256 + distanceRanges * 8
  const symbols = new AdaptiveHuffman(duplicate2 + 3)
  const lengths = new AdaptiveHuffman(8)
  const distances = new AdaptiveHuffman(8)
  const window = Math.max(DICTIONARY_SIZE + 64, copyLimit)
  const history = new Uint8Array(DICTIONARY_SIZE + length)
  let position = 0
  for (let first = 0; first < 32; first++) {
    for (let second = 0; second < 96; second++) {
      history[position++] = first
      history[position++] = second
    }
  }
  for (let byte = 0; byte < 256; byte++) {
    history.fill(byte, position, position + 4)
    position += 4
  }
  while (position < history.length) {
    const symbol = symbols.read(bits)
    if (symbol < 256) history[position++] = symbol
    else if (symbol >= duplicate2) {
      const distance = (symbol - duplicate2 + 1) * 2
      history[position] = history[position - distance]
      position++
    } else {
      const rangeCount = Math.floor((symbol - 256) / 8) + 1
      let part = (symbol - 256) % 8
      let count = part & 3
      let digits = 1
      while (part & 4) {
        requireMtx(digits++ < 12)
        part = lengths.read(bits)
        count = count * 4 + (part & 3)
        requireMtx(count <= length)
      }
      count += 2
      let distance = 0
      for (let range = 0; range < rangeCount; range++) {
        distance = distance * 8 + distances.read(bits)
      }
      distance++
      if (distance >= 512) count++
      const back = distance + count - 1
      requireMtx(back <= window && back <= position && count <= history.length - position)
      // MTX's offset is to the last source byte, so source and target never overlap.
      history.copyWithin(position, position - back, position - back + count)
      position += count
    }
  }
  bits.finish()
  const output = history.subarray(DICTIONARY_SIZE)
  return runLength ? undoRunLength(output, limit) : output.slice()
}
