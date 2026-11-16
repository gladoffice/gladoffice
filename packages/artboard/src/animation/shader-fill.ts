// SPDX-License-Identifier: Apache-2.0
/**
 * A shader background is part of its shape's fill (docs/spec/stylepick.md 5.8.5;
 * docs/spec/editors/design-styles.md, Light and dark colours): when the fill changes, the
 * loop's colours follow it. One rule for stylepick's colour options and the light and dark swap.
 */
import type { CanvasElement, ElementAnimation } from '../types'
import { colorKey } from '../utils/color'

/** the element's `shader-bg` loop with colours of its own, if any */
export const shaderLoop = (el: CanvasElement): ElementAnimation | undefined =>
  el.animations?.find((a) => a.effect === 'shader-bg' && typeof a.params?.colors === 'string')

/** the role a shader's other colours take on a shape of a deco (its fill's pair); else the new fill */
export const SHADER_PAIR: Readonly<Partial<Record<string, 'surface' | 'ground'>>> = {
  ground: 'surface',
  card: 'ground',
}

/**
 * A `colors` parameter after the shape's fill `was` became `now`: the colour that was the fill
 * becomes `now`, every other colour `pair`; unparsable entries stay.
 */
export function shaderColours(
  colors: string,
  was: string | undefined,
  now: string,
  pair: string,
): string {
  const old = colorKey(was ?? '')
  return colors
    .split(',')
    .map((c) => {
      const key = colorKey(c.trim())
      return !key ? c.trim() : key === old ? now : pair
    })
    .join(',')
}

/**
 * `el` after its fill (first colour) `was` became `now`: a copy whose shader loop's colours
 * follow (the pair from `set`, the new set's role colours), else `el` itself.
 */
export function followFill<T extends CanvasElement>(
  el: T,
  was: string,
  now: string,
  set?: Readonly<Record<'surface' | 'ground', string>>,
): T {
  const loop = shaderLoop(el)
  const fill = colorKey(now)
  if (!loop || !fill || fill === colorKey(was)) return el
  const role = el.deco ? SHADER_PAIR[el.deco] : undefined
  const pair = (role && set && colorKey(set[role])) || fill
  const colors = shaderColours(String(loop.params!.colors), was, fill, pair)
  if (colors === loop.params!.colors) return el
  const next = { ...loop, params: { ...loop.params, colors } }
  return { ...el, animations: el.animations!.map((a) => (a === loop ? next : a)) }
}
