// SPDX-License-Identifier: Apache-2.0
// Filter › Blur Background… (docs/spec/image-editor.md, Blur Background and Remove Scratches &
// Dust): the cut-out model finds the subject on the active layer, as Select subject does
// (its notice, download share, Cancel and Escape), then the filter's dialog opens for that
// mask. Cancelled or without a subject, nothing changes and no dialog opens.
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { FilterDef, FilterValues } from '../filters/def'
import { applyFilter, hasPixels, openFilter } from '../filters/filter'
import type { CommandSurface, ToolContext } from '../tools/context'
import { subjectMask } from '../tools/select2/subject'
import { blurBackgroundFilter } from '../filters/blur-background'
import { hasSubject } from './blur-background'

/** the mask of the subject on `surface`'s layer, or null (cancelled, failed, none found) */
async function findSubject(ctx: ToolContext, surface: CommandSurface): Promise<Uint8Array | null> {
  const layer = surface.target()
  if (!layer || !hasPixels(ctx, layer)) return null
  ctx.hold('blur-background')
  ctx.notice(ctx.t('selectSubjectBusy'))
  const signal = ctx.cancellable()
  try {
    await nextPaint()
    signal.throwIfAborted()
    const mask = await subjectMask(ctx, layer.pixels, signal)
    ctx.notice(hasSubject(mask) ? '' : ctx.t('selectSubjectFailed'))
    return hasSubject(mask) ? mask : null
  } catch (error) {
    ctx.notice(isPlatformCancellation(error) ? '' : ctx.t('selectSubjectFailed'))
    return null
  } finally {
    ctx.release('blur-background')
  }
}

/** the filter for the subject found on `surface`'s layer, or null */
async function forSubject(ctx: ToolContext, surface: CommandSurface): Promise<FilterDef | null> {
  const mask = await findSubject(ctx, surface)
  const layer = surface.target()
  if (!mask || !layer) return null
  const { width, height } = layer.pixels
  return { ...blurBackgroundFilter({ width, height, data: mask }), repeat }
}

/** Repeat Filter: the subject of the layer it acts on now, then the dialog's values */
async function repeat(ctx: ToolContext, values: FilterValues): Promise<void> {
  const def = await forSubject(ctx, ctx.doc.captureSurface())
  if (def) await applyFilter(ctx, def, values)
}

export async function blurBackground(
  ctx: ToolContext,
  surface = ctx.doc.captureSurface(),
): Promise<void> {
  const def = await forSubject(ctx, surface)
  if (def) openFilter(ctx, def, surface)
}
