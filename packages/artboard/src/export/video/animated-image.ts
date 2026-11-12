// SPDX-License-Identifier: Apache-2.0
// APNG and animated WebP (docs/spec/editors.md, Video and animated GIF export): each frame
// is encoded by the browser (a PNG or a still WebP of the canvas) and the frames are put
// together here, chunk by chunk, with no encoder of our own. Identical frames are merged
// into one longer frame, as in a GIF; both loop forever and have no sound. Loaded only
// when one of them is exported.
import type { EncoderChoice, FrameSink } from './encoder'

export type AnimatedImage = 'apng' | 'webp'

/** what writes an export: a video encoder or GIF (encoder.ts), or an animated image here */
export type ExportChoice = EncoderChoice | { kind: 'image'; format: AnimatedImage }

const MIME: Record<AnimatedImage, string> = { apng: 'image/png', webp: 'image/webp' }

// ── bytes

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

function concat(parts: (Uint8Array | number[])[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** one frame's encoded bytes and the frame numbers it covers, `from` to before `to` */
interface Run {
  bytes: Uint8Array
  from: number
  to: number
}

// ── APNG

/** a PNG chunk: length, type, data and the CRC of type and data */
function pngChunk(type: string, data: Uint8Array | number[]): Uint8Array {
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

/** an APNG of `runs` (PNGs of the same size and kind) at `fps`, looping forever */
function writeApng(runs: Run[], fps: number): Uint8Array {
  const pngs = runs.map((r) => readPng(r.bytes))
  const ihdr = pngs[0]!.ihdr
  const header = ihdr.join()
  if (pngs.some((p) => p.ihdr.join() !== header))
    throw new Error('The frames were encoded differently')
  const width = readBe32(ihdr, 0)
  const height = readBe32(ihdr, 4)
  const parts: Uint8Array[] = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('acTL', [...be32(runs.length), ...be32(0)]),
  ]
  let seq = 0
  runs.forEach((run, i) => {
    // the whole frame, its delay in frames over the frame rate; it replaces the one before
    parts.push(
      pngChunk('fcTL', [
        ...be32(seq++),
        ...be32(width),
        ...be32(height),
        ...be32(0),
        ...be32(0),
        ...be16(run.to - run.from),
        ...be16(fps),
        0,
        0,
      ]),
    )
    for (const data of pngs[i]!.idat)
      parts.push(i === 0 ? pngChunk('IDAT', data) : pngChunk('fdAT', concat([be32(seq++), data])))
  })
  parts.push(pngChunk('IEND', []))
  return concat(parts)
}

// ── animated WebP

/** a RIFF chunk: type, little-endian size, data and a pad byte to an even length */
function riffChunk(type: string, data: Uint8Array | number[]): Uint8Array {
  return concat([
    [...type].map((c) => c.charCodeAt(0)),
    le32(data.length),
    data,
    data.length % 2 ? [0] : [],
  ])
}

/** a still WebP's image chunks (ALPH, VP8, VP8L) as they stand, and whether it has alpha */
function readWebp(webp: Uint8Array): { chunks: Uint8Array; alpha: boolean } {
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
  return { chunks: concat(kept), alpha }
}

/** an animated WebP of `runs` (still WebPs of `width` × `height`) at `fps`, looping forever */
function writeWebp(runs: Run[], width: number, height: number, fps: number): Uint8Array {
  const stills = runs.map((r) => readWebp(r.bytes))
  // whole ms from the start, so that the durations add up to the length
  const ms = (n: number) => Math.round((n * 1000) / fps)
  const frames = runs.map((run, i) =>
    riffChunk(
      'ANMF',
      concat([
        le24(0),
        le24(0),
        le24(width - 1),
        le24(height - 1),
        le24(ms(run.to) - ms(run.from)),
        // no blending: each frame replaces the one before; nothing disposed
        [0x02],
        stills[i]!.chunks,
      ]),
    ),
  )
  const flags = 0x02 | (stills.some((s) => s.alpha) ? 0x10 : 0)
  const body = concat([
    [...'WEBP'].map((c) => c.charCodeAt(0)),
    riffChunk('VP8X', [flags, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]),
    // background colour (transparent) and loop count (0: forever)
    riffChunk('ANIM', [0, 0, 0, 0, 0, 0]),
    ...frames,
  ])
  return concat([[...'RIFF'].map((c) => c.charCodeAt(0)), le32(body.length), body])
}

// ── the writer and the sink

const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * An animated image from the browser's encoding of each frame at `fps` (PNGs for an APNG,
 * still WebPs for a WebP): a frame equal to the one before lengthens it.
 */
export function animatedImageWriter(
  format: AnimatedImage,
  width: number,
  height: number,
  fps: number,
) {
  const runs: Run[] = []
  let n = 0
  return {
    add(bytes: Uint8Array) {
      const last = runs.at(-1)
      if (last && sameBytes(last.bytes, bytes)) last.to = n + 1
      else runs.push({ bytes, from: n, to: n + 1 })
      n++
    },
    finish(): Uint8Array {
      if (!runs.length) throw new Error('There are no frames')
      return format === 'apng' ? writeApng(runs, fps) : writeWebp(runs, width, height, fps)
    },
  }
}

/** the canvas encoded as `type` (a page canvas or an OffscreenCanvas) */
async function encoded(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  type: string,
): Promise<Uint8Array> {
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type, quality: 0.9 })
      : await new Promise<Blob | null>((done) =>
          (canvas as HTMLCanvasElement).toBlob(done, type, 0.9),
        )
  // a browser that cannot write the type writes a PNG instead
  if (!blob || blob.type !== type) throw new Error(`This browser cannot write ${type}`)
  return new Uint8Array(await blob.arrayBuffer())
}

/** an APNG or animated WebP from the frames on `canvas` */
export function animatedImageSink(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  format: AnimatedImage,
  fps: number,
): FrameSink {
  const writer = animatedImageWriter(format, canvas.width, canvas.height, fps)
  return {
    add: async () => writer.add(await encoded(canvas, MIME[format])),
    finish: async () => ({
      blob: new Blob([writer.finish().slice()], {
        type: format === 'apng' ? 'image/apng' : 'image/webp',
      }),
      ext: format === 'apng' ? 'png' : 'webp',
    }),
    cancel: async () => undefined,
  }
}
