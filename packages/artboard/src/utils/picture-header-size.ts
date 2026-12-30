// SPDX-License-Identifier: Apache-2.0
// A picture's pixel size from its first bytes, without decoding it (the critic's checks and
// the fly-through's background layers read it; string and byte tests only, Node-safe).

/** The first bytes of a picture's data URL, enough for its header; undefined otherwise. */
function headerBytes(src: string): Uint8Array | undefined {
  const m = /^data:image\/([a-z+]+);base64,/i.exec(src)
  if (!m || m[1] === 'svg+xml') return undefined
  const b64 = src.slice(m[0].length, m[0].length + 262_144)
  let bin: string
  try {
    bin = atob(b64.slice(0, b64.length - (b64.length % 4)))
  } catch {
    return undefined
  }
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

/** A picture's size from its data URL header (PNG, JPEG, GIF, WebP); undefined otherwise. */
export function pictureHeaderSize(src: string): { width: number; height: number } | undefined {
  const bytes = headerBytes(src)
  return bytes && headerSize(bytes)
}

/**
 * Whether a data URL's picture can have see-through pixels: an SVG, or a PNG, WebP or GIF whose
 * header says it stores transparency. Its pixels may still all be opaque: only decoding tells.
 */
export function maySeeThrough(src: string): boolean {
  if (/^data:image\/svg\+xml/i.test(src)) return true
  const b = headerBytes(src)
  if (!b) return false
  const name = (i: number) => String.fromCharCode(...b.subarray(i, i + 4))
  if (b[0] === 0x89 && b[1] === 0x50) {
    if (b[25] === 4 || b[25] === 6) return true
    const view = new DataView(b.buffer)
    let i = 8
    for (; i + 8 <= b.length && name(i + 4) !== 'IDAT'; i += 12 + view.getUint32(i))
      if (name(i + 4) === 'tRNS') return true
    // a palette whose transparency would come after the bytes read
    return b[25] === 3 && i + 8 > b.length
  }
  if (name(0) === 'RIFF') {
    if (name(12) === 'VP8X') return (b[20]! & 0x10) !== 0
    return name(12) === 'VP8L' && (b[24]! & 0x10) !== 0
  }
  if (name(0) !== 'GIF8') return false
  // the extensions before the first frame: a graphic control's first flag is transparency
  let i = 13 + (b[10]! & 0x80 ? 3 << ((b[10]! & 7) + 1) : 0)
  while (b[i] === 0x21) {
    if (b[i + 1] === 0xf9 && b[i + 3]! & 1) return true
    i += 2
    while (b[i]) i += b[i]! + 1
    i++
  }
  return false
}

/** A picture's size from its first bytes (PNG, JPEG, GIF, WebP). */
export function headerSize(b: Uint8Array): { width: number; height: number } | undefined {
  const u16 = (i: number) => (b[i]! << 8) | b[i + 1]!
  const u16le = (i: number) => b[i]! | (b[i + 1]! << 8)
  const u32 = (i: number) =>
    ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0
  if (b[0] === 0x89 && b[1] === 0x50) return { width: u32(16), height: u32(20) }
  if (b[0] === 0x47 && b[1] === 0x49) return { width: u16le(6), height: u16le(8) }
  if (b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!)
    if (kind === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff }
    if (kind === 'VP8L') {
      const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)
      return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }
    }
    if (kind === 'VP8X')
      return {
        width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)),
        height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)),
      }
    return undefined
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++
        continue
      }
      const marker = b[i + 1]!
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: u16(i + 7), height: u16(i + 5) }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2
        continue
      }
      i += 2 + u16(i + 2)
    }
  }
  return undefined
}
