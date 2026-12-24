// SPDX-License-Identifier: Apache-2.0
// The hidden-slide flag (<p:sld show="0">) reads in either quote style, as the engine's.
import { describe, it, expect } from 'vitest'
import { createBlankPptx, openPptx } from '@gladoffice/pptx-engine'
import { buildRenderSlide } from '../../src/index'

describe('hidden slide flag', () => {
  it("show='0' and show=\"false\" mark the slide hidden; show='1' does not", async () => {
    const { deck } = await openPptx(await createBlankPptx())
    const slide = deck.slides[0]!
    const hidden = (flag: string) =>
      buildRenderSlide(
        { ...slide, bodyPrefix: slide.bodyPrefix.replace(/<p:sld\b/, `<p:sld ${flag}`) },
        deck.size,
        { fitWidthPx: 640 },
      ).hidden ?? false
    for (const flag of [`show="0"`, `show='0'`, `show="false"`, `show='false'`])
      expect(hidden(flag)).toBe(true)
    for (const flag of [`show="1"`, `show='1'`, '']) expect(hidden(flag)).toBe(false)
  })
})
