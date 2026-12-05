// SPDX-License-Identifier: Apache-2.0
// Select subject (docs/spec/image-editor.md, More selection tools): the Remove background
// model (the shared cut-out's worker, loaded on first use as Remove background loads it)
// finds the subject in the visible picture, and its mask becomes the selection. The picture
// does not change. Like Remove background's dialog, the model sees at most 2048 px on the
// longer side; the mask is scaled back up to the picture. The notice names the step (the
// model's download share while it loads); its Cancel and Escape stop the cut-out's worker.
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { untilAborted, wholePercents } from '@gladoffice/platform/worker-task'
import { fitInto, type Pixels } from '../../pixels'
import type { ToolContext } from '../context'

/** the longest side the model is given, as Remove background's dialog does */
const MAX_SIDE = 2048

/** a `width` × `height` mask scaled (bilinear) to `toWidth` × `toHeight` */
function scaleMask(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  toWidth: number,
  toHeight: number,
) {
  if (width === toWidth && height === toHeight) return Uint8Array.from(mask)
  const out = new Uint8Array(toWidth * toHeight)
  const kx = width / toWidth
  const ky = height / toHeight
  for (let y = 0; y < toHeight; y++) {
    const sy = Math.min(height - 1, Math.max(0, (y + 0.5) * ky - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(height - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < toWidth; x++) {
      const sx = Math.min(width - 1, Math.max(0, (x + 0.5) * kx - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(width - 1, x0 + 1)
      const fx = sx - x0
      const top = mask[y0 * width + x0]! * (1 - fx) + mask[y0 * width + x1]! * fx
      const bottom = mask[y1 * width + x0]! * (1 - fx) + mask[y1 * width + x1]! * fx
      out[y * toWidth + x] = Math.round(top * (1 - fy) + bottom * fy)
    }
  }
  return out
}

export async function selectSubject(ctx: ToolContext): Promise<void> {
  if (ctx.busy) return
  const { doc } = ctx
  const { width, height } = doc
  ctx.hold('select-subject')
  ctx.notice(ctx.t('selectSubjectBusy'))
  // the selection and the history stay as they were once cancelled
  const signal = ctx.cancellable()
  try {
    await nextPaint()
    signal.throwIfAborted()
    const k = Math.min(1, MAX_SIDE / Math.max(width, height))
    const picture: Pixels =
      k < 1
        ? fitInto(
            ctx.snapshot(),
            Math.max(1, Math.round(width * k)),
            Math.max(1, Math.round(height * k)),
          )
        : ctx.snapshot()
    const { findSubject } = await untilAborted(import('@gladoffice/cutout/subject'), signal)
    // the model's download share while it loads, then the search again
    const loading = wholePercents((share) =>
      ctx.notice(
        share < 1
          ? ctx.t('selectSubjectLoading', { percent: ctx.percent(share) })
          : ctx.t('selectSubjectBusy'),
      ),
    )
    const found = await findSubject(
      picture,
      (loaded, total) => loading(total ? loaded / total : 1),
      signal,
    )
    signal.throwIfAborted()
    // the picture's size changed meanwhile (an undone crop): the mask no longer fits
    if (doc.width !== width || doc.height !== height) return ctx.notice('')
    ctx.select(
      scaleMask(found, picture.width, picture.height, width, height),
      'replace',
      'selectSubject',
    )
    ctx.notice('')
  } catch (error) {
    ctx.notice(isPlatformCancellation(error) ? '' : ctx.t('selectSubjectFailed'))
  } finally {
    ctx.release('select-subject')
  }
}
