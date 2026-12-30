// SPDX-License-Identifier: Apache-2.0
// Select subject (docs/spec/image-editor.md, More selection tools): the Remove background
// model (the shared cut-out's worker, loaded on first use as Remove background loads it)
// finds the subject in the visible picture, and its mask becomes the selection. The picture
// does not change. Like Remove background's dialog, the model sees at most 2048 px on the
// longer side; the mask is scaled back up to the picture. The notice names the step (the
// model's download share while it loads); its Cancel and Escape stop the cut-out's worker.
// Blur Background finds its subject the same way (`subjectMask`).
import '../../late/words'
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { untilAborted, wholePercents } from '@gladoffice/platform/worker-task'
import { scaleMask } from '../../mask-scale'
import { fitInto } from '../../fit-into'
import type { Pixels } from '../../pixels'
import type { ToolContext } from '../context'

/** the longest side the model is given, as Remove background's dialog does */
const MAX_SIDE = 2048

/**
 * The cut-out model's 0–255 mask of `picture`, at its size. The notice shows the model's
 * download share while it loads, then the search; aborting `signal` stops the model.
 */
export async function subjectMask(
  ctx: ToolContext,
  picture: Pixels,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const { width, height } = picture
  const k = Math.min(1, MAX_SIDE / Math.max(width, height))
  const small =
    k < 1
      ? fitInto(picture, Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)))
      : picture
  const { findSubject } = await untilAborted(import('@gladoffice/cutout/subject'), signal)
  const loading = wholePercents((share) =>
    ctx.notice(
      share < 1
        ? ctx.t('selectSubjectLoading', { percent: ctx.percent(share) })
        : ctx.t('selectSubjectBusy'),
    ),
  )
  const found = await findSubject(
    small,
    (loaded, total) => loading(total ? loaded / total : 1),
    signal,
  )
  signal.throwIfAborted()
  return scaleMask(found, small.width, small.height, width, height)
}

/**
 * The notice after a failed search: none once cancelled; for a failed download Smart Upscale's
 * words, which say to try again (choosing the command again retries); else "not found"
 */
export async function subjectFailedNotice(ctx: ToolContext, error: unknown): Promise<string> {
  if (isPlatformCancellation(error)) return ''
  const download = await import('@gladoffice/cutout/subject')
    .then((cutout) => cutout.downloadFailedText(error, ctx.lang ?? 'en'))
    .catch(() => null)
  return download ?? ctx.t('selectSubjectFailed')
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
    const mask = await subjectMask(ctx, ctx.snapshot(), signal)
    // the picture's size changed meanwhile (an undone crop): the mask no longer fits
    if (doc.width !== width || doc.height !== height) return ctx.notice('')
    ctx.select(mask, 'replace', 'selectSubject')
    ctx.notice('')
  } catch (error) {
    ctx.notice(await subjectFailedNotice(ctx, error))
  } finally {
    ctx.release('select-subject')
  }
}
