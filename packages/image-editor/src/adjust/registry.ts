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
import type { Samples, Tone } from './maths'
import type { Pixels } from '../pixels'
import type { DialogExports, DialogProps, ToolContext } from '../tools/context'

/** an adjustment's values (numbers, flags, lists: whatever its dialog sets; plain data) */
export type Values = Record<string, unknown>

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
  /**
   * each channel by itself, red, green and blue, in one or more steps: a table a channel (fast: a
   * large picture follows the slider), and 16 bits kept (formats/deep.ts) …
   */
  tones?(values: V): readonly (readonly [Tone, Tone, Tone])[]
  /**
   * … or a function of the pixels: reads `src`, writes `dst` of the same size, alpha unchanged. One
   * of maps.ts's `MIXING` also takes unrounded rows, and keeps 16 bits so
   */
  apply?(values: V, src: Samples, dst: Samples): void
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
  /** the PSD adjustment layer it is written as (ag-psd's `adjustment`) */
  psd: {
    type: string
    /** without it, it opens as the other adjustment of this type, which looks the same */
    read?(adjustment: Record<string, unknown>): V
    /** the adjustments of its type it reads, before the one that reads the rest */
    takes?(adjustment: Record<string, unknown>): boolean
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

export { renderOf } from './maps'
