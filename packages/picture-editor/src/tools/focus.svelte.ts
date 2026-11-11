// SPDX-License-Identifier: Apache-2.0
// Blur and Sharpen (docs/spec/picture-editor.md, Paint tools): each dab blurs the pixels under
// it (a 3 × 3 mean, mixed in by strength and the dab's falloff) or sharpens them (the
// difference from that mean added back, clamped).
import type { ToolFactory } from './context'
import { dabTool, type DabHandler } from './paint/dab'

export interface FocusState {
  /** 1–100 */
  strength: number
}
export type FocusHandler = DabHandler<FocusState>

function focus(sharpen: boolean): ToolFactory {
  return (ctx) => {
    const state = $state<FocusState>({ strength: 50 })
    return dabTool(ctx, state, 'strength', () => (sharpen ? 'sharpen' : 'blur'), ({ width, height, data }) => {
      // the dab's box (and a pixel round it) as it was before the dab, so the mean reads no changed pixel
      let copy = new Uint8ClampedArray(0)
      let bx = 0
      let by = 0
      let bw = 0
      let bh = 0
      return {
        start(x0, y0, x1, y1) {
          bx = Math.max(0, x0 - 1)
          by = Math.max(0, y0 - 1)
          bw = Math.min(width, x1 + 1) - bx
          bh = Math.min(height, y1 + 1) - by
          copy = new Uint8ClampedArray(bw * bh * 4)
          for (let y = 0; y < bh; y++)
            copy.set(data.subarray(((by + y) * width + bx) * 4, ((by + y) * width + bx + bw) * 4), y * bw * 4)
        },
        pixel(p, x, y, cov) {
          const k = (cov * state.strength) / 100
          for (let c = 0; c < (sharpen ? 3 : 4); c++) {
            let sum = 0
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const qx = Math.min(bw - 1, Math.max(0, x + dx - bx))
                const qy = Math.min(bh - 1, Math.max(0, y + dy - by))
                sum += copy[(qy * bw + qx) * 4 + c]!
              }
            const i = p * 4 + c
            const cur = data[i]!
            data[i] = cur + (sharpen ? cur - sum / 9 : sum / 9 - cur) * k
          }
        },
      }
    })
  }
}

export const blur = focus(false)
export const sharpen = focus(true)
