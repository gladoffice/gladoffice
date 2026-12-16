// SPDX-License-Identifier: Apache-2.0
// A save the canonical reader refuses is never written in place; the shell offers Save As
// (docs/spec/editors/spreadsheet.md, A refused workbook is never saved in place).
import { expect, it } from 'vitest'
import { isSaveRefused } from '@gladoffice/platform/browser-limit'
import { NonCanonicalPart } from '@gladoffice/xlsx-gateway/gateway/canonical-xml'
import { markRefused, saveFailure } from '../src/web/save-refused'

it('a save the canonical reader refuses is marked as refused', () => {
  // only the text crosses the engine worker, so the refusal is known by it
  const reason = new NonCanonicalPart(
    'xl/worksheets/sheet1.xml',
    'a prefixed element <x:worksheet>',
  ).message
  const refused = saveFailure(reason)
  expect(isSaveRefused(refused)).toBe(true)
  expect(refused.message).toBe(reason)
  const other = saveFailure('The save target is locked by another program')
  expect(isSaveRefused(other)).toBe(false)
  expect(other.message).toBe('The save target is locked by another program')
  // a capture path's error (a converted workbook's value strip) is marked the same way
  expect(isSaveRefused(markRefused(new Error(reason)))).toBe(true)
  const kept = new TypeError('other')
  expect(markRefused(kept)).toBe(kept)
})
