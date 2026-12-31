// SPDX-License-Identifier: Apache-2.0
// The colours PowerPoint's colour presets give an element (docs/spec/pptx-mapping.md, Animation
// presets): the theme's, mixed in RGB, or its own turned and moved in HSL, as the time nodes say.
import type { EffectContext } from '@gladoffice/artboard/animation/registry'
import { parseColor } from '@gladoffice/artboard/utils/color'
import { shiftedHsl } from '@gladoffice/artboard/utils/themeColors'
import {
  animSchemeColors,
  type AnimColorTarget,
  type AnimEffectProgram,
  type AnimFrame,
} from '@gladoffice/pptx-engine/anim-behaviors'

/** the colour behaviours of a program */
export const tinting = ({ behaviors }: AnimEffectProgram) =>
  behaviors.flatMap((b) =>
    b.type === 'colorTo' || b.type === 'colorBy' || b.type === 'colorSteps' ? [b] : [],
  )

const rgb = (color: string | undefined): number[] => {
  const c = color ? parseColor(color) : null
  return c ? [c.r, c.g, c.b] : [NaN, NaN, NaN]
}

/** the element's own colours a program changes, by the frame field that paints them */
export function tinted(program: AnimEffectProgram, paint: EffectContext['paint'] = {}) {
  const targets = new Set(tinting(program).map((b) => b.target))
  const fill: AnimColorTarget = paint.text ? 'text' : 'fill'
  return [
    ...(paint.fill && targets.has(fill)
      ? [{ field: 'fc' as const, target: fill, own: paint.fill }]
      : []),
    ...(paint.stroke && targets.has('stroke')
      ? [{ field: 'sc' as const, target: 'stroke' as const, own: paint.stroke }]
      : []),
  ]
}

/** the element's own colours before the program, as its samples hold them */
export const ownColours = (program: AnimEffectProgram, { paint }: EffectContext): number[] =>
  (['fc', 'sc'] as const).flatMap((field) => {
    const own = tinted(program, paint).find((t) => t.field === field)?.own
    return own ? [...rgb(own), parseColor(own)?.a ?? 1] : [0, 0, 0, 0]
  })

/** `own` as a moment of the program paints it, [r, g, b, a]; NaN for a colour the theme lacks */
export function tint(
  program: AnimEffectProgram,
  { colors }: AnimFrame,
  target: AnimColorTarget,
  own: string,
  scheme: EffectContext['scheme'] = {},
): number[] {
  const { hsl, to } = colors[target] ?? {}
  const from = rgb(hsl ? shiftedHsl(own, hsl) : own)
  const end =
    to &&
    rgb(
      'rgb' in to.color ? `#${to.color.rgb}` : animSchemeColors(program, scheme)?.[to.color.scheme],
    )
  return [...from.map((n, i) => (end ? n + (end[i]! - n) * to.t : n)), parseColor(own)?.a ?? 1]
}
