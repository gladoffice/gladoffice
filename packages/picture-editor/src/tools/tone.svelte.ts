// SPDX-License-Identifier: Apache-2.0
// Dodge and Burn (docs/spec/picture-editor.md, Paint tools): lighten or darken the pixels of a
// tonal range (Shadows, Midtones, Highlights) under the dab, by Exposure; Alt while painting
// uses the other one.
import type { ToolFactory } from './context'
import { dabTool, type DabHandler } from './paint/dab'

export interface ToneState {
  range: 'shadows' | 'midtones' | 'highlights'
  /** 1–100 */
  exposure: number
}
export type ToneHandler = DabHandler<ToneState>

/** how much of a dab's exposure one dab gives at full coverage (dabs overlap along a stroke) */
const PER_DAB = 0.3

function tone(burn: boolean): ToolFactory {
  return (ctx) => {
    const state = $state<ToneState>({ range: 'midtones', exposure: 50 })
    const darkens = (alt: boolean) => burn !== alt
    return dabTool(ctx, state, 'exposure', (alt) => (darkens(alt) ? 'burn' : 'dodge'), ({ data }, alt) => ({
      pixel(p, _x, _y, cov) {
        const i = p * 4
        const l = (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!) / 255
        // the share of the change this pixel's lightness gets in the range
        const w = state.range === 'shadows' ? (1 - l) ** 2 : state.range === 'highlights' ? l * l : 4 * l * (1 - l)
        const k = ((cov * w * state.exposure) / 100) * PER_DAB
        const dark = darkens(alt())
        for (let c = 0; c < 3; c++) data[i + c] = dark ? data[i + c]! * (1 - k) : data[i + c]! + (255 - data[i + c]!) * k
      },
    }))
  }
}

export const dodge = tone(false)
export const burn = tone(true)
