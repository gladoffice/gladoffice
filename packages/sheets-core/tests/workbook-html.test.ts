// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { valuesTable, workbookHtmlPage } from '../src/workbook-html'

describe('workbook HTML (docs/spec/conversions.md, 6. Sheets: JSON and HTML)', () => {
  it('the page has a heading and a table per sheet, every text escaped', () => {
    const page = workbookHtmlPage({
      title: 'Q<1>',
      lang: 'en',
      css: 'td { color: black; }',
      sections: [
        { name: 'A&B', body: valuesTable([['<b>x</b>', 'y\nz'], ['1']]) },
        { name: 'Two', body: valuesTable([['only']]) },
      ],
    })
    expect(page.startsWith('<!doctype html><html lang="en"><head><meta charset="utf-8">')).toBe(
      true,
    )
    expect(page).toContain('<title>Q&lt;1&gt;</title>')
    expect(page).toContain('td { color: black; }')
    expect(page).toContain('<section><h2>A&amp;B</h2><table>')
    expect(page).toContain('<tr><td>&lt;b&gt;x&lt;/b&gt;</td><td>y\nz</td></tr>')
    // a short row is padded to the widest, so every column lines up
    expect(page).toContain('<tr><td>1</td><td></td></tr>')
    expect(page.match(/<table>/g)).toHaveLength(2)
    expect(page).not.toMatch(/<script|https?:|<img/)
    expect(workbookHtmlPage({ title: 't', css: '', sections: [] })).toMatch(
      /^<!doctype html><html>/,
    )
  })
})
