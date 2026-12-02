// SPDX-License-Identifier: Apache-2.0
// A sheet's name without the codec (`@gladoffice/gladsheet/sniff`), read as the codec reads it.
import { expect, it } from 'vitest'
import { gstSheetName } from '../src/sniff'
import { kvEmit } from '../src/gst'

it('a sheet name is read from the #sheet line as the codec writes it', () => {
  expect(gstSheetName('#gst 1\n#sheet name=Budget order=1000\n')).toBe('Budget')
  // a name with a space or a quote is a JSON string
  const name = 'Q1 "final" data'
  expect(gstSheetName(`#gst 1\n#sheet ${kvEmit({ name, order: '2000' })}\n`)).toBe(name)
  expect(gstSheetName('#gst 1\n[cols]\n')).toBeUndefined()
})
