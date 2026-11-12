// SPDX-License-Identifier: Apache-2.0
// Levels (docs/spec/picture-editor.md, More adjustments): black, grey (gamma) and white input
// points and an output range, for RGB and for each channel; a lookup table a channel.
import { clamp } from './maths'
import { defineAdjustment } from './registry'

/** one channel's levels: input black and white points (0–255), gamma (0.1–9.99), output range */
export type Level = { black: number; gamma: number; white: number; low: number; high: number }
/** RGB, then red, green and blue */
type V = { channels: Level[] }

const neutral = (): Level => ({ black: 0, gamma: 1, white: 255, low: 0, high: 255 })

/** the 256-entry table of one channel's levels */
function levelTable({ black, gamma, white, low, high }: Level): Uint8Array {
  const span = Math.max(1, white - black)
  return Uint8Array.from({ length: 256 }, (_, v) => {
    const t = Math.min(1, Math.max(0, (v - black) / span))
    return clamp(low + (high - low) * t ** (1 / gamma))
  })
}

export default defineAdjustment<V>({
  id: 'levels',
  name: 'levels',
  order: 60,
  defaults: () => ({ channels: [neutral(), neutral(), neutral(), neutral()] }),
  table: ({ channels }) => {
    const [all, ...each] = channels.map(levelTable)
    const [r, g, b] = each.map((table) => table.map((v) => all![v]!))
    return [r!, g!, b!]
  },
  dialog: () => import('./Levels.svelte'),
  psd: {
    type: 'levels',
    read: (a) => {
      const channels = (a.channels ?? []) as (Record<string, number> | undefined)[]
      return {
        channels: [0, 1, 2, 3].map((i) => {
          const c = channels[i]
          return c
            ? { black: c.shadowInput!, gamma: c.midtoneInput!, white: c.highlightInput!, low: c.shadowOutput!, high: c.highlightOutput! }
            : neutral()
        }),
      }
    },
    write: (v) => ({
      type: 'levels',
      channels: v.channels.map((c) => ({
        shadowInput: c.black,
        midtoneInput: c.gamma,
        highlightInput: c.white,
        shadowOutput: c.low,
        highlightOutput: c.high,
      })),
    }),
  },
})
