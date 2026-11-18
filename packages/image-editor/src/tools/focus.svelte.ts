// SPDX-License-Identifier: Apache-2.0
// Blur and Sharpen (docs/spec/image-editor.md, Paint tools): each dab blurs the pixels under
// it (a 3 × 3 mean, mixed in by strength and the dab's falloff) or sharpens them (the
// difference from that mean added back, clamped); the pixel code is `focusFilter`.
import type { ToolFactory } from './context'
import { dabTool, type DabHandler } from './paint/dab'
import { focusFilter } from './paint/filters'

export interface FocusState {
  /** 1–100 */
  strength: number
}
export type FocusHandler = DabHandler<FocusState>

function focus(sharpen: boolean): ToolFactory {
  return (ctx) => {
    const state = $state<FocusState>({ strength: 50 })
    return dabTool(ctx, state, 'strength', () => (sharpen ? 'sharpen' : 'blur'), (pixels) =>
      focusFilter(sharpen, pixels, () => state.strength),
    )
  }
}

export const blur = focus(false)
export const sharpen = focus(true)
