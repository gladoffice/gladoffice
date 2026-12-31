// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildBlankDocx, parseDocx, saveDocx } from '../../src/index'
import { loadDocxZip } from '../../src/zip-load'

const PART = 'word/numbering.xml'
const read = async (bytes: Uint8Array, name: string) =>
  (await JSZip.loadAsync(bytes)).file(name)!.async('string')

/** a blank document whose list part ends after `keep(xml)` characters */
async function cutAt(keep: (xml: string) => number): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  const xml = await zip.file(PART)!.async('string')
  zip.file(PART, xml.slice(0, keep(xml)))
  const body = await zip.file('word/document.xml')!.async('string')
  const item = (id: number) =>
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr><w:r><w:t>item ${id}</w:t></w:r></w:p>`
  zip.file(
    'word/document.xml',
    body.replace(/<w:body>/, (tag) => tag + item(1) + item(2)),
  )
  return zip.generateAsync({ type: 'uint8array' })
}

describe('a list part that ends in the middle', () => {
  it('opens with its text and the lists that are whole, and says so', async () => {
    // inside the second w:num, and inside the first w:abstractNum
    const second = await parseDocx(
      await cutAt((xml) => xml.indexOf('<w:abstractNumId', xml.lastIndexOf('<w:num ')) + 9),
    )
    expect([...second.numbering.keys()]).toEqual(['1'])
    expect(second.extras.listsLeftOut).toBe(true)
    const none = await parseDocx(await cutAt((xml) => xml.indexOf('<w:abstractNum ') + 6))
    expect(none.numbering.size).toBe(0)
    expect(JSON.stringify(none.blocks)).toContain('item 2')
    expect((await parseDocx(await buildBlankDocx())).extras.listsLeftOut).toBeUndefined()
  })

  it('a list part in UTF-16 is not taken for a cut one', async () => {
    const zip = await JSZip.loadAsync(await buildBlankDocx())
    const xml = await zip.file(PART)!.async('string')
    const utf16 = new Uint8Array(Buffer.from(`\ufeff${xml.replace(/utf-8/i, 'UTF-16')}`, 'utf16le'))
    zip.file(PART, utf16)
    const loaded = await loadDocxZip(await zip.generateAsync({ type: 'uint8array' }))
    expect(await loaded.file(PART)!.async('uint8array')).toEqual(utf16)
  })

  it('a save writes a whole list part and keeps everything else', async () => {
    const bytes = await cutAt((xml) => xml.indexOf('<w:abstractNum ') + 6)
    const doc = await parseDocx(bytes)
    const blocks = doc.blocks.filter((b) => !b.hidden)
    const saved = await saveDocx(doc, [
      ...blocks.map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
      { kind: 'generated', block: { type: 'paragraph', runs: [{ text: 'new' }] } },
    ])
    expect(await read(saved, PART)).toMatch(/<w:numbering\b[^>]*><\/w:numbering>$/)
    const parts = async (file: Uint8Array) =>
      Object.values((await JSZip.loadAsync(file)).files).flatMap((f) => (f.dir ? [] : f.name))
    expect((await parts(saved)).sort()).toEqual((await parts(bytes)).sort())
    expect(await read(saved, 'word/styles.xml')).toBe(await read(bytes, 'word/styles.xml'))
    const items = /<w:body>[\s\S]*item 2<\/w:t><\/w:r><\/w:p>/.exec(
      await read(bytes, 'word/document.xml'),
    )![0]
    expect(await read(saved, 'word/document.xml')).toContain(items)
    expect((await parseDocx(saved)).extras.listsLeftOut).toBeUndefined()
  })
})
