// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-format-entry.md, format conversion notes
import { expect, it } from 'vitest'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { formatNotes } from '../src/web/format-notes'

const notes = (...codes: string[]) =>
  formatNotes(
    'en',
    codes.map((code, i) => ({ code, path: String(i), severity: 'warning' as const })),
  )

it('conversion notes tell each loss once, in plain words', () => {
  expect(notes('unsupported-mark', 'image-not-embedded', 'image-not-embedded')).toBe(
    'some formatting was left out; some pictures are not included',
  )
  expect(notes('unsupported-image-source', 'unsupported-table', 'unsafe-link')).toBe(
    'some pictures are not included; some content was simplified or left out; some links were removed',
  )
  expect(notes('macros-removed', 'html-active-content-removed', 'odt-script')).toBe(
    'macros and scripts were removed',
  )
  expect(notes('odt-hidden-text-may-show', 'odt-hidden-object-left-out')).toBe(
    'text that was hidden may now show; some content was simplified or left out',
  )
  // a hidden section's text stays hidden: only the section itself goes
  expect(notes('odt-hidden-section')).toBe('some content was simplified or left out')
  expect(notes('html-subscript-superscript-flattened', 'plain-text-formatting')).toBe(
    'some formatting was left out',
  )
  expect(notes('invalid-bytes')).toBe('some bytes are not readable text and show as \uFFFD')
  expect(notes('invalid-encoding', 'conversion-failed')).toBe('the file could not be converted')
})

it('one page is counted in the singular', () => {
  for (const key of ['appTotalPagesN', 'appPrintPageCount'] as const) {
    expect(translate('en', key, { n: 1 })).toBe('1 page')
    expect(translate('en', key, { n: 2 })).toBe('2 pages')
  }
})
