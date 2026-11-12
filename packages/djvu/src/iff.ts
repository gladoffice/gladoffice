// SPDX-License-Identifier: Apache-2.0
/**
 * The IFF container of DjVu files (DjVu 3 specification, section 8): the "AT&T" magic, then
 * one FORM chunk holding further chunks, each on an even offset.
 */

/** One chunk: its id, and the byte range of its data in the file. */
export interface Chunk {
  id: string
  start: number
  end: number
  /** For FORM chunks: the secondary id (DJVU, DJVM, DJVI, THUM) and the chunks inside. */
  form?: string
  children?: Chunk[]
}

/** Thrown when the bytes are not a DjVu file or its container is broken. */
export class DjvuFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DjvuFormatError'
  }
}

function id4(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!)
}

/** Reads the chunks between `start` and `end`; a chunk running past `end` is cut short. */
export function readChunks(b: Uint8Array, start: number, end: number, depth = 0): Chunk[] {
  const out: Chunk[] = []
  let at = start
  while (at + 8 <= end) {
    const id = id4(b, at)
    const len = ((b[at + 4]! << 24) | (b[at + 5]! << 16) | (b[at + 6]! << 8) | b[at + 7]!) >>> 0
    const dataStart = at + 8
    const dataEnd = Math.min(end, dataStart + len)
    const chunk: Chunk = { id, start: dataStart, end: dataEnd }
    if (id === 'FORM' && dataEnd - dataStart >= 4 && depth < 4) {
      chunk.form = id4(b, dataStart)
      chunk.children = readChunks(b, dataStart + 4, dataEnd, depth + 1)
    }
    out.push(chunk)
    at = dataStart + len
    if (at & 1) at++
  }
  return out
}

/** Reads a whole DjVu file: checks the magic and returns its top FORM chunk. */
export function readIff(b: Uint8Array): Chunk {
  if (b.length < 16 || id4(b, 0) !== 'AT&T') throw new DjvuFormatError('Not a DjVu file')
  const [top] = readChunks(b, 4, b.length)
  if (!top || top.id !== 'FORM' || !top.children) throw new DjvuFormatError('Not a DjVu file')
  return top
}
