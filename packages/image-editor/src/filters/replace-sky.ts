// SPDX-License-Identifier: Apache-2.0
// Filter › Replace Sky's work in the filter worker (docs/spec/image-editor.md, Smooth Skin and
// Replace Sky), one of three by its values: none finds the sky (`skyFound` reads the answer),
// `sky` replaces it under the mask found (`data`), and `tiles` draws our skies one below the
// other for the dialog.
import type { replaceSky } from '../photo/replace-sky'
import type { drawSky } from '../photo/skies'
import type { skyMask } from '../photo/sky-mask'
import type { Pixels } from '../pixels'
import { defineFilter, type FilterData } from './def'

/** the skies we draw (photo/skies.ts) */
export const SKY_IDS = ['clear', 'clouds', 'golden', 'sunset'] as const
export type SkyId = (typeof SKY_IDS)[number]

interface Skies {
  drawSky: typeof drawSky
  replaceSky: typeof replaceSky
  skyMask: typeof skyMask
}
// set only where the filter runs, as Remove Scratches & Dust's detector is
let skies: Skies | undefined
export const useSkies = (given: Skies): void => void (skies = given)

/** the mask in the finding run's answer, for the filter's `data`; null when there is no sky */
export function skyFound({ width, height, data }: Pixels): FilterData | null {
  const mask = new Uint8Array(width * height)
  for (let q = 0; q < mask.length; q++) mask[q] = data[q * 4 + 3]!
  return mask.some((v) => v > 0) ? { width, height, data: mask } : null
}

export default defineFilter({
  name: 'replaceSky',
  /** `sky`: one of ours, or "picture" for `data`'s */
  defaults: () => ({}) as { sky?: SkyId | 'picture' } & Record<string, string | boolean>,
  fields: [],
  workerOnly: true,
  render: (values, data) => (src, dst) => {
    if (!skies) throw new Error('Replace Sky runs in the filter worker')
    const { width, height } = src
    if (values.tiles) {
      const each = height / SKY_IDS.length
      for (const [n, id] of SKY_IDS.entries())
        dst.data.set(skies.drawSky(id, width, each).data, n * each * width * 4)
    } else if (values.sky)
      skies.replaceSky(src, dst, data!, values.sky === 'picture' ? data!.picture! : values.sky)
    else skies.skyMask(src)?.forEach((v, q) => (dst.data[q * 4 + 3] = v))
  },
})
