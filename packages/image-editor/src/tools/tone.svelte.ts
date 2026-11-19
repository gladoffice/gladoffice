// SPDX-License-Identifier: Apache-2.0
// Dodge and Burn (docs/spec/image-editor.md, Paint tools): lighten or darken the pixels of a
// tonal range (Shadows, Midtones, Highlights) under the dab, by Exposure; Alt while painting
// uses the other one. The pixel code is `toneFilter`.
import type { ToolFactory } from './context'
import { dabTool, type DabHandler } from './paint/dab'
import { toneFilter, type ToneRange } from './paint/filters'

export interface ToneState {
  range: ToneRange
  /** 1–100 */
  exposure: number
}
export type ToneHandler = DabHandler<ToneState>

function tone(burn: boolean): ToolFactory {
  return (ctx) => {
    const state = $state<ToneState>({ range: 'midtones', exposure: 50 })
    const darkens = (alt: boolean) => burn !== alt
    return dabTool(ctx, state, 'exposure', (alt) => (darkens(alt) ? 'burn' : 'dodge'), (pixels, alt) =>
      toneFilter(pixels, state, () => darkens(alt())),
    )
  }
}

export const dodge = tone(false)
export const burn = tone(true)
