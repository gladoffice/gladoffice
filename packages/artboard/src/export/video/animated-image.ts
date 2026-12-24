// SPDX-License-Identifier: Apache-2.0
// APNG and animated WebP (docs/spec/editors.md, Video and animated GIF export): each frame
// is encoded by the browser (a PNG or a still WebP of the canvas) and the frames are put
// together by the shared writer (@gladoffice/platform/animated-image). Identical frames are merged
// into one longer frame, as in a GIF; both have no sound and loop forever unless asked to
// play once (the SVG editor follows the drawing's Loop, docs/spec/svg-editor.md, Export).
// Loaded only when one of them is exported.
import { writeAnimatedWebp, writeApng } from '@gladoffice/platform/animated-image'
import type { EncoderChoice, FrameSink } from './encoder'

export type AnimatedImage = 'apng' | 'webp'

/** what writes an export: a video encoder or GIF (encoder.ts), or an animated image here */
export type ExportChoice = EncoderChoice | { kind: 'image'; format: AnimatedImage }

const MIME: Record<AnimatedImage, string> = { apng: 'image/png', webp: 'image/webp' }

/** one frame's encoded bytes and the frame numbers it covers, `from` to before `to` */
interface Run {
  bytes: Uint8Array
  from: number
  to: number
}

// ── the writer and the sink

const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * The encoded frames an animated image may hold: unlike a video or GIF encoder, the writer
 * keeps every distinct frame until the file is written, and writing needs as much again
 * (docs/spec/svg-editor.md, APNG and animated WebP).
 */
export const MAX_FRAME_BYTES = 512 * 1024 * 1024

/** the frames went past MAX_FRAME_BYTES: the export stops instead of running out of memory */
export class AnimatedImageTooLargeError extends Error {
  constructor() {
    super('The animation is too large for an animated picture')
    this.name = 'AnimatedImageTooLargeError'
  }
}

/** The shortest frame written, in ms (see finish). */
const MIN_DELAY_MS = 20

/**
 * An animated image from the browser's encoding of each frame at `fps` (PNGs for an APNG,
 * still WebPs for a WebP): a frame equal to the one before lengthens it.
 */
export function animatedImageWriter(
  format: AnimatedImage,
  width: number,
  height: number,
  fps: number,
  loop = true,
  maxBytes = MAX_FRAME_BYTES,
) {
  const plays = loop ? 0 : 1
  const runs: Run[] = []
  let n = 0
  let kept = 0
  return {
    add(bytes: Uint8Array) {
      const last = runs.at(-1)
      if (last && sameBytes(last.bytes, bytes)) last.to = n + 1
      else {
        kept += bytes.length
        if (kept > maxBytes) throw new AnimatedImageTooLargeError()
        runs.push({ bytes, from: n, to: n + 1 })
      }
      n++
    },
    finish(): Uint8Array {
      if (!runs.length) throw new Error('There are no frames')
      // whole ms from the start, so that the durations add up to the length
      const ms = (n: number) => Math.round((n * 1000) / fps)
      // browsers play a frame of 10 ms or less for 100 ms, so a run shorter than
      // MIN_DELAY_MS holds on through the next ones (above 50 fps some frames are dropped)
      const held: Run[] = []
      for (const run of runs) {
        const last = held.at(-1)
        if (last && ms(last.to) - ms(last.from) < MIN_DELAY_MS) last.to = run.to
        else held.push({ ...run })
      }
      const tail = held.at(-1)!
      if (held.length > 1 && ms(tail.to) - ms(tail.from) < MIN_DELAY_MS)
        held.at(-2)!.to = held.pop()!.to
      const delays = held.map((r) => ms(r.to) - ms(r.from))
      return format === 'apng'
        ? writeApng(
            held.map((r, i) => ({ png: r.bytes, delay: delays[i]! })),
            plays,
          )
        : writeAnimatedWebp(
            held.map((r, i) => ({ webp: r.bytes, delay: delays[i]! })),
            width,
            height,
            plays,
          )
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

/** the file's type and extension: an APNG is a .png to every viewer */
export const animatedImageFile = (format: AnimatedImage) =>
  format === 'apng'
    ? { mimeType: 'image/apng', ext: 'png' }
    : { mimeType: 'image/webp', ext: 'webp' }

/** the frames on `canvas` as an APNG's or animated WebP's bytes, written once (no Blob) */
export function animatedImageFrames(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  format: AnimatedImage,
  fps: number,
  loop = true,
) {
  const writer = animatedImageWriter(format, canvas.width, canvas.height, fps, loop)
  return {
    add: async () => writer.add(await encoded(canvas, MIME[format])),
    finish: () => writer.finish(),
  }
}

/** an APNG or animated WebP from the frames on `canvas` */
export function animatedImageSink(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  format: AnimatedImage,
  fps: number,
  loop = true,
): FrameSink {
  const frames = animatedImageFrames(canvas, format, fps, loop)
  const { mimeType, ext } = animatedImageFile(format)
  return {
    add: frames.add,
    finish: async () => ({
      blob: new Blob([frames.finish() as BlobPart], { type: mimeType }),
      ext,
    }),
    cancel: async () => undefined,
  }
}
