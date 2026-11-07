// SPDX-License-Identifier: Apache-2.0
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { createPage, createText } from './factory'
import { bulkPages, fillFields, pageFields, parseCsv, toRecords } from './bulk'

describe('csv', () => {
  it('parses quotes, escaped quotes, CRLF and blank lines', () => {
    const rows = parseCsv('Name,Note\r\n"Lovelace, Ada","said ""hi"""\r\n\r\nTuring,x\n')
    expect(rows).toEqual([
      ['Name', 'Note'],
      ['Lovelace, Ada', 'said "hi"'],
      ['Turing', 'x'],
    ])
  })

  it('detects tab-separated data pasted from a spreadsheet', () => {
    expect(parseCsv('Name\tCity\nAda\tLondon')).toEqual([
      ['Name', 'City'],
      ['Ada', 'London'],
    ])
  })

  it('detects semicolons (European Excel)', () => {
    expect(parseCsv('a;b\n1;2')[1]).toEqual(['1', '2'])
  })
})

describe('bulk create', () => {
  it('finds fields and fills one page per record', () => {
    const page = createPage()
    page.elements.push(
      createText({ text: 'Certificate for {{ Name }}' }),
      createText({ text: '{{City}} · {{Unknown}}' }),
    )
    expect(pageFields(page)).toEqual(['Name', 'City', 'Unknown'])
    const { records } = toRecords([
      ['name', 'City'],
      ['Ada', 'London'],
      ['Alan', 'Wilmslow'],
    ])
    const pages = bulkPages(page, records)
    expect(pages).toHaveLength(2)
    const texts = pages.map((p) => p.elements.map((e) => (e.type === 'text' ? e.text : '')))
    expect(texts[0]).toEqual(['Certificate for Ada', 'London · {{Unknown}}'])
    expect(texts[1][0]).toBe('Certificate for Alan')
    expect(pages[0].id).not.toBe(page.id)
    expect(pages[0].elements[0].id).not.toBe(pages[1].elements[0].id)
  })

  it('matches field names case-insensitively', () => {
    expect(fillFields('Hi {{NAME}}', { name: 'Ada' })).toBe('Hi Ada')
  })
})
