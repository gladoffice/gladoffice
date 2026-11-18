// SPDX-License-Identifier: Apache-2.0
// An animation out (docs/spec/image-editor.md, Animation → Formats out): every frame not
// skipped, each the shared layers with that frame alone, with its delay and the loop. APNG
// and animated WebP: the browser encodes each frame, the shared writer
// (@gladoffice/platform/animated-image) puts them together; GIF: the format worker. Loaded
// only when an animation saves as PNG, WebP or GIF.
import { writeAnimatedWebp, writeApng } from '@gladoffice/platform/animated-image'
import { composite } from '../layers/composite'
import type { SaveOptions } from '../formats/save-options'
import type { Layer } from '../pixels'
import { DEFAULT_DELAY, framePictures, framesGroup } from './frames'
import { encodeStill } from './stills'

type AnimationType = 'image/png' | 'image/webp' | 'image/gif'

/** the animation in `layers` (the document's, with ids) as an APNG, animated WebP or GIF */
export async function encodeAnimation(
  layers: readonly Layer[],
  width: number,
  height: number,
  type: AnimationType,
  options: SaveOptions = {},
): Promise<Blob> {
  const plays = framesGroup(layers)?.anim?.loop ?? 0
  // a frame's own delay, unless the save options' Use original timing is off (then their Frame delay)
  const delayFor =
    options.original === false ? () => options.delay ?? DEFAULT_DELAY : (f: Layer) => f.delay ?? options.delay ?? DEFAULT_DELAY
  const frames = framePictures(layers, (list) => composite(list, width, height), delayFor)
  const { runFormat } = await import('../formats/run')
  if (type === 'image/gif') {
    const { bytes } = await runFormat<{ bytes: Uint8Array }>({
      op: 'encode-gif-frames',
      frames,
      width,
      height,
      plays,
      colors: options.colors || 256,
      dither: !!options.dither,
    })
    return new Blob([bytes.slice()], { type })
  }
  if (!frames.length) throw new Error('There are no frames')
  if (type === 'image/png') {
    const pngs = []
    for (const f of frames) pngs.push({ png: await encodeStill(f.pixels, 'image/png'), delay: f.delay })
    return new Blob([writeApng(pngs, plays).slice()], { type })
  }
  const stills = []
  // Lossless: our own VP8L writer in the format worker (Save options); else the canvas's lossy WebP
  for (const f of frames)
    stills.push({
      webp: options.lossless
        ? (await runFormat<{ bytes: Uint8Array }>({ op: 'encode-webp-lossless', pixels: f.pixels })).bytes
        : await encodeStill(f.pixels, 'image/webp', options.quality),
      delay: f.delay,
    })
  return new Blob([writeAnimatedWebp(stills, width, height, plays).slice()], { type })
}
