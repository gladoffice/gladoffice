// SPDX-License-Identifier: Apache-2.0
// APNG and animated WebP in (docs/spec/image-editor.md, Animation → Formats in): the
// browser's ImageDecoder (WebCodecs) where it has one for the type, which gives each composed
// frame, its duration and the repetition count; else our own container readers
// (apng.ts, webp-anim.ts). Loaded only when codec.ts sees an animated PNG or WebP.
import type { LayerData } from '../codec'
import type { Pixels } from '../pixels'
import { asFramesGroup, clampDelay } from './frames'

export type AnimatedType = 'image/png' | 'image/webp'

/** the part of WebCodecs' ImageDecoder used here (not in every TypeScript DOM library) */
interface ImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number; repetitionCount: number } | null }
  decode(options: { frameIndex: number }): Promise<{ image: CanvasImageSource & { duration: number | null; displayWidth: number; displayHeight: number; close(): void } }>
  close(): void
}
interface ImageDecoderClass {
  new (init: { data: Uint8Array; type: string }): ImageDecoderLike
  isTypeSupported(type: string): Promise<boolean>
}

/** the browser's ImageDecoder frames, or null where it has none for the type */
async function withImageDecoder(bytes: Uint8Array, type: AnimatedType) {
  const Decoder = (globalThis as { ImageDecoder?: ImageDecoderClass }).ImageDecoder
  if (!Decoder || !(await Decoder.isTypeSupported(type).catch(() => false))) return null
  const decoder = new Decoder({ data: bytes, type })
  try {
    await decoder.tracks.ready
    const track = decoder.tracks.selectedTrack
    if (!track) return null
    const frames: { pixels: Pixels; delay: number }[] = []
    let width = 0
    let height = 0
    for (let i = 0; i < track.frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      try {
        width = image.displayWidth
        height = image.displayHeight
        const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(image, 0, 0)
        // µs to ms
        frames.push({ pixels: { width, height, data: ctx.getImageData(0, 0, width, height).data }, delay: (image.duration ?? 0) / 1000 })
      } finally {
        image.close()
      }
    }
    const r = track.repetitionCount
    return { width, height, plays: r === Infinity ? 0 : r + 1, frames }
  } finally {
    decoder.close()
  }
}

/** an animated PNG or WebP as a Frames group of whole frames */
export async function animatedLayers(
  bytes: Uint8Array,
  type: AnimatedType,
): Promise<{ width: number; height: number; layers: LayerData[] } | null> {
  const read =
    (await withImageDecoder(bytes, type)) ??
    (type === 'image/png' ? await (await import('./apng')).apngFrames(bytes) : await (await import('./webp-anim')).webpFrames(bytes))
  if (read.frames.length < 2) return null
  const frames = read.frames.map((f, n) => ({ name: `${n + 1}`, visible: true, opacity: 1, pixels: f.pixels, delay: clampDelay(f.delay) }))
  return { width: read.width, height: read.height, layers: asFramesGroup(frames, Math.min(100, read.plays)) }
}
