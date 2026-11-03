// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-layout-fields.md: STYLEREF and PAGEREF evaluated against the layout.
import { describe, expect, it } from 'vitest'
import type { HeaderFooter } from '@gladoffice/docx-engine'
import {
  layoutFields,
  pageRefBookmark,
  styleRefName,
  withHfFieldResults,
} from '../src/layout-fields'

// pages are 1000px tall: page index = floor(top / 1000)
const pageOf = (top: number) => Math.floor(top / 1000)
const pageText = (i: number) => String(i + 1)
const styleName = (id: string) => (id === 'Heading1' ? 'heading 1' : undefined)

const fields = () =>
  layoutFields({
    paras: [
      { top: 100, text: 'Contents', styleId: 'TOCHeading' },
      { top: 1100, text: '1 Introduction', styleId: 'Heading1', bookmarks: ['_Toc1'] },
      { top: 1500, text: 'body', bookmarks: ['target'] },
      { top: 3100, text: '2 Market', styleId: 'Heading1' },
      { top: 3600, text: '3 Operations', styleId: 'Heading1' },
    ],
    pageOf,
    pageText,
    styleName,
  })

describe('layout fields', () => {
  it('STYLEREF follows the headings page by page', () => {
    const f = fields()
    expect(f.hfField(' STYLEREF "Heading 1" ', 1)).toBe('1 Introduction')
    // the first one on the page wins
    expect(f.hfField(' STYLEREF "Heading 1" ', 3)).toBe('2 Market')
    // matched by id as well as by name
    expect(f.hfField('STYLEREF Heading1', 3)).toBe('2 Market')
  })

  it('STYLEREF falls back to the last heading before the page, then the first after it', () => {
    const f = fields()
    expect(f.hfField(' STYLEREF "Heading 1" ', 2)).toBe('1 Introduction')
    expect(f.hfField(' STYLEREF "Heading 1" ', 9)).toBe('3 Operations')
    expect(f.hfField(' STYLEREF "Heading 1" ', 0)).toBe('1 Introduction')
    // unknown style or a switch: keep the cached result
    expect(f.hfField(' STYLEREF "Heading 9" ', 0)).toBeNull()
    expect(f.hfField(' STYLEREF "Heading 1" \\n ', 1)).toBeNull()
    expect(f.hfField(' DATE ', 1)).toBeNull()
  })

  it('PAGEREF resolves bookmarks to formatted page numbers', () => {
    const f = fields()
    expect(f.bodyField(' PAGEREF target \\h ')).toBe('2')
    expect(f.bodyField('PAGEREF _Toc1')).toBe('2')
    expect(f.bodyField(' PAGEREF missing \\h ')).toBeNull()
    // \p prints above/below, not a number
    expect(f.bodyField(' PAGEREF target \\p ')).toBeNull()
    expect(pageRefBookmark(' PAGEREF "quoted name" \\h ')).toBe('quoted name')
    expect(styleRefName(' STYLEREF "Heading 1" \\* MERGEFORMAT ')).toBe('Heading 1')
  })

  it('substitutes header field runs and keeps untouched values by identity', () => {
    const value: HeaderFooter = {
      text: 'Report — Contents',
      paras: [
        {
          runs: [{ text: 'Report — ' }, { text: 'Contents', instrField: 'STYLEREF "Heading 1"' }],
        },
      ],
    }
    const shown = withHfFieldResults(value, () => '1 Introduction')
    expect(shown.paras?.[0].runs.map((r) => r.text)).toEqual(['Report — ', '1 Introduction'])
    expect(shown.paras?.[0].runs[1].instrField).toBe('STYLEREF "Heading 1"')
    expect(value.paras?.[0].runs[1].text).toBe('Contents')
    expect(withHfFieldResults(value, () => null)).toBe(value)
  })
})
