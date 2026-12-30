// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-source-roundtrip.md, Writer hygiene: a cell keeps what it holds.
import { describe, expect, it } from 'vitest'
import { generateTableModelXml, patchTableCellTexts } from '../../src/index'

const table = (cell: string) => `<w:tbl><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl>`

describe('what a cell holds', () => {
  it('the text beside a nested table is patched where as many paragraphs still precede it', () => {
    const cell = (own: string) => table(`<w:p/>${table('<w:p/>')}<w:p>${own}</w:p>`)
    const paras = [null, 'Typed']
    const failed: number[] = []
    const patch = (anchors: number[]) =>
      patchTableCellTexts(cell(''), [[{ nested: [null], paras, anchors }]], undefined, (row) =>
        failed.push(row),
      )
    expect(patch([1])).toBe(cell('<w:r><w:t xml:space="preserve">Typed</w:t></w:r>'))
    expect(failed).toEqual([])
    // it would stand elsewhere: the cell is generated instead
    expect(patch([2])).toBe(cell(''))
    expect(failed).toEqual([0])
  })

  it('a cell with content of its own is generated with its properties and that content', () => {
    const xml = generateTableModelXml({
      rows: [[{ paras: ['Unused'], fill: 'FF0000', contentXml: '<w:p><w:x/></w:p>' }]],
    })
    expect(xml).toMatch(/<w:tcPr>.*w:fill="FF0000".*<\/w:tcPr><w:p><w:x\/><\/w:p><\/w:tc>/)
    expect(xml).not.toContain('Unused')
  })
})
