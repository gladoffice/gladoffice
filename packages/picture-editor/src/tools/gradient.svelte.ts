// SPDX-License-Identifier: Apache-2.0
// Gradient (docs/spec/picture-editor.md, Paint tools): a drag from the start point to the end
// point draws a linear, radial, angle or diamond gradient over the layer (or the selection),
// from the foreground to the background or to transparent; a line shows the drag; Shift keeps
// it to multiples of 45°.
import { bounds } from '../selection'
import type { ToolFactory, ToolHandler } from './context'
import GradientOptions from './paint/GradientOptions.svelte'
import { dragTool, snap45, type Point } from './paint/drag'

export interface GradientState {
  type: 'linear' | 'radial' | 'angle' | 'diamond'
  /** to the background colour, or to transparent */
  colors: 'background' | 'transparent'
  reverse: boolean
  /** 1–100 */
  opacity: number
}
export interface GradientHandler extends ToolHandler {
  state: GradientState
}

export const gradient: ToolFactory = (ctx): GradientHandler => {
  const state = $state<GradientState>({ type: 'linear', colors: 'background', reverse: false, opacity: 100 })
  const done = ([ax, ay]: Point, [bx, by]: Point) => {
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    if (len2 < 1) return
    const { doc } = ctx
    const { type, colors, reverse } = state
    const opacity = state.opacity / 100
    const fg = ctx.rgb('foreground')
    const bg = colors === 'background' ? ctx.rgb('background') : fg
    const base = Math.atan2(dy, dx)
    const mask = doc.selection
    const box = mask ? bounds(mask, doc.width, doc.height) : [0, 0, doc.width, doc.height]
    if (!box) return
    doc.edit(
      'gradient',
      ({ width, data }) => {
        for (let y = box[1]!; y < box[3]!; y++)
          for (let x = box[0]!; x < box[2]!; x++) {
            const q = y * width + x
            const m = mask ? mask[q]! / 255 : 1
            if (!m) continue
            const px = x + 0.5 - ax
            const py = y + 0.5 - ay
            let t =
              type === 'linear'
                ? (px * dx + py * dy) / len2
                : type === 'radial'
                  ? Math.hypot(px, py) / Math.sqrt(len2)
                  : type === 'angle'
                    ? ((((Math.atan2(py, px) - base) / (2 * Math.PI)) % 1) + 1) % 1
                    : (Math.abs(px * dx + py * dy) + Math.abs(px * dy - py * dx)) / len2
            t = Math.min(1, Math.max(0, t))
            if (reverse) t = 1 - t
            const a = (colors === 'transparent' ? 1 - t : 1) * opacity * m
            if (a <= 0) continue
            // the colour over what is there (source-over)
            const i = q * 4
            const da = data[i + 3]! / 255
            const oa = a + da * (1 - a)
            for (let c = 0; c < 3; c++) data[i + c] = ((fg[c]! + (bg[c]! - fg[c]!) * t) * a + data[i + c]! * da * (1 - a)) / oa
            data[i + 3] = oa * 255
          }
      },
      undefined,
      box,
    )
  }
  return {
    state,
    options: GradientOptions,
    ...dragTool(ctx, { end: (a, b, shift) => (shift ? snap45(a, b) : b), outline: (a, b) => [a, b], closed: false, done }),
    amount(percent) {
      state.opacity = percent
      return true
    },
  }
}
