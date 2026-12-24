// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { readSlideHiddenXml } from '../../src/generate'

it('reads show="0" and show="false" as hidden', () => {
  for (const flag of ['show="0"', 'show="false"'])
    expect(readSlideHiddenXml(`<p:sld ${flag}><p:cSld>`)).toBe(true)
  for (const flag of ['show="1"', 'show="true"', ''])
    expect(readSlideHiddenXml(`<p:sld ${flag}><p:cSld>`)).toBe(false)
})
