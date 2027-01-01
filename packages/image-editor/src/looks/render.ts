// SPDX-License-Identifier: Apache-2.0
// A look's pixel map (docs/spec/image-editor.md, Looks): the steps' own maps in order (the
// adjustments' from `adjust/maps.ts`, the filters' `render`), then Amount mixes the result
// with the picture. Pure, so the filter worker, the AI's op and the command line give the same
// pixels. The worker is bundled without Svelte: nothing here may reach the adjustment registry,
// whose definitions name their dialogs (tests/looks.test.ts checks the import graph).
import * as maps from '../adjust/maps'
import type { Values } from '../adjust/registry'
import type { Render } from '../adjust/maths'
import type { FilterDef, FilterValues } from '../filters/def'
import filmGrain from '../filters/film-grain'
import gaussianBlur from '../filters/gaussian-blur'
import unsharpMask from '../filters/unsharp-mask'
import vignette from '../filters/vignette'
import { blank, type Pixels } from '../pixels'
import type { Look, LookStep } from './looks'

/** the adjustments a look may name, by registry id */
export const LOOK_ADJUSTMENTS: ReadonlyMap<string, maps.PixelMap> = new Map(
  [
    maps.brightnessContrast,
    maps.hueSaturation,
    maps.temperatureTint,
    maps.curves,
    maps.colorBalance,
    maps.hslRanges,
    maps.blackAndWhite,
    maps.channelMixer,
  ].map((def) => [def.id, def as unknown as maps.PixelMap]),
)

/** the filters a look may name, by name (imported, not loaded: the filter worker runs a look whole) */
export const LOOK_FILTERS: ReadonlyMap<string, FilterDef> = new Map(
  [filmGrain, gaussianBlur, unsharpMask, vignette].map((def) => [def.name as string, def]),
)

const isObject = (v: unknown): v is Values => !!v && typeof v === 'object' && !Array.isArray(v)

/** `given` over `base`, objects key by key (a range of Selective colour or HSL by colour) */
function over(base: Values, given: Values): Values {
  const out: Values = { ...base }
  for (const [k, v] of Object.entries(given))
    out[k] = isObject(v) && isObject(out[k]) ? over(out[k], v) : v
  return out
}

function adjustmentOf(step: LookStep): maps.PixelMap {
  const def = LOOK_ADJUSTMENTS.get(step.id)
  if (!def) throw new Error(`a look names an unknown adjustment: ${step.id}`)
  return def
}
/** an adjustment step's values in full */
export const stepValues = (step: LookStep): Values =>
  over(adjustmentOf(step).defaults(), step.values)

function stepRender(step: LookStep, scale: number): Render {
  if (step.kind === 'adjustment') return maps.renderOf(adjustmentOf(step), stepValues(step))
  const def = LOOK_FILTERS.get(step.id)
  if (!def) throw new Error(`a look names an unknown filter: ${step.id}`)
  const values = { ...def.defaults(), ...step.values } as FilterValues
  // as the filter dialog's preview: Film grain's strength depends on the copy's scale too
  if (scale < 1) values.scale = scale
  for (const f of def.fields)
    if (f.kind === 'range' && f.px) values[f.key] = Number(values[f.key]) * scale
  return def.render(values)
}

/** `a` toward `b` by `k` (0–1), colour channels only; alpha is `a`'s */
function mixInto(a: Pixels, b: Pixels, k: number, out: Pixels): void {
  const s = a.data
  const r = b.data
  const d = out.data
  for (let i = 0; i < s.length; i += 4) {
    d[i] = s[i]! + (r[i]! - s[i]!) * k
    d[i + 1] = s[i + 1]! + (r[i + 1]! - s[i + 1]!) * k
    d[i + 2] = s[i + 2]! + (r[i + 2]! - s[i + 2]!) * k
    d[i + 3] = s[i + 3]!
  }
}

/**
 * `look` on `src` into `out`, mixed with `src` by `amount` (0–100 %). `scale` is the
 * downscale of a preview copy: the filters' distances in picture pixels shrink with it.
 */
export function renderLook(
  src: Pixels,
  look: Look,
  amount: number,
  scale = 1,
  progress?: (share: number) => void,
  out = blank(src.width, src.height),
): Pixels {
  const k = Math.min(100, Math.max(0, Number(amount) || 0)) / 100
  if (k === 0) {
    out.data.set(src.data)
    return out
  }
  const { length } = look.steps
  // two buffers in turn, the last step into `out`: one a step held gigabytes at 100 megapixels
  const spare = length > 1 ? blank(src.width, src.height) : out
  let from = src
  look.steps.forEach((step, i) => {
    const to = (length - i) % 2 ? out : spare
    const share = progress && ((s: number) => progress((i + s) / length))
    stepRender(step, scale)(from, to, share)
    const mix = step.kind === 'filter' ? (step.mix ?? 100) : 100
    if (mix < 100) mixInto(from, to, mix / 100, to)
    from = to
  })
  mixInto(src, out, k, out)
  return out
}
