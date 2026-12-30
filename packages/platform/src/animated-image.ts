// SPDX-License-Identifier: Apache-2.0
// APNG and animated WebP, chunk by chunk (docs/spec/image-editor.md, Animation → Formats
// out; docs/spec/editors.md, Video and animated GIF export): the browser encodes each
// frame (a PNG or a still WebP of a canvas) and these put the frames together, with no
// encoder of our own. Shared by the artboard's video export and the image editor; each
// loads it only when it writes one.

const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

/** CRC-32 (ISO 3309), as PNG chunks carry it */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]!) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const be16 = (n: number) => [(n >>> 8) & 255, n & 255]
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255]
const le32 = (n: number) => [...le24(n), (n >>> 24) & 255]
const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))
const readBe32 = (b: Uint8Array, at: number) =>
  ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0
const readLe32 = (b: Uint8Array, at: number) =>
  (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0

export function concat(parts: (Uint8Array | number[])[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// ── APNG

/** a PNG chunk: length, type, data and the CRC of type and data */
export function pngChunk(type: string, data: Uint8Array | number[]): Uint8Array {
  const body = concat([[...type].map((c) => c.charCodeAt(0)), data])
  return concat([be32(body.length - 4), body, be32(crc32(body))])
}

/** a PNG's header data and its image data (its IDAT chunks' data, in order) */
function readPng(png: Uint8Array): { ihdr: Uint8Array; idat: Uint8Array[] } {
  let ihdr: Uint8Array | null = null
  const idat: Uint8Array[] = []
  for (let at = 8; at + 8 <= png.length;) {
    const n = readBe32(png, at)
    const type = ascii(png, at + 4)
    const data = png.subarray(at + 8, at + 8 + n)
    if (type === 'IHDR') ihdr = data
    else if (type === 'IDAT') idat.push(data)
    at += 12 + n
  }
  if (!ihdr || !idat.length) throw new Error('The browser wrote a PNG without an image')
  return { ihdr, idat }
}

/**
 * An APNG of `frames` (PNGs of the same size and kind), each shown for its `delay` in ms
 * (its `fcTL` delay is ms/1000), played `plays` times (0: forever). Each frame is whole and
 * replaces the one before.
 */
export function writeApng(
  frames: readonly { png: Uint8Array; delay: number }[],
  plays: number,
): Uint8Array {
  if (!frames.length) throw new Error('There are no frames')
  const pngs = frames.map((f) => readPng(f.png))
  const ihdr = pngs[0]!.ihdr
  const header = ihdr.join()
  if (pngs.some((p) => p.ihdr.join() !== header))
    throw new Error('The frames were encoded differently')
  const width = readBe32(ihdr, 0)
  const height = readBe32(ihdr, 4)
  // the file's size first: frames are written once, into one buffer (an export of many large
  // frames would otherwise hold several copies of them at once)
  let size = 8 + 25 + 20 + 12
  pngs.forEach((p, i) => {
    size += 38
    for (const data of p.idat) size += (i === 0 ? 12 : 16) + data.length
  })
  const out = new ChunkWriter(size)
  out.put([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  out.png('IHDR', ihdr)
  out.png('acTL', [...be32(frames.length), ...be32(plays)])
  let seq = 0
  frames.forEach((frame, i) => {
    const ms = Math.max(0, Math.round(frame.delay))
    // past 65,535 ms a delay is counted in hundredths of a second
    const [num, den] = ms > 65535 ? [Math.min(65535, Math.round(ms / 10)), 100] : [ms, 1000]
    out.png('fcTL', [
      ...be32(seq++),
      ...be32(width),
      ...be32(height),
      ...be32(0),
      ...be32(0),
      ...be16(num),
      ...be16(den),
      0,
      0,
    ])
    for (const data of pngs[i]!.idat)
      if (i === 0) out.png('IDAT', data)
      else out.png('fdAT', be32(seq++), data)
  })
  out.png('IEND')
  return out.done()
}

/** chunks written one after another into a buffer of the file's size */
class ChunkWriter {
  private readonly bytes: Uint8Array
  private at = 0
  constructor(size: number) {
    this.bytes = new Uint8Array(size)
  }
  /** the file, once every byte of it is written */
  done(): Uint8Array {
    if (this.at !== this.bytes.length) throw new Error('The file was sized wrongly')
    return this.bytes
  }
  put(part: Uint8Array | number[]): void {
    this.bytes.set(part, this.at)
    this.at += part.length
  }
  /** a PNG chunk: length, type, data and the CRC of type and data */
  png(type: string, ...data: (Uint8Array | number[])[]): void {
    this.put(be32(data.reduce((n, p) => n + p.length, 0)))
    const from = this.at
    this.put(latin1(type))
    for (const part of data) this.put(part)
    this.put(be32(crc32(this.bytes.subarray(from, this.at))))
  }
  /** a RIFF chunk of `size` bytes of data, padded to an even length */
  riff(type: string, size: number, ...data: (Uint8Array | number[])[]): void {
    this.put(latin1(type))
    this.put(le32(size))
    for (const part of data) this.put(part)
    if (size % 2) this.put([0])
  }
}

const latin1 = (text: string) => [...text].map((c) => c.charCodeAt(0))

// ── animated WebP

/** a RIFF chunk: type, little-endian size, data and a pad byte to an even length */
export function riffChunk(type: string, data: Uint8Array | number[]): Uint8Array {
  return concat([
    [...type].map((c) => c.charCodeAt(0)),
    le32(data.length),
    data,
    data.length % 2 ? [0] : [],
  ])
}

/** a RIFF WebP file around `chunks` */
export const riffWebp = (chunks: (Uint8Array | number[])[]): Uint8Array => {
  const body = concat([[...'WEBP'].map((c) => c.charCodeAt(0)), ...chunks])
  return concat([[...'RIFF'].map((c) => c.charCodeAt(0)), le32(body.length), body])
}

/** a still WebP's image chunks (ALPH, VP8, VP8L) as they stand, and whether it has alpha */
function readWebp(webp: Uint8Array): { chunks: Uint8Array[]; alpha: boolean } {
  if (ascii(webp, 0) !== 'RIFF' || ascii(webp, 8) !== 'WEBP')
    throw new Error('The browser did not write a WebP')
  const kept: Uint8Array[] = []
  let alpha = false
  for (let at = 12; at + 8 <= webp.length;) {
    const type = ascii(webp, at)
    const n = readLe32(webp, at + 4)
    const end = at + 8 + n + (n % 2)
    if (type === 'ALPH' || type === 'VP8 ' || type === 'VP8L') kept.push(webp.subarray(at, end))
    if (type === 'ALPH' || type === 'VP8L') alpha = true
    at = end
  }
  if (!kept.length) throw new Error('The browser wrote a WebP without an image')
  return { chunks: kept, alpha }
}

/**
 * An animated WebP of `frames` (still WebPs of `width` × `height`), each shown for its
 * `delay` in ms, played `plays` times (0: forever; the `ANIM` loop count). Each frame is
 * whole and replaces the one before (no blending, nothing disposed).
 */
export function writeAnimatedWebp(
  frames: readonly { webp: Uint8Array; delay: number }[],
  width: number,
  height: number,
  plays: number,
): Uint8Array {
  if (!frames.length) throw new Error('There are no frames')
  const stills = frames.map((f) => readWebp(f.webp))
  // each frame's chunks are whole chunks, so of even length, as the 16 bytes before them
  const sizes = stills.map((s) => 16 + s.chunks.reduce((n, c) => n + c.length, 0))
  const body = 4 + 18 + 14 + sizes.reduce((n, s) => n + 8 + s, 0)
  // written once into one buffer, as the APNG (writeApng)
  const out = new ChunkWriter(8 + body)
  out.riff('RIFF', body, latin1('WEBP'))
  const flags = 0x02 | (stills.some((s) => s.alpha) ? 0x10 : 0)
  out.riff('VP8X', 10, [flags, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)])
  const loops = Math.max(0, Math.min(65535, plays))
  // background colour (transparent) and loop count
  out.riff('ANIM', 6, [0, 0, 0, 0, loops & 255, loops >> 8])
  frames.forEach((frame, i) => {
    const delay = Math.max(0, Math.min(0xffffff, Math.round(frame.delay)))
    out.riff(
      'ANMF',
      sizes[i]!,
      [...le24(0), ...le24(0), ...le24(width - 1), ...le24(height - 1), ...le24(delay), 0x02],
      ...stills[i]!.chunks,
    )
  })
  return out.done()
}
