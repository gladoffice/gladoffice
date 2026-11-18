// SPDX-License-Identifier: Apache-2.0
// Captions burned into a video export's frames (docs/spec/video.md, 10): the spans of the
// export's clock each caption shows in, and, frame after frame, the caption's picture over
// the scenes and their transitions, never animated. Runs in the worker and on the page;
// it imports nothing, so the worker stays small.
import type { Ctx2D, Picture } from './draw'

/** a caption on the export's clock (ms): it shows from `start` until `end`, picture `cue` */
export interface CaptionSpan {
  start: number
  end: number
  /** the cue's index in the document's captions */
  cue: number
  /** a word-timed cue's words spoken in this span (docs/spec/video.md, 10): its own picture */
  read?: number
}

/** the span holding `t` (spans sorted by start, never overlapping), or undefined */
function spanAt(spans: readonly CaptionSpan[], t: number): CaptionSpan | undefined {
  let lo = 0
  let hi = spans.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const s = spans[mid]!
    if (t < s.start) hi = mid - 1
    else if (t >= s.end) lo = mid + 1
    else return s
  }
  return undefined
}

/**
 * The caption pictures for frames at increasing times: the one showing is kept until
 * another shows, `picture` asks for each once.
 */
export function captionFrames(
  spans: readonly CaptionSpan[],
  picture: (cue: number, read?: number) => Promise<Picture | null>,
) {
  let shown: CaptionSpan | null = null
  let current: Picture | null = null
  const letGo = () => {
    const image = current?.image
    if (image && typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close()
    current = null
    shown = null
  }
  return {
    /** the picture to draw `t` ms into the export, or null */
    async at(t: number): Promise<Picture | null> {
      const span = spanAt(spans, t)
      if (!span) return null
      if (span.cue !== shown?.cue || span.read !== shown.read) {
        letGo()
        current = await (span.read !== undefined ? picture(span.cue, span.read) : picture(span.cue))
        shown = span
      }
      return current
    },
    close: letGo,
  }
}

/** a caption's picture drawn over the frame at its place (output px), as it is */
export function drawCaption(ctx: Ctx2D, picture: Picture): void {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.filter = 'none'
  const { x, y, w, h } = picture.rect
  ctx.drawImage(picture.image, x, y, w, h)
  ctx.restore()
}
