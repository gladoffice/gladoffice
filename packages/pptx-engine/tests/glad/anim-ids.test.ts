// SPDX-License-Identifier: Apache-2.0
// PowerPoint's preset ids and the effects they are written as (docs/spec/pptx-mapping.md,
// Animation presets).
import { expect, it } from 'vitest'
import { animIdsOf, animOfIds, patchSlideTimingXml, readSlideTimingXml } from '../../src/glad/index'
import type { SlideAnimation } from '../../src/animation'

const step: SlideAnimation = {
  spid: 2,
  effect: 'fade',
  trigger: 'onClick',
  durationMs: 500,
  delayMs: 0,
}
const written = (preset: NonNullable<SlideAnimation['preset']>, base = '</p:cSld></p:sld>') =>
  patchSlideTimingXml(base, [{ ...step, ...animOfIds(preset) }])

it('a preset is written as PowerPoint writes it, by its ids', () => {
  const split = written({ cls: 'entr', id: 16, sub: 42 })
  expect(split).toContain('presetID="16" presetClass="entr" presetSubtype="42"')
  expect(split).toContain('barn(outHorizontal)')
  expect(readSlideTimingXml(split).map(animIdsOf)).toEqual([{ cls: 'entr', id: 16, sub: 42 }])
  expect(animOfIds({ cls: 'entr', id: 53, sub: 16 })).toEqual({ effect: 'fadedZoom' })
  expect(animOfIds({ cls: 'exit', id: 999, sub: 0 })).toBeUndefined()
})

it('a subtype without a variant here goes with the effect of its id, and is a change', () => {
  const ids = { cls: 'entr', id: 26, sub: 4 }
  const own = written({ ...ids, sub: 0 })
  expect(own).toContain('presetID="26" presetClass="entr" presetSubtype="0"')
  expect(written(ids, own)).toContain('presetID="26" presetClass="entr" presetSubtype="4"')
})
