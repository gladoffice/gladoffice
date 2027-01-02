// SPDX-License-Identifier: Apache-2.0
import { it, expect, afterEach } from 'vitest'
import { fc, field } from '../../../tools/testing/properties'
import { regionCodes } from '../src/region-settings'
import { setRegionMark } from '../src/region'
import { typedNumberText, readTypedNumber } from '../src/typed-number'

afterEach(() => setRegionMark('region', undefined))

it('chart fields read back their own numbers in every region and reject digitless input', async () => {
  const codes = regionCodes()

  const check = (current: string, value: number, text: string) => {
    setRegionMark('region', current)
    expect(readTypedNumber(typedNumberText(value)), current).toBe(value || 0)
    const read = readTypedNumber(text)
    if (!/\p{Nd}/u.test(text)) expect(read).toBeNull()
  }
  codes.forEach((code) => check(code, -1234.5, '−'))
  await fc.assert(
    fc.property(
      fc.constantFrom(...codes),
      fc.double({ noNaN: true, noDefaultInfinity: true }),
      field,
      check,
    ),
  )
})
