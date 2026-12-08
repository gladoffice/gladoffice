// SPDX-License-Identifier: Apache-2.0
// Animated raster pictures in the video export (docs/spec/editors/design-styles.md,
// Pixel-art pictures): an APNG, GIF or animated WebP plays as an artwork clip (layers.ts,
// `openArtwork`), its frames read by the image editor's decoder through the `imageEditor`
// capability (architecture.md, Artboard capabilities), loaded only for such a picture.
import type { CanvasElement, Page } from '../../types'
import { imageEditor, type PictureFrames } from '../../host/capabilities'

/** a source that may hold an animation; a JPEG or an SVG never goes to the decoder */
const MAYBE_ANIMATED = /^data:image\/(?:a?png|gif|webp)[;,]|^blob:|\.(?:a?png|gif|webp)(?:[?#]|$)/i

/** the decoded frames one picture may hold (RGBA bytes), as run.ts keeps of artwork frames */
const MAX_FRAME_BYTES = 256 * 1024 * 1024

/**
 * The page's shown pictures that are animations, by element id. A picture the decoder
 * cannot read, a host without the image editor (the CLI's page), a see-through or bordered
 * picture (its clip frame carries neither) and one whose frames outgrow MAX_FRAME_BYTES stay
 * still.
 */
export async function animatedPictures(page: Page): Promise<Map<string, PictureFrames>> {
  const out = new Map<string, PictureFrames>()
  const pictures: { id: string; src: string }[] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els)
      if (el.hidden) continue
      else if (el.type === 'group') walk(el.children)
      else if (
        el.type === 'image' &&
        el.src &&
        MAYBE_ANIMATED.test(el.src) &&
        el.opacity >= 1 &&
        !(el.borderWidth && el.borderColor)
      )
        pictures.push({ id: el.id, src: el.src })
  }
  walk(page.elements)
  if (!pictures.length) return out
  const editor = await imageEditor().catch(() => null)
  if (!editor) return out
  for (const { id, src } of pictures) {
    const frames = await editor.pictureFrames(src).catch(() => null)
    const bytes = frames?.frames.reduce((sum, f) => sum + f.pixels.data.length, 0) ?? 0
    if (frames?.frames.length && bytes <= MAX_FRAME_BYTES) out.set(id, frames)
  }
  return out
}

/**
 * An animation's clock: one pass `duration` ms long played `plays` times (0: forever), the
 * frame shown at a moment, the last held once the plays are over.
 */
export function pictureClock({ plays, frames }: PictureFrames) {
  const cycle = frames.reduce((sum, f) => sum + f.delay, 0)
  return {
    duration: cycle * (plays || 1),
    loop: !plays,
    frameAt(ms: number): number {
      if (plays && ms >= cycle * plays) return frames.length - 1
      let t = ms % cycle
      for (const [i, f] of frames.entries()) {
        if (t < f.delay) return i
        t -= f.delay
      }
      return frames.length - 1
    },
  }
}
