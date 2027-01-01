// SPDX-License-Identifier: Apache-2.0
// Filter › Replace Sky… (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the sky is
// found once, in the filter worker; then the dialog's choices run as any filter's, with that mask.
import '../late/words'
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { FilterDef } from '../filters/def'
import { applyFilter, filterSession, hasPixels, loadFilter } from '../filters/filter'
import { skyFound } from '../filters/replace-sky'
import { filtered } from '../filters/run'
import { lateText } from '../late/strings.svelte'
import type { Pixels } from '../pixels'
import type { CommandSurface, ToolContext } from '../tools/context'
import ReplaceSky from './ReplaceSky.svelte'

/** the filter for the sky found on `surface`'s layer, or null (cancelled, none found) */
async function forSky(
  ctx: ToolContext,
  surface: CommandSurface,
  picture?: Pixels,
): Promise<FilterDef | null> {
  const layer = surface.target()
  if (!layer || !hasPixels(ctx, layer)) return null
  let notice = ''
  // a layer's mask as the target is no picture
  if (layer !== surface.stackLayer) return (ctx.notice(ctx.t('noPixels')), null)
  ctx.hold('replace-sky')
  ctx.notice(lateText(ctx.lang ?? 'en', 'applyingFilter', { percent: ctx.percent(0) }))
  const signal = ctx.cancellable()
  try {
    await nextPaint()
    const def = await loadFilter('replace-sky')
    const data = skyFound(await filtered(def, {}, layer.pixels, signal))
    if (!data) {
      notice = ctx.t('skyNotFound')
      return null
    }
    if (picture) data.picture = picture
    return {
      ...def,
      data,
      // Repeat Filter: the sky of the layer it acts on now
      repeat: async (c, values) => {
        const next = await forSky(c, c.doc.captureSurface(), data.picture)
        if (next) await applyFilter(c, next, values)
      },
    }
  } catch (error) {
    if (!isPlatformCancellation(error)) throw error
    return null
  } finally {
    ctx.notice(notice)
    ctx.release('replace-sky')
  }
}

export async function replaceSky(
  ctx: ToolContext,
  surface = ctx.doc.captureSurface(),
): Promise<void> {
  const def = await forSky(ctx, surface)
  if (def) ctx.dialog(ReplaceSky, { def, session: filterSession(ctx, def, surface) })
}
