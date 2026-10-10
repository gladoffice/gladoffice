// SPDX-License-Identifier: Apache-2.0
// The deck's theme (docs/spec/editors.md, Shape Styles and Themes).
import { describe, expect, it } from 'vitest'
import { parseOab, serializeDoc } from '../export/oab'
import { createDocument } from './factory'
import { OFFICE_THEME, themeOf } from './theme'

describe('deck theme', () => {
  it('a deck theme keeps in oab, and a broken one goes', () => {
    const doc = createDocument({ width: 800, height: 600 })
    expect(themeOf(doc)).toBe(OFFICE_THEME)
    doc.theme = structuredClone(OFFICE_THEME)
    expect(parseOab(serializeDoc(doc)).theme).toEqual(OFFICE_THEME)
    doc.theme.colors.accent1 = 'red'
    expect(parseOab(serializeDoc(doc)).theme).toBeUndefined()
  })
})
