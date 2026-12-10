// SPDX-License-Identifier: Apache-2.0
// The adjustments (docs/spec/image-editor.md, Adjustments, Layer model and More
// adjustments): one definition serves the Image menu's dialog and an adjustment layer. Each
// lives in its own `src/adjust/<name>.adjustment.ts`, whose default export is its
// `AdjustmentDef`; this module finds them all, so a new one is a new file. The module loads
// with the first adjustment or adjustment layer (never in the editor's first open).
import type { Component } from 'svelte'
import type { Key } from '../i18n'
import type { LateKey } from '../late/strings.svelte'
import type { Rgb } from './auto'
import type { Pixels } from '../pixels'
import type { DialogExports, DialogProps, ToolContext } from '../tools/context'
import { tables, type Render } from './maths'

/** an adjustment's values (numbers, flags, lists: whatever its dialog sets; plain data) */
export type Values = Record<string, unknown>
/** a lookup table a channel: red, green, blue */
export type Tables = readonly [Uint8Array, Uint8Array, Uint8Array]

/** what an adjustment dialog drives: the Image menu's layer edit, or an adjustment layer */
export interface AdjustSession {
  /** the dialog's Preview box */
  preview: boolean
  /** shows the values on the canvas (at most once a frame) */
  show(values: Values): void
  /** OK: one undo step */
  ok(values: Values): void
  /** Cancel: leaves everything as it was */
  cancel(): void
}

/** the props of an adjustment's dialog (opened with `ctx.dialog`) */
export interface AdjustDialogProps extends DialogProps {
  def: AdjustmentDef
  /** the values to start from (a copy: the dialog may keep and change it) */
  values: Values
  session: AdjustSession
}

/** a slider of the shared dialog: the value's key (also its label), its range and the unit
 *  its field shows (none for a relative amount) */
interface Slider {
  key: Key
  min: number
  max: number
  unit?: '°' | '%'
}

export interface AdjustmentDef<V extends Values = Values> {
  /** its id, also the Image menu command's id */
  id: string
  /** its name, a dictionary key (the menu row, the history step, the layer's name) */
  name: Key
  /** its place in the New adjustment layer menu (lower first) */
  order: number
  /** the values that change nothing (the gradient map reads the colours from `ctx`) */
  defaults(ctx?: ToolContext): V
  /** a lookup table for every channel (fast: a large picture follows the slider) … */
  table?(values: V): Uint8Array | Tables
  /** … or a function of the pixels: reads `src`, writes `dst` of the same size, alpha unchanged */
  apply?(values: V, src: Pixels, dst: Pixels): void
  /** its dialog, loaded when first opened; without one it acts at once with its defaults */
  dialog?: () => Promise<{ default: Component<AdjustDialogProps, DialogExports> }>
  /** for the shared slider dialog (`Sliders.svelte`): a slider a value */
  sliders?: readonly Slider[]
  /** … an on/off box a boolean value */
  toggles?: readonly Key[]
  /** … a colour picker a `#rrggbb` value */
  colors?: readonly { key: string; label: Key }[]
  /** … a choice of part (`values[option]`, an object), each part with the same sliders */
  parts?: { label: Key; options: readonly Key[]; sliders: readonly Slider[] }
  /** its dialog's Auto button (`AutoRow.svelte`): the values for `src`, inside `mask` when there is one */
  auto?(values: V, src: Pixels, mask: Uint8Array | null): V
  /** its dialog's eyedroppers: each sets the values from a clicked pixel's colour */
  picks?: readonly { id: string; label: LateKey; set(values: V, rgb: Rgb): V }[]
  /** the PSD adjustment layer it is (ag-psd's `adjustment`); without it a PSD keeps its result as pixels */
  psd?: {
    type: string
    read(adjustment: Record<string, unknown>): V
    write(values: V): { type: string }
  }
}

/** types an adjustment's definition for the registry */
export function defineAdjustment<V extends Values>(def: AdjustmentDef<V>): AdjustmentDef {
  return def as unknown as AdjustmentDef
}

const found = import.meta.glob<{ default: AdjustmentDef }>('./*.adjustment.ts', { eager: true })

/** every adjustment, in menu order */
export const ADJUSTMENTS: readonly AdjustmentDef[] = Object.values(found)
  .map((m) => m.default)
  .sort((a, b) => a.order - b.order)

export function adjustmentDef(id: string): AdjustmentDef | undefined {
  return ADJUSTMENTS.find((def) => def.id === id)
}

/** the adjustment as a pixel map */
export function renderOf(def: AdjustmentDef, values: Values): Render {
  if (def.table) {
    const t = def.table(values)
    return t instanceof Uint8Array ? tables(t) : tables(t[0], t[1], t[2])
  }
  return (src, dst) => def.apply!(values, src, dst)
}
