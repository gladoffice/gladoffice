// SPDX-License-Identifier: Apache-2.0
// The words of a PDF that are in its page pictures only (docs/spec/conversions.md, Export
// front door).
import { expect, it } from 'vitest'
import { pictureTextNote } from '../src/text-in-picture'

it('names the texts search does not find, each once, the first five', () => {
  expect(pictureTextNote([])).toBeUndefined()
  expect(pictureTextNote(['North', 'North'])).toBe(
    'search and copy do not find 1 text of the PDF, which is part of a page picture: "North"',
  )
  const many = pictureTextNote(['a', 'b', 'c', 'd', 'e', 'f', 'x'.repeat(100)])!
  expect(many).toContain('do not find 7 texts of the PDF')
  expect(many).toContain('"a", "b", "c", "d", "e", …')
  expect(pictureTextNote(['x'.repeat(100)])).toContain(`"${'x'.repeat(60)}…"`)
})

it('names words before the numbers of an axis', () => {
  expect(pictureTextNote(['0', '10', '20 %', '30', '40', '50', 'Q1', 'Sales'])).toContain(
    '"Q1", "Sales", "0", "10", "20 %", …',
  )
})
