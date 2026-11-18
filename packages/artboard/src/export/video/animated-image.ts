// SPDX-License-Identifier: Apache-2.0
// APNG and animated WebP (docs/spec/editors.md, Video and animated GIF export): each frame
// is encoded by the browser (a PNG or a still WebP of the canvas) and the frames are put
// together by the shared writer (@gladoffice/platform/animated-image). Identical frames are merged
// into one longer frame, as in a GIF; both loop forever and have no sound. Loaded only
// when one of them is exported.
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
      // whole ms from the start, so that the durations add up to the length
      const ms = (n: number) => Math.round((n * 1000) / fps)
      const delays = runs.map((r) => ms(r.to) - ms(r.from))
      return format === 'apng'
        ? writeApng(runs.map((r, i) => ({ png: r.bytes, delay: delays[i]! })), 0)
        : writeAnimatedWebp(runs.map((r, i) => ({ webp: r.bytes, delay: delays[i]! })), width, height, 0)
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
