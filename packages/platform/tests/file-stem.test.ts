// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, First save suggests the first page's title
import { expect, it } from 'vitest'
import { firstSaveStem } from '../src/file-stem'

it('the suggested name is trimmed, on one line, without characters a file name cannot hold and at most 60 characters', () => {
  expect(firstSaveStem('  Spring\n\tlaunch   plan  ')).toBe('Spring launch plan')
  expect(firstSaveStem('Q3: "Growth" / <plan>? *|\\')).toBe('Q3 Growth plan')
  expect(firstSaveStem('Bell\u0007 ring')).toBe('Bell ring')
  // a name cannot end in a dot or a space
  expect(firstSaveStem('Coming soon...')).toBe('Coming soon')
  const long = firstSaveStem('A'.repeat(50) + ' tail of the title that goes on')
  expect(long.length).toBeLessThanOrEqual(60)
  expect(long).toBe(`${'A'.repeat(50)} tail of`)
  // one word longer than the cap is cut, never left empty; CJK keeps its characters
  expect(firstSaveStem('x'.repeat(80))).toBe('x'.repeat(60))
  expect(firstSaveStem('春季新品发布会')).toBe('春季新品发布会')
  expect(firstSaveStem(' \n /:* ')).toBe('')
})
