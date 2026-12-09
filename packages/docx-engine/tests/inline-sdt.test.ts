// SPDX-License-Identifier: Apache-2.0
// Content controls around edited runs and paragraphs (docs/spec/docs-source-roundtrip.md).
import { describe, expect, it } from 'vitest'
import { parseDocx, patchTableCellTexts, type InlineSdt } from '../src/index'
import { inlineRunsXml } from '../src/generate'
import { buildDocx } from './helpers/build-docx'

describe('inline content controls', () => {
  it('a content control split by a tracked change writes its id once', () => {
    const sdt: InlineSdt = {
      key: 0,
      pr: '<w:sdtPr><w:id w:val="7"/><w:showingPlcHdr/></w:sdtPr>',
      text: 'Name',
    }
    const xml = inlineRunsXml([
      { text: 'Na', sdt },
      { text: 'X', sdt, ins: { author: 'A', id: '1' } },
      { text: 'me', sdt },
    ])
    expect(xml.match(/<w:sdt>/g)).toHaveLength(3)
    expect(xml.match(/<w:id w:val="7"\/>/g)).toHaveLength(1)
    // the user typed into it: no longer the placeholder
    expect(xml).not.toContain('showingPlcHdr')
    expect(xml).toMatch(/<w:ins [^>]*><w:sdt>/)
  })

  const control = (id: number, content: string) =>
    `<w:sdt><w:sdtPr><w:id w:val="${id}"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
  const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`

  it('a control nested in another control, with or without text of its own, is written inside it', async () => {
    const doc = await parseDocx(
      await buildDocx({
        bodyXml:
          `<w:p>${control(1, control(2, run('only')))}</w:p>` +
          `<w:p>${control(3, `${run('a')}${control(4, run('b'))}${run('c')}`)}</w:p>`,
      }),
    )
    const [only, mixed] = doc.blocks
      .filter((b) => b.runs)
      .map((b) => inlineRunsXml(b.runs!.map((r) => ({ ...r, bold: true }))))
    const ids = (xml: string) =>
      [...xml.matchAll(/<(\/?)w:sdt>|w:val="(\d)"/g)].map((m) => m[2] ?? `${m[1]}s`)
    expect(ids(only!)).toEqual(['s', '1', 's', '2', '/s', '/s'])
    expect(ids(mixed!)).toEqual(['s', '3', 's', '4', '/s', '/s'])
    expect(mixed).toMatch(
      /<w:t[^>]*>a<\/w:t>[^]*<w:sdt>[^]*>b<[^]*<\/w:sdt>[^]*>c<\/w:t>[^]*<\/w:sdt>$/,
    )
  })

  it('a block control nested in another control keeps both around its paragraph', async () => {
    const doc = await parseDocx(
      await buildDocx({ bodyXml: control(1, control(2, `<w:p>${run('item')}</w:p>`)) }),
    )
    const shell = doc.blocks[0]!.sdtShell!
    expect(shell.openXml).toContain('<w:id w:val="2"/>')
    expect(shell.closeXml.match(/<\/w:sdt>/g)).toHaveLength(2)
  })

  it('a rebuilt cell paragraph stays in the content control around it', () => {
    const table =
      '<w:tbl><w:tr><w:tc><w:tcPr/>' +
      `<w:bookmarkStart w:id="0" w:name="b"/>${control(5, `<w:p>${run('in')}</w:p>`)}` +
      `<w:p>${run('out')}</w:p><w:bookmarkEnd w:id="0"/></w:tc></w:tr></w:tbl>`
    const out = patchTableCellTexts(table, [
      [[{ runs: [{ text: 'in', bold: true }] }, { runs: [{ text: 'out', bold: true }] }]],
    ])
    expect(out).toContain('<w:bookmarkStart w:id="0" w:name="b"/><w:sdt><w:sdtPr><w:id w:val="5"/>')
    expect(out).toMatch(
      /<w:sdtContent><w:p><w:r><w:rPr><w:b\/>[^]*>in<[^]*<\/w:p><\/w:sdtContent><\/w:sdt><w:p>/,
    )
    expect(out.match(/<w:bookmark(Start|End)/g)).toHaveLength(2)
  })
})
