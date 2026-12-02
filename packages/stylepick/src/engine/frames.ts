// SPDX-License-Identifier: Apache-2.0
/** Picture frames and photo treatment (docs/spec/stylepick.md 5.8.4, Frame). */
import { NEUTRAL_FILTERS, type ImageElement, type ImageRecolor } from '@gladoffice/artboard/model'
import type { PhotoValues } from '../items/types'
import { glowOf, put, shadowOf } from './deco'
import { alphaHex, type Roles } from './scheme'
import type { WriteCtx } from './text'

function recolor(roles: Roles, r: PhotoValues['recolor']): ImageRecolor | undefined {
  if (!r) return undefined
  if (r.kind === 'duotone-from-palette')
    return { kind: 'duotone', colors: [roles[r.dark], roles[r.light]] }
  return { ...r }
}

/**
 * Mask, radius, border, shadow and glow always, except on a full-bleed picture (a background:
 * none of them); filters and recolour only with photo colour.
 */
export function writeFrame(
  el: ImageElement,
  ctx: WriteCtx,
  photoColour: boolean,
  fullBleed = false,
): void {
  const { roles, style } = ctx
  if (fullBleed) {
    const none = { mask: undefined, radius: 0, borderColor: undefined, borderWidth: undefined }
    put(el, { ...none, shadow: undefined, glow: undefined }, ctx)
    if (photoColour) photo(el, ctx)
    return
  }
  const S = style.values.shapes
  const radius = Math.round((S.radii?.image ?? S.radius) * Math.min(el.width, el.height))
  put(
    el,
    S.mask === 'none' || S.mask === 'rounded-rect'
      ? { mask: undefined, radius }
      : S.mask === 'circle'
        ? { mask: undefined, radius: 'circle' }
        : { mask: S.mask, radius: 0 },
    ctx,
  )
  const b = S.imageBorder
  put(
    el,
    {
      borderColor:
        b && roles[b.role] + (b.alpha !== undefined && b.alpha < 1 ? alphaHex(b.alpha) : ''),
      borderWidth: b?.width,
      shadow: shadowOf(roles, S.shadow),
      glow: glowOf(roles, S.glow),
    },
    ctx,
  )
  if (photoColour) photo(el, ctx)
}

function photo(el: ImageElement, ctx: WriteCtx): void {
  const P = ctx.style.values.photos
  put(
    el,
    { filters: { ...NEUTRAL_FILTERS, ...P.filters }, recolor: recolor(ctx.roles, P.recolor) },
    ctx,
  )
}
