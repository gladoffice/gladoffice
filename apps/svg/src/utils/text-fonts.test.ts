// SPDX-License-Identifier: Apache-2.0
// Text fonts (docs/spec/svg-editor.md, Text).
import { describe, expect, it, vi } from 'vitest'
import { createBlankProject, createRect, createText } from '../model/factories'
import { familyValue, firstFamily, loadTextFonts } from './text-fonts'

const ensureFont = vi.fn(async () => {})
vi.mock('@gladoffice/fonts', () => ({ ensureFont }))

describe('text fonts', () => {
  it('reads and writes font-family values', () => {
    expect(firstFamily('Arial, sans-serif')).toBe('Arial')
    expect(firstFamily("'Open Sans', sans-serif")).toBe('Open Sans')
    expect(firstFamily('"M PLUS 1p"')).toBe('M PLUS 1p')
    expect(familyValue('Open Sans')).toBe('Open Sans')
    expect(familyValue('M PLUS 1p')).toBe('"M PLUS 1p"')
  })

  it('loads the fonts a drawing names when it opens, and nothing without text', async () => {
    await loadTextFonts({ ...createBlankProject(), nodes: { box: createRect({ id: 'box' }) } })
    expect(ensureFont).not.toHaveBeenCalled()
    const label = createText({ id: 'label', text: 'Hi', fontFamily: 'Inter', fontWeight: 700 })
    await loadTextFonts({ ...createBlankProject(), nodes: { label }, rootIds: ['label'] })
    expect(ensureFont).toHaveBeenCalledWith('Inter', 700, 'Hi')
  })
})
