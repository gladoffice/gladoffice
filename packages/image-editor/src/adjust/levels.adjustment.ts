// SPDX-License-Identifier: Apache-2.0
// Levels (docs/spec/image-editor.md, More adjustments): black, grey (gamma) and white input
// points and an output range, for RGB and for each channel; a lookup table a channel. Its
// dialog's Auto and eyedroppers are `src/adjust/auto.ts`'s (Auto adjustments).
import { autoTone, pickLevels, type Rgb } from './auto'
import { everyChannel } from './maps'
import { levelTone, neutralLevel as neutral, type Level } from './maths'
import { defineAdjustment } from './registry'

/** RGB, then red, green and blue */
type V = { channels: Level[] }

const pick =
  (point: 'black' | 'grey' | 'white') =>
  (v: V, rgb: Rgb): V => ({ channels: pickLevels(v.channels, rgb, point) })

export default defineAdjustment<V>({
  id: 'levels',
  name: 'levels',
  order: 60,
  defaults: () => ({ channels: [neutral(), neutral(), neutral(), neutral()] }),
  tones: ({ channels }) => {
    const [all, r, g, b] = channels.map(levelTone)
    return [[r!, g!, b!], everyChannel(all!)]
  },
  dialog: () => import('./Levels.svelte'),
  auto: (_, src, mask) => ({ channels: autoTone(src, mask) }),
  picks: [
    { id: 'black', label: 'setBlackPoint', set: pick('black') },
    { id: 'grey', label: 'setGrayPoint', set: pick('grey') },
    { id: 'white', label: 'setWhitePoint', set: pick('white') },
  ],
  psd: {
    type: 'levels',
    read: (a) => {
      const channels = (a.channels ?? []) as (Record<string, number> | undefined)[]
      return {
        channels: [0, 1, 2, 3].map((i) => {
          const c = channels[i]
          return c
            ? {
                black: c.shadowInput!,
                gamma: c.midtoneInput!,
                white: c.highlightInput!,
                low: c.shadowOutput!,
                high: c.highlightOutput!,
              }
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
