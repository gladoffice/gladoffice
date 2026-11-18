// SPDX-License-Identifier: Apache-2.0
// An animation out (docs/spec/image-editor.md, Animation → Formats out): every frame not
// skipped, each the shared layers with that frame alone, with its delay and the loop. APNG
// and animated WebP: the browser encodes each frame, the shared writer
// (@gladoffice/platform/animated-image) puts them together; GIF: the format worker. Loaded
// only when an animation saves as PNG, WebP or GIF.
import { writeAnimatedWebp, writeApng } from '@gladoffice/platform/animated-image'
import { composite } from '../layers/composite'
import type { Layer } from '../pixels'
import { framePictures, framesGroup } from './frames'
import { encodeStill } from './stills'

export type AnimationType = 'image/png' | 'image/webp' | 'image/gif'

/** the animation in `layers` (the document's, with ids) as an APNG, animated WebP or GIF */
export async function encodeAnimation(
  layers: readonly Layer[],
  width: number,
  height: number,
  type: AnimationType,
  quality?: number,
): Promise<Blob> {
  const plays = framesGroup(layers)?.anim?.loop ?? 0
  const frames = framePictures(layers, (list) => composite(list, width, height))
  if (type === 'image/gif') {
    const { runFormat } = await import('../formats/run')
    const { bytes } = await runFormat<{ bytes: Uint8Array }>({ op: 'encode-gif-frames', frames, width, height, plays })
    return new Blob([bytes.slice()], { type })
  }
  if (!frames.length) throw new Error('There are no frames')
  if (type === 'image/png') {
    const pngs = []
    for (const f of frames) pngs.push({ png: await encodeStill(f.pixels, 'image/png'), delay: f.delay })
    return new Blob([writeApng(pngs, plays).slice()], { type })
  }
  const stills = []
  for (const f of frames) stills.push({ webp: await encodeStill(f.pixels, 'image/webp', quality), delay: f.delay })
  return new Blob([writeAnimatedWebp(stills, width, height, plays).slice()], { type })
}
