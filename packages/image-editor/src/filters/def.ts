// SPDX-License-Identifier: Apache-2.0
// A filter's definition (docs/spec/image-editor.md, More adjustments and filters): its
// fields, its defaults and its pixel map, with no dialog, so the AI's ops (`src/agent/`) and
// the command line read the filters without the editor's UI. `filter.ts` adds the dialog.
import type { Key } from '../i18n'
import type { Render } from '../adjust/maths'
import type { Pixels } from '../pixels'
import type { ToolContext } from '../tools/context'

/** a filter's values: numbers for sliders, an option's key for a choice, flags for boxes */
export type FilterValues = Record<string, number | string | boolean>

export type Field =
  /** `px`: a distance in pixels, scaled with the copy a large image's preview runs on (its
   *  field shows px); `unit`: the unit another field shows (an angle, a percentage) */
  | {
      key: Key
      kind: 'range'
      min: number
      max: number
      step?: number
      px?: true
      unit?: '°' | '%'
    }
  | { key: Key; kind: 'choice'; options: readonly Key[] }
  /** `preview`: it changes the preview only (Show the mask): OK, Repeat filter and the op run it off */
  | { key: Key; kind: 'check'; preview?: true }

/** `values` as OK, Repeat filter and the op apply them: every preview-only box off */
export function applied(def: Pick<FilterDef, 'fields'>, values: FilterValues): FilterValues {
  const out = { ...values }
  for (const f of def.fields) if (f.kind === 'check' && f.preview) out[f.key] = false
  return out
}

/** what a filter is made for beyond its values, a 0–255 plane (Blur Background's subject mask) */
export interface FilterData {
  width: number
  height: number
  data: Uint8Array
  /** a second picture (Replace Sky's new sky) */
  picture?: Pixels
}

export interface FilterDef {
  /** its name, a dictionary key: the menu row and the undo step */
  name: Key
  defaults(): FilterValues
  /** the dialog's fields, in order */
  fields: readonly Field[]
  /**
   * its light lies at a place, `placeX` and `placeY` (% of the picture): the dialog shows a handle
   * there on the canvas, and a second one that sets `angle` and `size`, `size` % of the
   * picture's longer side times `reach` away, at `angle` + `turn` degrees
   */
  place?: { turn: number; reach: number }
  /** the filter with these values (and its `data`): reads `src`, writes `dst` of the same size */
  render(values: FilterValues, data?: FilterData): Render
  /**
   * the side of the grid its result is laid on from the picture's top-left corner (Pixelate's
   * cells): a whole layer with pixels outside the canvas is filtered from a corner on that grid,
   * so the cells on the canvas match the preview (Pixels outside the canvas)
   */
  grid?(values: FilterValues): number
  /** laid out on the picture's frame (a vignette): it changes the canvas part alone, as its preview shows */
  framed?(values: FilterValues): boolean
  /**
   * OK adds its result as a layer instead of changing the pixels (photo/masked-layer.ts): run with
   * `asLayer`, it answers with the colours, and the layer's mask as their alpha
   */
  layered?: true
  /** its module's name (`src/filters/<file>.ts`), set when `loadFilter` loads it: the filter worker loads it by this name */
  file?: string
  /** goes with the pixels wherever it runs, the filter worker too */
  data?: FilterData
  /** Repeat Filter's run when `data` belongs to one layer and must be found again */
  repeat?(ctx: ToolContext, values: FilterValues): Promise<void>
  /** it fills with the patch search, which the filter worker gives it (photo/scratches.ts) */
  patchFill?: true
}

/** types a filter's definition */
export function defineFilter<V extends FilterValues>(def: {
  name: Key
  defaults(): V
  fields: readonly Field[]
  render(values: V, data?: FilterData): Render
  patchFill?: true
  layered?: true
  place?: { turn: number; reach: number }
  grid?(values: V): number
  framed?(values: V): boolean
}): FilterDef {
  return def as unknown as FilterDef
}
