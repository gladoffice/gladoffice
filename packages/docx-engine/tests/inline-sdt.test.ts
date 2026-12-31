// SPDX-License-Identifier: Apache-2.0
// Content controls around edited runs and paragraphs (docs/spec/docs-source-roundtrip.md).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseDocx, patchTableCellTexts, saveDocx, type InlineSdt } from '../src/index'
import { inlineRunsXml } from '../src/generate'
import { buildDocx } from './helpers/build-docx'

describe('inline content controls', () => {
  it('a content control partly deleted as a tracked change is written once around it', () => {
    const sdt: InlineSdt = {
      key: 0,
      pr: '<w:sdtPr><w:id w:val="7"/><w:showingPlcHdr/></w:sdtPr>',
      text: 'Name',
    }
    const xml = inlineRunsXml([
      { text: 'Na', sdt },
      { text: 'X', sdt, del: { author: 'A', id: '1' } },
      { text: 'me', sdt },
      { text: ' after' },
    ])
    expect(xml.match(/<w:sdt>/g)).toHaveLength(1)
    // the user typed into it: no longer the placeholder
    expect(xml).not.toContain('showingPlcHdr')
    expect(xml).toMatch(
      /<w:sdtContent><w:r>.*Na<.*<w:del [^>]*><w:r>.*<w:delText[^>]*>X<.*<\/w:del>.*me<.*<\/w:sdt><w:r>.* after</,
    )
    // a control wholly inside a tracked change stays inside it, as one change
    const ins = { author: 'A', id: '2' }
    const inside = inlineRunsXml([
      { text: 'A', ins },
      { text: 'B', sdt, ins },
      { text: 'C', ins },
    ])
    expect(inside.match(/<w:ins /g)).toHaveLength(1)
    expect(inside).toMatch(/^<w:ins [^>]*>.*<w:sdt>.*<\/w:sdt>.*C<.*<\/w:ins>$/)
  })

  it('an inline content control with no content is kept', async () => {
    for (const empty of ['', '<w:sdtContent/>', '<w:sdtContent> </w:sdtContent>']) {
      const doc = await parseDocx(
        await buildDocx({
          bodyXml: `<w:p><w:r><w:t>text</w:t></w:r><w:sdt><w:sdtPr><w:id w:val="9"/></w:sdtPr>${empty}</w:sdt></w:p>`,
        }),
      )
      const saved = await saveDocx(doc, [
        {
          kind: 'generated',
          docxIndex: doc.blocks[0]!.docxIndex!,
          block: { type: 'paragraph', runs: [{ text: 'typed text' }] },
          opened: { type: 'paragraph', runs: doc.blocks[0]!.runs! },
        },
      ])
      const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
      expect(xml, empty).toContain('typed text')
      expect(xml, empty).toMatch(/typed text<\/w:t><\/w:r><w:sdt><w:sdtPr><w:id w:val="9"\/>/)
    }
  })

  it('an empty control nested in another control stays inside it', async () => {
    const empty = (id: number) => `<w:sdt><w:sdtPr><w:id w:val="${id}"/></w:sdtPr></w:sdt>`
    const doc = await parseDocx(
      await buildDocx({
        bodyXml:
          `<w:p>${control(1, `${run('a')}${empty(2)}`)}</w:p>` +
          `<w:p>${run('b')}${control(3, empty(4))}</w:p>`,
      }),
    )
    const saved = await saveDocx(
      doc,
      doc.blocks.slice(0, 2).map((block) => ({
        kind: 'generated' as const,
        docxIndex: block.docxIndex!,
        block: {
          type: 'paragraph' as const,
          runs: block.runs!.map((r) => ({ ...r, text: `${r.text}x` })),
        },
        opened: { type: 'paragraph' as const, runs: block.runs! },
      })),
    )
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(xml).toMatch(
      /<w:id w:val="1"\/>[^]*ax<\/w:t><\/w:r><w:sdt><w:sdtPr><w:id w:val="2"\/><\/w:sdtPr><\/w:sdt><\/w:sdtContent><\/w:sdt>/,
    )
    // a control holding only an empty one goes to the paragraph end with it
    expect(xml).toMatch(/bx<\/w:t><\/w:r><w:sdt><w:sdtPr><w:id w:val="3"\/>[^]*<w:id w:val="4"\/>/)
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

  it('a rebuilt cell paragraph stays in the content control around it', async () => {
    const table =
      '<w:tbl><w:tr><w:tc><w:tcPr/>' +
      `<w:bookmarkStart w:id="0" w:name="b"/>${control(5, `<w:p>${run('in')}</w:p>`)}` +
      `<w:p>${run('out')}</w:p><w:bookmarkEnd w:id="0"/></w:tc></w:tr></w:tbl>`
    const opened = (await parseDocx(await buildDocx({ bodyXml: table }))).blocks[0]!.table
    const [inner, outer] = ['in', 'out'].map((text) => ({ runs: [{ text }] }))
    // one new to the cell, or moved before an earlier one, stands after the one before it
    const placed = [{ ...inner!, source: 0 }, { runs: [{ text: 'new' }] }, { ...outer!, source: 1 }]
    expect(patchTableCellTexts(table, [[placed]], opened)).toBe(
      table.replace('</w:sdt><w:p>', `</w:sdt><w:p>${inlineRunsXml([{ text: 'new' }])}</w:p><w:p>`),
    )
    const moved = [
      { ...outer!, source: 1 },
      { ...inner!, source: 0 },
    ]
    // the control goes along with the paragraph it holds alone
    expect(patchTableCellTexts(table, [[moved]], opened)).toBe(
      table
        .replace(/<w:sdt>.*<\/w:sdt>/, '')
        .replace(
          '<w:bookmarkEnd',
          `${control(5, `<w:p>${inlineRunsXml(inner!.runs)}</w:p>`)}<w:bookmarkEnd`,
        ),
    )
    const out = patchTableCellTexts(
      table,
      [[[{ runs: [{ text: 'in', bold: true }] }, { runs: [{ text: 'out', bold: true }] }]]],
      opened,
    )
    expect(out).toContain('<w:bookmarkStart w:id="0" w:name="b"/><w:sdt><w:sdtPr><w:id w:val="5"/>')
    expect(out).toMatch(
      /<w:sdtContent><w:p><w:r><w:rPr><w:b\/>[^]*>in<[^]*<\/w:p><\/w:sdtContent><\/w:sdt><w:p>/,
    )
    expect(out.match(/<w:bookmark(Start|End)/g)).toHaveLength(2)
  })
})
