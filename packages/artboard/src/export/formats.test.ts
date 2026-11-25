// SPDX-License-Identifier: Apache-2.0
// Save as type of a deck opened from PowerPoint (docs/spec/editors/presentation.md, Save as
// type; macro-enabled files: docs/spec/conversions.md, 11).
import { describe, expect, it } from 'vitest'
import { PPTX_MIME, pptxSaveFormats } from './formats'

describe('pptxSaveFormats', () => {
  it('a pptm lists pptm and pptx, pptx with the macros notice', () => {
    const formats = pptxSaveFormats('Deck.pptm', ['ppt', 'odp'], true)
    expect(formats.map((format) => format.id)).toEqual(['pptm', 'pptx', 'ppt', 'odp'])
    expect(formats[0]).toEqual({
      id: 'pptm',
      extensions: ['pptm'],
      mimeType: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
    })
    expect(formats[1]).toEqual({
      id: 'pptx',
      extensions: ['pptx'],
      mimeType: PPTX_MIME,
      notice: 'macros',
    })
    // the converter's types keep their notice and drop the macros too
    expect(formats.slice(2).every((format) => format.notice === 'converter' && format.macros)).toBe(
      true,
    )
    // a pptm without a VBA project lists pptx without a notice
    const plain = pptxSaveFormats('Deck.pptm', [], false)
    expect(plain.map((format) => [format.id, format.notice])).toEqual([
      ['pptm', undefined],
      ['pptx', undefined],
    ])
    // a pptx and a ppsx list only their own type
    expect(pptxSaveFormats('Deck.pptx', []).map((format) => format.id)).toEqual(['pptx'])
    expect(pptxSaveFormats('Show.ppsx', []).map((format) => format.id)).toEqual(['ppsx'])
  })
})
