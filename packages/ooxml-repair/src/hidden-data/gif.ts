// SPDX-License-Identifier: Apache-2.0
// Metadata blocks of a GIF (comments, application data such as XMP), found and cut without
// touching the pictures; the animation loop (`NETSCAPE2.0`, `ANIMEXTS1.0`) stays (docs/spec/office-hidden-data.md,
// picture-metadata).

interface Block {
  start: number
  end: number
  /** comment, XMP or application data; undefined for a block that stays */
  kind?: string | undefined
}

/** The end of the data sub-blocks starting at `at` (after their zero terminator), or -1. */
function subBlocks(b: Uint8Array, at: number): number {
  while (at < b.length) {
    const size = b[at]!
    at += 1 + size
    if (!size) return at
  }
  return -1
}

/** The blocks after the header, or null when the bytes are not a GIF this can read. */
function blocks(b: Uint8Array): { head: number; list: Block[] } | null {
  const sig = String.fromCharCode(...b.subarray(0, 6))
  if (b.length < 13 || (sig !== 'GIF87a' && sig !== 'GIF89a')) return null
  const table = (flags: number) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0)
  const head = 13 + table(b[10]!)
  const list: Block[] = []
  for (let at = head; at < b.length;) {
    const start = at
    const marker = b[at]
    if (marker === 0x3b) {
      list.push({ start, end: b.length })
      return { head, list }
    }
    if (marker === 0x2c) {
      if (at + 10 > b.length) return null
      at = subBlocks(b, at + 10 + table(b[at + 9]!) + 1)
    } else if (marker === 0x21) {
      at = subBlocks(b, at + 2)
    } else return null
    if (at < 0) return null
    let kind: string | undefined
    if (marker === 0x21 && b[start + 1] === 0xfe) kind = 'comment'
    else if (marker === 0x21 && b[start + 1] === 0xff) {
      const id = String.fromCharCode(...b.subarray(start + 3, start + 14))
      // the animation loop, in either block decoders read
      if (id !== 'NETSCAPE2.0' && id !== 'ANIMEXTS1.0')
        kind = id === 'XMP DataXMP' ? 'XMP' : 'application data'
    }
    list.push({ start, end: at, kind })
  }
  // without its trailer the GIF is left as it is
  return null
}

/** What metadata the GIF carries (comment, XMP, application data), or null when none. */
export function gifMetadata(b: Uint8Array): { kinds: string[] } | null {
  const kinds = [...new Set((blocks(b)?.list ?? []).flatMap((x) => x.kind ?? []))]
  return kinds.length ? { kinds } : null
}

/** The GIF without its comments and application data other than the animation loop. */
export function stripGifMetadata(b: Uint8Array): Uint8Array {
  const read = blocks(b)
  if (!read) return b
  const keep = read.list.filter((x) => !x.kind)
  const out = new Uint8Array(read.head + keep.reduce((n, x) => n + x.end - x.start, 0))
  out.set(b.subarray(0, read.head))
  let at = read.head
  for (const x of keep) {
    out.set(b.subarray(x.start, x.end), at)
    at += x.end - x.start
  }
  return out
}
